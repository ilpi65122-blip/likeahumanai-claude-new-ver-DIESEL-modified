// Milestone 4: the scoped JARVIS API (service token only) and the partner/operator JARVIS API (signed-in people).
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../server.js';
import { isLoopback } from '../server.js';
import * as jv from '../services/jarvis.js';
import { backupSnapshot } from '../backup.js';
import { notFound } from '../security.js';

/** /jarvis/v1/...: JARVIS (VPS 2) only. A service token gives these routes and nothing else. */
export async function jarvisServiceRoutes(api: FastifyInstance, { db }: AppContext) {
  api.addHook('preHandler', async (req) => {
    await jv.requireService(db, req.headers.authorization);
  });
  api.get<{ Querystring: { after?: string; limit?: string } }>('/events', async (req) => jv.listEvents(db, req.query.after, req.query.limit));
  api.post<{ Params: { id: string } }>('/events/:id/ack', async (req) => jv.ackEvent(db, req.params.id, req.body));
  api.post('/heartbeat', async (req) => jv.heartbeat(db, req.body));
  api.get<{ Params: { id: string } }>('/cases/:id/context', async (req) => jv.caseContext(db, req.params.id));
  api.get<{ Params: { id: string } }>('/documents/:id', async (req) => jv.documentForJarvis(db, req.params.id));
  api.post('/inbound', { bodyLimit: 16 * 1024 * 1024 }, async (req, reply) => {
    const r = await jv.recordInbound(db, req.body);
    return reply.code(r.duplicate ? 200 : 201).send(r);
  });
  api.get<{ Params: { id: string } }>('/inbound/:id', async (req) => jv.emailForJarvis(db, req.params.id));
  api.post('/tasks', async (req, reply) => {
    const r = await jv.createTask(db, req.body);
    return reply.code(r.duplicate ? 200 : 201).send(r);
  });
  api.get<{ Params: { id: string } }>('/notifications/:id', async (req) => jv.notificationForDelivery(db, req.params.id));
  api.post<{ Params: { id: string } }>('/notifications/:id/attempts', async (req) => jv.recordAttempt(db, req.params.id, req.body));
  // Backup of every table and stored file, for `npm run backup`. This computer only.
  api.get('/admin/backup', async (req) => {
    if (!isLoopback(req.ip)) throw notFound();
    return backupSnapshot(db);
  });
}

/** /api/jarvis/...: the review queue for signed-in people. Same checks as the pages. */
export async function jarvisApiRoutes(api: FastifyInstance, { db }: AppContext) {
  api.get<{ Querystring: { case?: string } }>('/jarvis', async (req) => jv.queueFor(db, req.actor, { caseId: req.query.case }));
  api.post<{ Params: { id: string } }>('/jarvis/drafts/:id/approve', async (req) => jv.approveDraft(db, req.actor, req.params.id, req.body));
  api.post<{ Params: { id: string } }>('/jarvis/drafts/:id/reject', async (req) => jv.rejectDraft(db, req.actor, req.params.id, req.body));
  api.post<{ Params: { id: string } }>('/jarvis/emails/:id/link', async (req) => jv.linkInbound(db, req.actor, req.params.id, req.body));
  api.post<{ Params: { id: string } }>('/jarvis/emails/:id/dismiss', async (req) => jv.dismissInbound(db, req.actor, req.params.id, req.body));
  api.post<{ Params: { id: string } }>('/jarvis/notifications/:id/retry', async (req) => jv.retryNotification(db, req.actor, req.params.id, req.body));
  api.get<{ Params: { id: string } }>('/jarvis/attachments/:id', async (req, reply) => {
    const f = await jv.downloadInboundAttachment(db, req.actor, req.params.id);
    return reply.type(f.mimeType).header('Content-Disposition', `attachment; filename="${f.filename.replace(/["\r\n]/g, '')}"`).send(f.content);
  });
}
