// Pre-pilot security review (2026-12-07). Rules: Diesel-Global-Trading-2027/CLAUDE.md, "MVP build order and acceptance
// checks" (before pilot access, test direct links, exports, revoked permissions and cross-company reads and writes),
// "Two-server design" (JARVIS has a scoped API only). Each test names the issue it guards.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID, Client, EMAILS, PASSWORD, signedIn, startTestApp, type TestApp } from '../helpers.js';
import { approvedCompany, tokenFromPath } from './_local.js';
import { readConfig } from '../../platform/src/config.js';
import { attachmentHeader } from '../../platform/src/server.js';
import { safeNext } from '../../platform/src/routes/pages.js';
import { csv } from '../../platform/src/services/cases.js';
import { registerServiceToken } from '../../platform/src/services/jarvis.js';

let t: TestApp;
beforeAll(async () => { t = await startTestApp(); });
afterAll(async () => { await t?.close(); });

describe('Local demo controls answer only on this computer, never through a proxy or another host name', () => {
  it('the message preview (private invitation links) is refused behind a reverse proxy or under a foreign Host', async () => {
    const c = new Client(t.app);
    expect((await c.get('/api/dev/outbox')).statusCode).toBe(200);
    expect((await c.get('/api/dev/outbox', { 'x-forwarded-for': '203.0.113.9' })).statusCode).toBe(404);
    expect((await c.get('/api/dev/outbox', { forwarded: 'for=203.0.113.9' })).statusCode).toBe(404);
    expect((await c.get('/dev/outbox', { 'x-real-ip': '203.0.113.9' })).statusCode).toBe(404);
    // DNS rebinding: a web page that points its own name at 127.0.0.1
    expect((await c.get('/api/dev/outbox', { host: 'attacker.example' })).statusCode).toBe(404);
  });

  it('a rival supplier behind a proxy cannot use "Simulate as" to become the operator', async () => {
    const ines = await signedIn(t.app, EMAILS.ines);
    const r = await ines.post('/dev/simulate-as', { user_id: 'usr_iris' }, { 'x-forwarded-for': '203.0.113.9' });
    expect(r.statusCode).toBe(404);
    expect((await ines.get('/api/me')).json().user.email).toBe(EMAILS.ines);
    const reset = await ines.post('/dev/reset', { confirm: 'yes' }, { host: 'attacker.example:3000' });
    expect(reset.statusCode).toBe(404);
  });

  it('the demo controls are off when the app listens on a network address, and cannot be forced on', () => {
    expect(readConfig({ HOST: '127.0.0.1' } as any).devPreview).toBe(true);
    expect(readConfig({ HOST: '0.0.0.0' } as any).devPreview).toBe(false);
    expect(() => readConfig({ HOST: '0.0.0.0', DEV_PREVIEW: 'true' } as any)).toThrow(/DEV_PREVIEW/);
  });
});

describe('Sign-in', () => {
  it('after sign-in, only redirects to a path on this site', async () => {
    expect(safeNext('/cases/DGT-2027-027')).toBe('/cases/DGT-2027-027');
    for (const bad of ['//attacker.example', '/\\attacker.example', '/\\/attacker.example', 'https://attacker.example', '/x\r\nSet-Cookie: a=b', 42]) {
      expect(safeNext(bad)).toBe('/desk');
    }
    const res = await t.app.inject({ method: 'POST', url: '/signin', payload: { email: EMAILS.mara, password: PASSWORD, next: '/\\attacker.example' } });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/desk');
  });

  it('an unknown email gets the same answer as a wrong password', async () => {
    const c = new Client(t.app);
    const a = await c.post('/api/auth/signin', { email: 'nobody@fictional-test.example', password: 'wrong-password-123' });
    const b = await c.post('/api/auth/signin', { email: EMAILS.omar, password: 'wrong-password-123' });
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(a.json().error).toEqual(b.json().error);
  });

  it('the invitation form cannot be used to guess an existing account password without limit', async () => {
    await t.db.query(`UPDATE users SET locked_until = NULL, failed_logins = 0 WHERE email = $1`, [EMAILS.omar]);
    const { organizationId, iris } = await approvedCompany(t.app);
    const created = await iris.post('/api/admin/invitations', { organization_id: organizationId, full_name: 'Omar Reed', email: EMAILS.omar });
    expect(created.statusCode, created.body).toBe(201);
    const token = tokenFromPath(created.json().invitePath);
    const guest = new Client(t.app);
    for (let i = 0; i < 5; i++) {
      expect((await guest.post(`/api/invitations/${token}/accept`, { password: `guess-number-${i}` })).statusCode).toBe(422);
    }
    // Locked like a sign-in: even the right password waits 15 minutes, on both forms.
    expect((await guest.post(`/api/invitations/${token}/accept`, { password: PASSWORD })).statusCode).toBe(429);
    expect((await new Client(t.app).signIn(EMAILS.omar)).statusCode).toBe(429);
    await t.db.query(`UPDATE users SET locked_until = NULL, failed_logins = 0 WHERE email = $1`, [EMAILS.omar]);
    const ok = await guest.post(`/api/invitations/${token}/accept`, { password: PASSWORD });
    expect(ok.statusCode, ok.body).toBe(200);
  });
});

describe('Downloads and exports', () => {
  it('a document whose file name has quotes, line breaks or accents still downloads, with a safe header', async () => {
    await t.db.query(`INSERT INTO documents (id, case_id, title, version, filename, mime_type, content, access_roles, owner_organization_id, uploaded_by)
      VALUES ('doc_sec_name', $1, 'File name test (fictional)', 1, $2, 'text/plain; charset=utf-8', $3, $4, NULL, 'usr_mara')`,
      [CASE_ID, 'Spéc "sheet"\r\nX-Evil: 1 – v2.txt', Buffer.from('fictional'), ['buyer', 'supplier', 'seller_finance']]);
    const mara = await signedIn(t.app, EMAILS.mara);
    const res = await mara.get(`/api/cases/${CASE_ID}/documents/doc_sec_name`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-evil']).toBeUndefined();
    const cd = String(res.headers['content-disposition']);
    expect(cd).toMatch(/^attachment; filename="[\x20-\x7e]+"; filename\*=UTF-8''/);
    expect(cd).not.toMatch(/[\r\n]/);
    expect(attachmentHeader('a"b\\c.pdf')).toContain('filename="a_b_c.pdf"');
  });

  it('a partner-typed value cannot run as a spreadsheet formula in the case export', () => {
    expect(csv('=HYPERLINK("https://attacker.example","x")')).toBe(`"'=HYPERLINK(""https://attacker.example"",""x"")"`);
    expect(csv('+1+1')).toBe("'+1+1");
    expect(csv('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csv('-12.5')).toBe('-12.5');
    expect(csv('Diesel 10 ppm')).toBe('Diesel 10 ppm');
  });

  it('pages send HSTS only when the session cookie is marked secure (HTTPS)', async () => {
    expect((await new Client(t.app).get('/')).headers['strict-transport-security']).toBeUndefined();
  });
});

describe('JARVIS service token', () => {
  it('a rotated token replaces the old one at start-up; the old token stops working at once', async () => {
    const old = 'old-fictional-service-token-000000000000000';
    const fresh = 'new-fictional-service-token-111111111111111';
    await registerServiceToken(t.db, old);
    const call = (tok: string) => t.app.inject({ method: 'GET', url: '/jarvis/v1/events', headers: { authorization: `Bearer ${tok}` } });
    expect((await call(old)).statusCode).toBe(200);
    await registerServiceToken(t.db, fresh, 'JARVIS worker', { replace: true });
    expect((await call(old)).statusCode).toBe(401);
    expect((await call(fresh)).statusCode).toBe(200);
  });

  it('the service token opens nothing outside the JARVIS API', async () => {
    const tok = 'new-fictional-service-token-111111111111111';
    for (const url of [`/api/cases/${CASE_ID}`, '/api/admin/audit', '/desk', '/api/dev/outbox']) {
      const r = await t.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${tok}` } });
      expect(r.statusCode, url).toBe(403);
    }
  });
});
