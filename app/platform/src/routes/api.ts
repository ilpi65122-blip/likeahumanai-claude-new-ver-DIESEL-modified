// JSON API. Every route checks the signed-in user on the server (see authz.ts). The pages call the same services.
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AppContext } from '../server.js';
import { attachmentHeader, isLocalRequest, SESSION_COOKIE } from '../server.js';
import { isActiveMembership, requireActor, requireOperator } from '../authz.js';
import { recordSignIn, signIn, signOut } from '../services/auth.js';
import * as apps from '../services/applications.js';
import * as invs from '../services/invitations.js';
import * as orgs from '../services/organizations.js';
import * as cases from '../services/cases.js';
import * as rfq from '../services/rfq.js';
import * as stl from '../services/settlement.js';
import * as brk from '../services/brokerage.js';
import { todayOf } from '../config.js';
import { listAudit, listOutbox } from '../services/audit.js';
import { notFound } from '../security.js';

export function setSessionCookie(reply: FastifyReply, token: string, secure: boolean) {
  reply.setCookie(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure, maxAge: 12 * 3600 });
}

export async function apiRoutes(api: FastifyInstance, { db, config }: AppContext) {
  const meView = (a: NonNullable<Awaited<ReturnType<typeof requireActor>>>) => ({
    user: { id: a.userId, fullName: a.fullName, email: a.email, platformPermissions: a.platformPermissions },
    memberships: a.memberships.map((m) => ({
      id: m.id, organizationId: m.organization_id, organizationName: m.organization_name, organizationStatus: m.organization_status,
      status: m.status, statusReason: m.status_reason, active: isActiveMembership(m), permissions: m.permissions, jobTitle: m.job_title,
    })),
    csrfToken: a.csrfToken,
  });

  /* Public: applications */
  api.post('/applications', async (req, reply) => reply.code(201).send(await apps.submitApplication(db, req.body)));
  api.get<{ Params: { token: string } }>('/applications/status/:token', async (req) => apps.getApplicationByToken(db, req.params.token));
  api.post<{ Params: { token: string } }>('/applications/status/:token/resubmit', async (req) => apps.resubmitApplication(db, req.params.token, req.body));

  /* Sign-in */
  api.post('/auth/signin', async (req, reply) => {
    const body = (req.body ?? {}) as any;
    const { sessionToken, actor } = await signIn(db, body.email, body.password);
    await recordSignIn(db, actor);
    setSessionCookie(reply, sessionToken, config.cookieSecure);
    return meView(actor);
  });
  api.post('/auth/signout', async (req, reply) => {
    await signOut(db, req.sessionToken);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });
  api.get('/me', async (req) => meView(requireActor(req.actor)));

  /* Invitations (public link) */
  api.get<{ Params: { token: string } }>('/invitations/:token', async (req) => {
    const { invitation, existingAccount } = await invs.getInvitationByToken(db, req.params.token);
    const { organization_status, ...rest } = invitation;
    return { invitation: rest, existingAccount };
  });
  api.post<{ Params: { token: string } }>('/invitations/:token/accept', async (req, reply) => {
    const result = await invs.acceptInvitation(db, req.params.token, req.body);
    setSessionCookie(reply, result.sessionToken, config.cookieSecure);
    return { userId: result.userId, membershipId: result.membershipId };
  });

  /* Operator: admission */
  api.get<{ Querystring: { status?: string } }>('/admin/applications', async (req) => ({ applications: await apps.listApplications(db, req.actor, req.query.status) }));
  api.get<{ Params: { id: string } }>('/admin/applications/:id', async (req) => apps.getApplication(db, req.actor, req.params.id));
  api.post<{ Params: { id: string } }>('/admin/applications/:id/approve', async (req) => apps.approveApplication(db, req.actor, req.params.id, (req.body as any)?.expected_version));
  api.post<{ Params: { id: string } }>('/admin/applications/:id/reject', async (req) => {
    const b = (req.body ?? {}) as any;
    return apps.rejectApplication(db, req.actor, req.params.id, b.reason, b.expected_version);
  });

  /* Operator: partner CRM */
  api.get('/admin/organizations', async (req) => ({ organizations: await orgs.listOrganizations(db, req.actor) }));
  api.post<{ Params: { id: string } }>('/admin/organizations/:id/revoke', async (req) => orgs.revokeOrganization(db, req.actor, req.params.id, (req.body as any)?.reason));
  api.post<{ Params: { id: string } }>('/admin/memberships/:id/revoke', async (req) => orgs.revokeMembership(db, req.actor, req.params.id, (req.body as any)?.reason));
  api.get('/admin/invitations', async (req) => ({ invitations: await invs.listInvitations(db, req.actor) }));
  api.post('/admin/invitations', async (req, reply) => {
    const r = await invs.createInvitation(db, req.actor, req.body);
    // The link is returned to the operator because live email is disabled (local preview only).
    return reply.code(201).send({ id: r.id, status: r.status, invitePath: r.invitePath });
  });
  api.post<{ Params: { id: string } }>('/admin/invitations/:id/revoke', async (req) => invs.revokeInvitation(db, req.actor, req.params.id, (req.body as any)?.reason));
  api.get('/admin/audit', async (req) => {
    requireOperator(req.actor, 'audit.view');
    return { entries: await listAudit(db, 500) };
  });

  /* Partner: company */
  api.get<{ Params: { id: string } }>('/organizations/:id', async (req) => orgs.getOrganization(db, req.actor, req.params.id));
  api.patch<{ Params: { id: string } }>('/organizations/:id', async (req) => orgs.updateOrganization(db, req.actor, req.params.id, req.body));

  /* Partner: cases */
  api.get('/cases', async (req) => ({ cases: await cases.listMyCases(db, req.actor) }));
  api.get<{ Params: { id: string } }>('/cases/:id', async (req) => cases.getCase(db, req.actor, req.params.id, todayOf(config)));
  api.get<{ Params: { id: string } }>('/cases/:id/export.csv', async (req, reply) => {
    const body = await cases.exportCase(db, req.actor, req.params.id, todayOf(config));
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition', attachmentHeader(`${req.params.id}-summary.csv`)).send(body);
  });
  api.get<{ Params: { id: string; docId: string } }>('/cases/:id/documents/:docId', async (req, reply) => {
    const d = await cases.downloadDocument(db, req.actor, req.params.id, req.params.docId);
    return reply.type(d.mimeType).header('Content-Disposition', attachmentHeader(d.filename)).send(d.content);
  });

  /* Milestone 2: RFQs, offers, corrections and award */
  type CaseP = { Params: { id: string } };
  type OfferP = { Params: { id: string; offerId: string } };
  const big = { bodyLimit: 8 * 1024 * 1024 }; // JSON offers may carry a base64 specification sheet (PDF ≤ 5 MB)
  api.post('/rfqs', async (req, reply) => reply.code(201).send(await rfq.createRfq(db, req.actor, req.body, todayOf(config))));
  api.get<CaseP>('/cases/:id/rfq/directory', async (req) => rfq.supplierDirectory(db, req.actor, req.params.id));
  api.post<CaseP>('/cases/:id/rfq/invitations', async (req, reply) => reply.code(201).send(await rfq.inviteSupplier(db, req.actor, req.params.id, req.body, todayOf(config))));
  api.get<OfferP>('/cases/:id/offers/:offerId', async (req) => rfq.getOffer(db, req.actor, req.params.id, req.params.offerId, todayOf(config)));
  api.post<CaseP>('/cases/:id/offers', big, async (req, reply) => reply.code(201).send(await rfq.submitOffer(db, req.actor, req.params.id, req.body, todayOf(config))));
  api.post<OfferP>('/cases/:id/offers/:offerId/revisions', big, async (req, reply) =>
    reply.code(201).send(await rfq.reviseOffer(db, req.actor, req.params.id, req.params.offerId, req.body, todayOf(config))));
  api.post<OfferP>('/cases/:id/offers/:offerId/correction', async (req) => rfq.requestCorrection(db, req.actor, req.params.id, req.params.offerId, req.body));
  api.post<OfferP>('/cases/:id/offers/:offerId/withdraw', async (req) => rfq.withdrawOffer(db, req.actor, req.params.id, req.params.offerId, req.body));
  api.post<CaseP>('/cases/:id/award', async (req) => rfq.selectRevision(db, req.actor, req.params.id, req.body, todayOf(config)));

  /* Milestone 3: contract, delivery, invoice, payment matching and closure */
  type ExcP = { Params: { id: string; excId: string } };
  api.get<CaseP>('/cases/:id/dossier', async (req) => stl.getDossier(db, req.actor, req.params.id));
  api.post<CaseP>('/cases/:id/contract/versions', async (req, reply) => reply.code(201).send(await stl.replaceContract(db, req.actor, req.params.id, req.body)));
  api.post<CaseP>('/cases/:id/contract/signatures', async (req, reply) => reply.code(201).send(await stl.signContract(db, req.actor, req.params.id, req.body)));
  api.post<CaseP>('/cases/:id/discharges', big, async (req, reply) => reply.code(201).send(await stl.recordDischarge(db, req.actor, req.params.id, req.body)));
  api.post<CaseP>('/cases/:id/delivery/discrepancy', async (req, reply) => reply.code(201).send(await stl.reportDiscrepancy(db, req.actor, req.params.id, req.body)));
  api.post<CaseP>('/cases/:id/delivery/acceptance', async (req, reply) => reply.code(201).send(await stl.acceptDelivery(db, req.actor, req.params.id, req.body)));
  api.post<ExcP>('/cases/:id/exceptions/:excId/resolve', async (req) => stl.resolveException(db, req.actor, req.params.id, req.params.excId, req.body));
  api.post<CaseP>('/cases/:id/invoice', async (req, reply) => reply.code(201).send(await stl.issueInvoice(db, req.actor, req.params.id, req.body)));
  api.post<CaseP>('/cases/:id/receipts', big, async (req, reply) => reply.code(201).send(await stl.recordReceipt(db, req.actor, req.params.id, req.body)));
  api.post<CaseP>('/cases/:id/close', async (req) => stl.closeCase(db, req.actor, req.params.id, req.body));

  /* Milestone 5 (pilot): DGT as broker. Mandate, fee agreement, commission and fee payments. */
  type FeeP = { Params: { id: string; feeId: string } };
  api.get<CaseP>('/cases/:id/brokerage', async (req) => brk.getBrokerage(db, req.actor, req.params.id));
  api.post<CaseP>('/cases/:id/brokerage', async (req, reply) => reply.code(201).send(await brk.createMandate(db, req.actor, req.params.id, req.body)));
  api.post<CaseP>('/cases/:id/brokerage/signatures', async (req, reply) => reply.code(201).send(await brk.signFeeAgreement(db, req.actor, req.params.id, req.body)));
  api.post<FeeP>('/cases/:id/brokerage/fees/:feeId/payment', async (req, reply) => reply.code(201).send(await brk.confirmFeePayment(db, req.actor, req.params.id, req.params.feeId, req.body)));

  /* Local message preview (development only, this computer only). */
  api.get('/dev/outbox', async (req) => {
    if (!config.devPreview || !isLocalRequest(req)) throw notFound();
    return { delivery: 'preview_only', events: await listOutbox(db) };
  });
}
