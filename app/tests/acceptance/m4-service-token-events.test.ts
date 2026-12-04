// Milestone 4 acceptance tests: two programs, the service token and the event queue.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md "Two-server design" ("scoped API and event queue", "JARVIS has no direct database
// access", "Include event ID, case ID, version and type", "Keep the CRM usable while JARVIS is offline"); instruction.md
// "Rules decided for this milestone" (Two programs, Event queue, What JARVIS may read) and "Working means" (first item).
// Contract: app/docs/api-contract.md "Milestone 4" > "Service token", "Scoped JARVIS API", "Event queue".
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID } from '../helpers.js';
import { CASE, NQ, auditEntries, devOutbox, errorCode, events, jv, queue, setup, type People, type TestApp } from './_m4.js';

let t: TestApp;
let p: People;

beforeAll(async () => { ({ t, p } = await setup()); });
afterAll(async () => { await t?.close(); });

describe('Two programs: the platform works with JARVIS stopped (Two-server design: "Keep the CRM usable while JARVIS is offline")', () => {
  it('no JARVIS heartbeat yet: the JARVIS status says offline, and Mara still opens the case', async () => {
    const q = await queue(p.mara);
    expect(q.status.online).toBe(false);
    const r = await p.mara.get(CASE);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().status).toBe('Offer under review');
  });

  it('a milestone 2 action works with JARVIS stopped: Mara requests the missing specification (200, Correction requested)', async () => {
    const r = await p.mara.post(`${CASE}/offers/${NQ}/correction`, { reason: 'Please attach the complete agreed specification sheet (fictional).' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().caseStatus).toBe('Correction requested');
  });
});

describe('Service token works only on /jarvis/v1 (Two programs; contract "Service token")', () => {
  it('with the token: GET /jarvis/v1/events -> 200', async () => {
    expect((await jv(t.app, 'GET', '/jarvis/v1/events?after=0')).statusCode).toBe(200);
  });
  it('no token on /jarvis/v1/events -> 401', async () => {
    const r = await jv(t.app, 'GET', '/jarvis/v1/events', undefined, '');
    expect(r.statusCode, r.body).toBe(401);
  });
  it('wrong token on /jarvis/v1/events -> 401', async () => {
    const r = await jv(t.app, 'GET', '/jarvis/v1/events', undefined, 'wrong-token-fictional-0000000000000000000000');
    expect(r.statusCode, r.body).toBe(401);
  });
  it('a signed-in session cookie alone (Iris, operator) on /jarvis/v1/events -> 401', async () => {
    const r = await p.iris.get('/jarvis/v1/events');
    expect(r.statusCode, r.body).toBe(401);
  });
  it('a signed-in session cookie alone (Mara) on POST /jarvis/v1/tasks -> 401', async () => {
    const r = await p.mara.post('/jarvis/v1/tasks', { kind: 'attachment_check', title: 'x', detail: 'y' });
    expect(r.statusCode, r.body).toBe(401);
  });
  it('the token on GET /api/cases/DGT-2027-027 -> 403 forbidden', async () => {
    const r = await jv(t.app, 'GET', CASE);
    expect(r.statusCode, r.body).toBe(403);
    expect(errorCode(r)).toBe('forbidden');
  });
  it('the token on GET /api/me -> 403', async () => {
    expect((await jv(t.app, 'GET', '/api/me')).statusCode).toBe(403);
  });
  it('the token on GET /api/jarvis (the people\'s review API) -> 403', async () => {
    expect((await jv(t.app, 'GET', '/api/jarvis')).statusCode).toBe(403);
  });
  it('the token on GET /api/admin/audit -> 403', async () => {
    expect((await jv(t.app, 'GET', '/api/admin/audit')).statusCode).toBe(403);
  });
  it('the token on a page (/desk) -> 403', async () => {
    expect((await jv(t.app, 'GET', '/desk')).statusCode).toBe(403);
  });
  it('the token on a page (/cases/DGT-2027-027) -> 403', async () => {
    expect((await jv(t.app, 'GET', `/cases/${CASE_ID}`)).statusCode).toBe(403);
  });
  it('the token on a document download (/api/cases/DGT-2027-027/documents/doc_offer_v1) -> 403', async () => {
    expect((await jv(t.app, 'GET', `${CASE}/documents/doc_offer_v1`)).statusCode).toBe(403);
  });
  it('the token with a partner write (POST correction) -> 403, nothing changes', async () => {
    const r = await jv(t.app, 'POST', `/api/cases/${CASE_ID}/offers/off_027_saltmarsh/correction`, { reason: 'Service token must not act (fictional).' });
    expect(r.statusCode, r.body).toBe(403);
    const v = (await p.mara.get(CASE)).json();
    expect(v.offers.find((o: any) => o.id === 'off_027_saltmarsh').status).toBe('under_review');
  });
});

describe('What JARVIS may read (instruction.md "What JARVIS may read"; contract GET /documents/:id)', () => {
  it('JARVIS may open an offer specification sheet (doc_saltmarsh_spec_v1): 200 with SHA-256', async () => {
    const r = await jv(t.app, 'GET', '/jarvis/v1/documents/doc_saltmarsh_spec_v1');
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('JARVIS may not open a document that is not a specification sheet (doc_rfq) -> 403', async () => {
    expect((await jv(t.app, 'GET', '/jarvis/v1/documents/doc_rfq')).statusCode).toBe(403);
  });
  it('the case context has no invoices, receipts or bank details', async () => {
    const r = await jv(t.app, 'GET', `/jarvis/v1/cases/${CASE_ID}/context`);
    expect(r.statusCode).toBe(200);
    // Field names only (payment-terms text may mention an invoice).
    const keys: string[] = [];
    const walk = (o: any) => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { keys.push(k); walk(v); } };
    walk(r.json());
    for (const k of keys) expect(k).not.toMatch(/invoice|receipt|bank|password|session|dossier|contract/i);
  });
});

describe('Event queue (Two-server design: "event ID, case ID, version and type"; contract "Event queue")', () => {
  it('events come in seq order, each with id, seq, type, caseId and caseVersion', async () => {
    const list = await events(t.app);
    expect(list.length).toBeGreaterThan(0);
    for (let i = 1; i < list.length; i++) expect(list[i].seq).toBeGreaterThan(list[i - 1].seq);
    for (const e of list) {
      expect(typeof e.id).toBe('string');
      expect(typeof e.type).toBe('string');
      expect(e).toHaveProperty('caseId');
      expect(e).toHaveProperty('caseVersion');
    }
  });

  it('events carry no recipients, subjects or message bodies', async () => {
    for (const e of await events(t.app)) {
      for (const k of Object.keys(e)) expect(k).not.toMatch(/recipient|body|subject|email/i);
    }
  });

  it('a fresh seed has a case.seeded event for DGT-2027-027 with a case version', async () => {
    const e = (await events(t.app)).find((x) => x.type === 'case.seeded');
    expect(e).toBeTruthy();
    expect(e.caseId).toBe(CASE_ID);
    expect(e.caseVersion).not.toBeNull();
  });

  it('the correction made above is an event with the new case version (status change + event in one transaction)', async () => {
    const v = (await p.mara.get(CASE)).json().version;
    const e = (await events(t.app)).find((x) => x.type === 'offer.correction_requested');
    expect(e, 'offer.correction_requested event').toBeTruthy();
    expect(e.caseVersion).toBe(v);
  });

  it('internal events (case.seeded) never appear in /api/dev/outbox', async () => {
    const out = await devOutbox(p.iris);
    expect(out.some((e) => e.type === 'case.seeded')).toBe(false);
    expect(out.every((e) => e.recipient_email || e.recipient_name)).toBe(true);
  });

  it('acknowledging the same event twice: first handled, second 200 {duplicate:true}', async () => {
    const e = (await events(t.app)).find((x) => x.type === 'case.seeded');
    const a = await jv(t.app, 'POST', `/jarvis/v1/events/${e.id}/ack`, { result: 'test' });
    expect(a.statusCode, a.body).toBe(200);
    expect(a.json().duplicate).toBe(false);
    const b = await jv(t.app, 'POST', `/jarvis/v1/events/${e.id}/ack`, { result: 'test' });
    expect(b.statusCode, b.body).toBe(200);
    expect(b.json().duplicate).toBe(true);
  });

  it('the double ack wrote exactly one event_handled audit entry', async () => {
    const e = (await events(t.app)).find((x) => x.type === 'case.seeded');
    const n = Number((await t.db.query(`SELECT count(*)::int AS n FROM jarvis_event_acks WHERE event_id = $1`, [e.id])).rows[0].n);
    expect(n).toBe(1);
    const entries = (await auditEntries(p.iris)).filter((x) => x.action === 'event_handled' && x.entity_id === e.id);
    expect(entries).toHaveLength(1);
  });

  it('the ack moves the platform-kept cursor: GET /events without "after" starts after the acknowledged event', async () => {
    const e = (await events(t.app)).find((x) => x.type === 'case.seeded');
    const r = await jv(t.app, 'GET', '/jarvis/v1/events');
    expect(r.statusCode).toBe(200);
    expect(Number(r.json().cursor)).toBeGreaterThanOrEqual(e.seq);
    expect(r.json().events.some((x: any) => x.id === e.id)).toBe(false);
  });

  it('acknowledging an unknown event -> 404', async () => {
    expect((await jv(t.app, 'POST', '/jarvis/v1/events/evt_does_not_exist/ack', { result: 'x' })).statusCode).toBe(404);
  });
});
