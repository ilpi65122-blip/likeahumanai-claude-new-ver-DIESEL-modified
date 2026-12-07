import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { appRoot, tankerImagePath, type Config } from './config.js';
import type { Db } from './db.js';
import type { Actor } from './authz.js';
import { actorFromSession } from './services/auth.js';
import { HttpError } from './security.js';
import { apiRoutes } from './routes/api.js';
import { pageRoutes } from './routes/pages.js';
import { jarvisApiRoutes, jarvisServiceRoutes } from './routes/jarvis.js';
import { errorPage } from './views/pages.js';
import { page } from './views/layout.js';

export const SESSION_COOKIE = 'dgt_session';

declare module 'fastify' {
  interface FastifyRequest {
    actor: Actor | null;
    sessionToken?: string;
  }
}

export interface AppContext {
  db: Db;
  config: Config;
}

const PUBLIC_POSTS = [/^\/apply$/, /^\/apply\/status\/[^/]+\/resubmit$/, /^\/signin$/, /^\/invite\/[^/]+$/,
  /^\/api\/applications$/, /^\/api\/applications\/status\/[^/]+\/resubmit$/, /^\/api\/auth\/signin$/, /^\/api\/invitations\/[^/]+\/accept$/];

export function isLoopback(ip: string) {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/**
 * "This computer only" (security review 2026-12-07): the connection is from loopback, it did not pass through a
 * reverse proxy (which would make every visitor look like 127.0.0.1), and the Host is a local name (blocks DNS
 * rebinding from a web page). Used by the local demo controls, the message preview and the backup route.
 */
export function isLocalRequest(req: Pick<FastifyRequest, 'ip' | 'headers'>): boolean {
  if (!isLoopback(req.ip)) return false;
  const h = req.headers;
  if (h['x-forwarded-for'] || h['x-forwarded-host'] || h['x-real-ip'] || h['forwarded']) return false;
  return LOCAL_HOST.test(String(h.host ?? ''));
}

/** A Content-Disposition header that cannot break on quotes, line breaks or non-Latin file names (RFC 6266 / 5987). */
export function attachmentHeader(filename: string): string {
  const name = String(filename ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim() || 'download';
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export async function buildServer(ctx: AppContext): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, trustProxy: false, bodyLimit: 256 * 1024 });
  await app.register(cookie);
  await app.register(formbody);
  // Offer forms upload one specification sheet (PDF, at most 5 MB). Fields arrive as {value}; see formFields().
  await app.register(multipart, { attachFieldsToBody: true, limits: { fileSize: 5 * 1024 * 1024 + 1, files: 1, fields: 30 } });
  await app.register(fastifyStatic, { root: path.join(appRoot, 'platform', 'public'), prefix: '/static/', index: false });

  app.decorateRequest('actor', null);

  app.addHook('onRequest', async (req) => {
    req.sessionToken = req.cookies[SESSION_COOKIE];
    req.actor = await actorFromSession(ctx.db, req.sessionToken);
    // Milestone 4: the JARVIS service token works on the JARVIS API only, never on partner pages or routes.
    if (req.headers.authorization && !req.url.startsWith('/jarvis/v1/')) {
      throw new HttpError(403, 'The JARVIS service token is valid only on the JARVIS API.', 'forbidden');
    }
  });

  // CSRF: signed-in writes need the session's token; public writes must come from this site.
  app.addHook('preHandler', async (req) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return;
    const url = req.url.split('?')[0];
    const origin = req.headers.origin;
    if (origin) {
      let host = '';
      try { host = new URL(origin).host; } catch { /* invalid */ }
      if (host !== req.headers.host) throw new HttpError(403, 'Cross-site request refused.', 'csrf');
    }
    if (PUBLIC_POSTS.some((re) => re.test(url))) return;
    if (!req.actor) return; // the route itself answers 401
    const bodyToken = (req.body as any)?._csrf;
    const sent = (req.headers['x-csrf-token'] as string | undefined) ?? (bodyToken && typeof bodyToken === 'object' ? bodyToken.value : bodyToken);
    if (sent !== req.actor.csrfToken) throw new HttpError(403, 'The form expired. Reload the page and try again.', 'csrf');
  });

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'same-origin'); // links carry private tokens: never send them to other sites
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Content-Security-Policy', "default-src 'self'; img-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    if (ctx.config.cookieSecure) reply.header('Strict-Transport-Security', 'max-age=31536000');
    if (!req.url.startsWith('/static/') && !req.url.startsWith('/images/')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.setErrorHandler((error: any, req: FastifyRequest, reply: FastifyReply) => {
    const status = error instanceof HttpError ? error.status : error.statusCode && error.statusCode < 500 ? error.statusCode : 500;
    const message = status >= 500 ? 'Something went wrong on the server.' : error.message;
    if (status >= 500) console.error(error);
    if (req.url.startsWith('/api/') || req.url.startsWith('/jarvis/')) {
      return reply.code(status).send({ error: { code: error.code ?? 'error', message, fields: error.fields } });
    }
    return reply.code(status).type('text/html; charset=utf-8').send(page(errorPage(status, message, req.actor), { title: 'Error', actor: req.actor, devPreview: ctx.config.devPreview }));
  });

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/') || req.url.startsWith('/jarvis/')) return reply.code(404).send({ error: { code: 'not_found', message: 'Not found.' } });
    return reply.code(404).type('text/html; charset=utf-8').send(page(errorPage(404, 'This page does not exist.', req.actor), { title: 'Not found', actor: req.actor, devPreview: ctx.config.devPreview }));
  });

  // The original illustration, served unchanged from the source folder (never cropped or re-encoded).
  app.get('/images/blue-hour-tanker.png', async (_req, reply) => {
    if (!existsSync(tankerImagePath)) return reply.code(404).send('Image missing');
    reply.header('Cache-Control', 'public, max-age=3600');
    return reply.type('image/png').send(createReadStream(tankerImagePath));
  });

  app.get('/health', async () => ({ ok: true, database: ctx.db.label, liveMessaging: false, payments: false, deployment: false }));

  await app.register(async (api) => apiRoutes(api, ctx), { prefix: '/api' });
  await app.register(async (api) => jarvisApiRoutes(api, ctx), { prefix: '/api' });
  await app.register(async (api) => jarvisServiceRoutes(api, ctx), { prefix: '/jarvis/v1' });
  await app.register(async (pages) => pageRoutes(pages, ctx));
  return app;
}

/** Turns a multipart body (fields as {value}, one file) into plain values; the file becomes {filename, content}. */
export async function formFields(body: unknown): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries((body ?? {}) as Record<string, any>)) {
    const part = Array.isArray(v) ? v[0] : v;
    if (part && typeof part === 'object' && part.type === 'file') {
      const content: Buffer = await part.toBuffer();
      if (part.file?.truncated) out[k] = { filename: part.filename, content: Buffer.alloc(5 * 1024 * 1024 + 1) };
      else out[k] = { filename: part.filename, content };
    } else if (part && typeof part === 'object' && part.type === 'field') {
      out[k] = part.value;
    } else {
      out[k] = v;
    }
  }
  return out;
}
