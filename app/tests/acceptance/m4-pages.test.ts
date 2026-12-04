// Milestone 4 acceptance tests: the JARVIS screen, the case page panel and the trade desk counts (server-rendered pages).
// Rules: Diesel-Global-Trading-2027/CLAUDE.md "Screens and menus" (JARVIS: incoming tasks, source documents, drafts, approval queue,
// delivery failures and retries), "People and permissions" (Leon "Cannot see rival bids"); instruction.md "Design" (JARVIS menu
// item, case page panel "Demo queue · external delivery disabled", desk counts) and "Working means" ("Everything I can click is
// either backed by the database or labelled "Simulated"").
// Contract: app/docs/api-contract.md "Milestone 4" > "Pages". Text checks only (no class names; the design restyle changes markup).
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID } from '../helpers.js';
import { createAttachmentCheck, inbound, email, setup, type People, type TestApp } from './_m4.js';

let t: TestApp;
let p: People;

beforeAll(async () => {
  ({ t, p } = await setup());
  await createAttachmentCheck(t.app);
  await inbound(t.app, email({ from: 'someone@unknown-sender.example' })); // one manual review item
});
afterAll(async () => { await t?.close(); });

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&middot;|&#183;/g, '·').replace(/\s+/g, ' ');

describe('/jarvis page (contract "Pages")', () => {
  it('Mara: /jarvis -> 200, says "Simulated" and shows the approval queue with the correction draft', async () => {
    const r = await p.mara.get('/jarvis');
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('Simulated');
    expect(text(r.body)).toMatch(/approval queue/i);
    expect(text(r.body)).toMatch(/Correction request/i);
  });
  it('Iris: /jarvis -> 200, says "Simulated", shows Manual review and Delivery failures and retries', async () => {
    const r = await p.iris.get('/jarvis');
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('Simulated');
    expect(text(r.body)).toMatch(/Manual review/);
    expect(text(r.body)).toMatch(/Delivery failures/);
  });
  it('Mara\'s /jarvis has no Manual review section (operator only)', async () => {
    const r = await p.mara.get('/jarvis');
    expect(text(r.body)).not.toMatch(/unknown-sender\.example/);
  });
  it('Ines (rival): /jarvis has no North Quay item', async () => {
    const r = await p.ines.get('/jarvis');
    expect(r.statusCode).toBe(200);
    expect(text(r.body)).not.toMatch(/North Quay/);
  });
  it('Eva (broker): /jarvis shows no case item (no DGT-2027-027 task)', async () => {
    const r = await p.eva.get('/jarvis');
    expect([200, 403]).toContain(r.statusCode);
    expect(text(r.body)).not.toMatch(/Attachment check/);
  });
  it('Sofia (unrelated): /jarvis shows no DGT-2027-027 item', async () => {
    const r = await p.sofia.get('/jarvis');
    expect([200, 403]).toContain(r.statusCode);
    expect(text(r.body)).not.toMatch(/Attachment check|North Quay/);
  });
  it('signed out: /jarvis -> 303 to /signin', async () => {
    const r = await p.anon.get('/jarvis');
    expect(r.statusCode).toBe(303);
    expect(String(r.headers.location)).toContain('/signin');
  });
  it('the JARVIS status badge says offline (no heartbeat in this test)', async () => {
    const r = await p.mara.get('/jarvis');
    expect(text(r.body)).toMatch(/JARVIS is offline/);
  });
});

describe('Case page JARVIS panel (instruction.md "Design"; prototype "JARVIS · DGT-2027-027")', () => {
  it('Mara\'s case page has the JARVIS panel with the Attachment check and "Demo queue · external delivery disabled"', async () => {
    const r = await p.mara.get(`/cases/${CASE_ID}`);
    expect(r.statusCode).toBe(200);
    const s = text(r.body);
    expect(s).toContain(`JARVIS · ${CASE_ID}`);
    expect(s).toMatch(/Attachment check/);
    expect(s).toContain('Demo queue · external delivery disabled');
  });
  it('Leon\'s case page shows the Attachment check on his own offer', async () => {
    expect(text((await p.leon.get(`/cases/${CASE_ID}`)).body)).toMatch(/Attachment check/);
  });
  it('Ines\'s case page shows no North Quay Attachment check', async () => {
    const r = await p.ines.get(`/cases/${CASE_ID}`);
    expect(r.statusCode).toBe(200);
    expect(text(r.body)).not.toMatch(/Attachment check/);
  });
});

describe('Trade desk JARVIS counts (instruction.md "Design": "Trade desk")', () => {
  it('Mara\'s desk shows JARVIS drafts for her review (1)', async () => {
    const s = text((await p.mara.get('/desk')).body);
    expect(s).toMatch(/JARVIS/);
    expect(s).toMatch(/Drafts for your review\s*1\b/);
  });
  it('Iris\'s desk shows Manual review (1) and Delivery failures (0)', async () => {
    const s = text((await p.iris.get('/desk')).body);
    expect(s).toMatch(/Manual review\s*1\b/);
    expect(s).toMatch(/Delivery failures\s*0\b/);
  });
});
