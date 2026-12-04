// JARVIS workspace redesign (owner request 2026-12-04): left menu with counts, "Today" overview, rules panel, and the
// local-demo-only "Simulate as", guided scenarios and reset. The layout must not show anyone more than before:
// Diesel-Global-Trading-2027/CLAUDE.md "People and permissions" (supplier isolation) and "Two-server design" (humans decide).
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readConfig } from '../../platform/src/config.js';
import { buildServer } from '../../platform/src/server.js';
import { Client, EMAILS } from '../helpers.js';
import { createAttachmentCheck, inbound, email, setup, TOKEN, jv, type People, type TestApp } from './_m4.js';

let t: TestApp;
let p: People;

beforeAll(async () => {
  ({ t, p } = await setup());
  await createAttachmentCheck(t.app);
  await inbound(t.app, email({ from: 'someone@unknown-sender.example' }));
});
afterAll(async () => { await t?.close(); });

const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&middot;|&#183;/g, '·').replace(/&#39;|&rsquo;/g, '’').replace(/\s+/g, ' ');

describe('Today overview', () => {
  it('Mara sees a greeting with her name, the date and her draft to approve', async () => {
    const s = text((await p.mara.get('/jarvis')).body);
    expect(s).toMatch(/Good (morning|afternoon|evening), Mara/);
    expect(s).toMatch(/Today · Thursday, 10 December 2026/);
    expect(s).toMatch(/Drafts awaiting your approval/);
    expect(s).toMatch(/1 draft to approve/);
    expect(s).toMatch(/Rules the platform enforces/);
    expect(s).toMatch(/JARVIS has no database access/);
  });
  it('Iris (operator) gets the manual review and delivery cards with counts', async () => {
    const s = text((await p.iris.get('/jarvis')).body);
    expect(s).toMatch(/1 email for manual review/);
    expect(s).toMatch(/0 failed deliveries/);
    expect(s).toMatch(/someone@unknown-sender\.example/);
  });
  it('Mara has no manual review or delivery cards', async () => {
    const s = text((await p.mara.get('/jarvis')).body);
    expect(s).not.toMatch(/for manual review|Failures and retries/);
  });
  it('Ines (rival supplier) sees nothing of North Quay anywhere on the workspace', async () => {
    const s = text((await p.ines.get('/jarvis')).body);
    expect(s).toMatch(/Good (morning|afternoon|evening), Ines/);
    expect(s).not.toMatch(/North Quay|Attachment check|Correction request/);
    expect(s).toMatch(/0 drafts to approve/);
  });
});

describe('Simulate as (local demo only)', () => {
  it('shows the switcher and scenarios on this computer', async () => {
    const r = await p.mara.get('/jarvis?scenario=approve-draft');
    const s = text(r.body);
    expect(s).toMatch(/Simulate as/);
    expect(s).toMatch(/Guided scenario/);
    expect(s).toMatch(/Approve a draft message/);
  });
  it('switches the session to another demo account and records it in the audit log', async () => {
    const c = new Client(t.app);
    await c.signIn(EMAILS.mara);
    const r = await c.post('/dev/simulate-as', { user_id: 'usr_iris' });
    expect(r.statusCode).toBe(303);
    const s = text((await c.get('/jarvis')).body);
    expect(s).toMatch(/Good (morning|afternoon|evening), Iris/);
    const a = (await t.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log WHERE reason LIKE 'Local demo: "Simulate as"%'`)).rows[0];
    expect(a.n).toBe(1);
  });
  it('refuses an account outside the demo list (revoked Tom) and an unknown id', async () => {
    const c = new Client(t.app);
    await c.signIn(EMAILS.mara);
    expect((await c.post('/dev/simulate-as', { user_id: 'usr_tom' })).statusCode).toBe(400);
    expect((await c.post('/dev/simulate-as', { user_id: 'usr_jarvis' })).statusCode).toBe(400);
  });
  it('needs a signed-in person and the CSRF token', async () => {
    expect((await p.anon.post('/dev/simulate-as', { user_id: 'usr_iris' })).statusCode).toBe(401);
    const c = new Client(t.app);
    await c.signIn(EMAILS.mara);
    expect((await c.post('/dev/simulate-as', { user_id: 'usr_iris' }, { 'x-csrf-token': 'wrong' })).statusCode).toBe(403);
  });
  it('is 404 from another computer', async () => {
    const c = new Client(t.app);
    await c.signIn(EMAILS.mara);
    const r = await t.app.inject({ method: 'POST', url: '/dev/simulate-as', remoteAddress: '10.0.0.7', headers: { cookie: `dgt_session=${c.cookie}`, 'x-csrf-token': c.csrf! }, payload: { user_id: 'usr_iris' } });
    expect(r.statusCode).toBe(404);
    const page = await t.app.inject({ method: 'GET', url: '/jarvis', remoteAddress: '10.0.0.7', headers: { cookie: `dgt_session=${c.cookie}` } });
    expect(text(page.body)).not.toMatch(/Simulate as|Reset simulation/);
  });
});

describe('Demo switched off (DEV_PREVIEW=false)', () => {
  it('no switcher, and /dev/simulate-as and /dev/reset are 404', async () => {
    const app = await buildServer({ db: t.db, config: readConfig({ SEED_PASSWORD: 'Test-Only-2027!', DEV_PREVIEW: 'false', DGT_TODAY: '2026-12-10' } as any) });
    await app.ready();
    try {
      const c = new Client(app);
      await c.signIn(EMAILS.mara);
      expect(text((await c.get('/jarvis')).body)).not.toMatch(/Simulate as|Reset simulation/);
      expect((await c.post('/dev/simulate-as', { user_id: 'usr_iris' })).statusCode).toBe(404);
      expect((await c.post('/dev/reset', { confirm: 'yes' })).statusCode).toBe(404);
    } finally { await app.close(); }
  });
});

describe('Each menu item is its own page', () => {
  const pages = ['/jarvis', '/jarvis/inbox', '/jarvis/drafts', '/jarvis/manual', '/jarvis/failures', '/jarvis/notifications', '/jarvis/deadlines', '/jarvis/sources'];
  it('Iris (operator) can open every page, and the menu marks the open one', async () => {
    for (const url of pages) {
      const r = await p.iris.get(url);
      expect(r.statusCode, url).toBe(200);
      expect(r.body, url).toContain(`href="${url}" aria-current="page"`);
    }
  });
  it('the menu links to the pages, not to places further down', async () => {
    const r = await p.iris.get('/jarvis');
    expect(r.body).toContain('href="/jarvis/drafts"');
    expect(r.body).not.toMatch(/class="jw-nav"[\s\S]*href="#(review|manual|failures|tasks|sources)"[\s\S]*<\/nav>/);
  });
  it('Today shows the overview only; the approve form is on the approval queue page', async () => {
    expect((await p.mara.get('/jarvis')).body).not.toContain('/approve"');
    const d = await p.mara.get('/jarvis/drafts');
    expect(d.body).toContain('/approve"');
    expect(text(d.body)).toMatch(/Drafts \/ approval queue/);
  });
  it('operator pages are 404 for Mara', async () => {
    for (const url of ['/jarvis/manual', '/jarvis/failures', '/jarvis/notifications']) expect((await p.mara.get(url)).statusCode, url).toBe(404);
  });
  it('Ines sees no North Quay item on any page she can open', async () => {
    for (const url of ['/jarvis/inbox', '/jarvis/drafts', '/jarvis/deadlines', '/jarvis/sources']) {
      const r = await p.ines.get(url);
      expect(r.statusCode, url).toBe(200);
      expect(text(r.body), url).not.toMatch(/North Quay|Attachment check/);
    }
  });
  it('signed out: every page goes to sign-in', async () => {
    for (const url of pages) expect((await p.anon.get(url)).statusCode, url).toBe(303);
  });
});

describe('Reset simulation (local demo only)', () => {
  it('needs the confirmation box', async () => {
    const c = new Client(t.app);
    await c.signIn(EMAILS.iris);
    expect((await c.post('/dev/reset', {})).statusCode).toBe(400);
  });
  it('puts the demo back to the start, keeps the person signed in and JARVIS connected', async () => {
    const c = new Client(t.app);
    await c.signIn(EMAILS.iris);
    const r = await c.post('/dev/reset', { confirm: 'yes' });
    expect(r.statusCode).toBe(303);
    const s = text((await c.get('/jarvis')).body);
    expect(s).toMatch(/Good (morning|afternoon|evening), Iris/);
    expect(s).toMatch(/0 emails for manual review/);
    expect((await jv(t.app, 'GET', '/jarvis/v1/events?after=0', undefined, TOKEN)).statusCode).toBe(200);
  });
});
