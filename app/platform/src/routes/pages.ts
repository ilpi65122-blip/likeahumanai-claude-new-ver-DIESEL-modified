// Server-rendered pages. They work without JavaScript and call the same services (and permission checks) as the API.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from '../server.js';
import { isLoopback, SESSION_COOKIE } from '../server.js';
import { isOperator, requireActor, requireOperator, type Actor } from '../authz.js';
import { recordSignIn, signIn, signOut } from '../services/auth.js';
import * as apps from '../services/applications.js';
import * as invs from '../services/invitations.js';
import * as orgs from '../services/organizations.js';
import * as cases from '../services/cases.js';
import * as rfq from '../services/rfq.js';
import * as stl from '../services/settlement.js';
import { todayOf } from '../config.js';
import { formFields } from '../server.js';
import { newRfqPage, offerPage, type CaseExtras } from '../views/rfq.js';
import { isActiveMembership } from '../authz.js';
import { listAudit, listOutbox } from '../services/audit.js';
import { HttpError, notFound } from '../security.js';
import { page } from '../views/layout.js';
import * as v from '../views/pages.js';
import type { Raw } from '../views/html.js';
import { setSessionCookie } from './api.js';

const NOTICES: Record<string, string> = {
  approved: 'Company approved and created. Create a named invitation next.',
  rejected: 'Application returned to the applicant with your reason.',
  resubmitted: 'Corrected application resubmitted. It is pending review again.',
  revoked: 'Access revoked. The change took effect immediately.',
  saved: 'Saved.',
  welcome: 'Invitation accepted. Welcome to the DGT workspace.',
  inv_revoked: 'Invitation revoked.',
  rfq_issued: 'Private request issued. Invite the suppliers who should quote.',
  invited: 'Supplier invited. The invitation is in the local message preview (not sent).',
  offer_submitted: 'Offer submitted. Only the buyer sees it.',
  offer_revised: 'Revised offer submitted. The earlier revision is kept unchanged.',
  correction: 'Correction requested. The revision is kept and the supplier is assigned the correction.',
  withdrawn: 'Offer withdrawn.',
  selected: 'Revision selected. The award is locked to it and contract v1 is drafted.',
  contract_replaced: 'Draft contract replaced. The earlier version is kept.',
  signed: 'Signature recorded (simulated, not legally binding).',
  discharge: 'Discharge evidence recorded. The buyer has been told and will check it against the contract quantity.',
  discrepancy: 'Discrepancy reported. An exception is open with the reviewer and closure is blocked.',
  resolved: 'Exception resolved. The buyer can now confirm the agreed quantity.',
  delivered: 'Delivery confirmed.',
  invoiced: 'Cargo invoice issued.',
  receipt: 'Receipt matched to the invoice. No money moved through DGT.',
  closed: 'Case closed. The dossier is now read only.',
};

export async function pageRoutes(app: FastifyInstance, { db, config }: AppContext) {
  const send = (req: FastifyRequest, reply: FastifyReply, title: string, body: Raw, opts: { current?: string; hero?: Raw; status?: number } = {}) => {
    const n = (req.query as any)?.notice as string | undefined;
    const flash = n && NOTICES[n] ? { kind: 'ok' as const, text: NOTICES[n] } : null;
    return reply.code(opts.status ?? 200).type('text/html; charset=utf-8')
      .send(page(body, { title, actor: req.actor, current: opts.current, hero: opts.hero, flash, devPreview: config.devPreview }));
  };
  const signedIn = (req: FastifyRequest, reply: FastifyReply): Actor | null => {
    if (!req.actor) {
      reply.redirect(`/signin?next=${encodeURIComponent(req.url)}`, 303);
      return null;
    }
    return req.actor;
  };
  const isValidation = (e: unknown): e is HttpError => e instanceof HttpError && (e.code === 'validation' || e.status === 409);

  /* Public */
  app.get('/', async (req, reply) => send(req, reply, 'Private diesel trading desk', v.landing(), { current: '/', hero: v.landingHero() }));

  app.get('/apply', async (req, reply) => send(req, reply, 'Request access', v.applyPage({}, undefined), { current: '/apply' }));
  app.post('/apply', async (req, reply) => {
    try {
      const r = await apps.submitApplication(db, req.body);
      return send(req, reply, 'Application received', v.applySubmitted(r.reference, r.statusPath), { status: 201 });
    } catch (e) {
      if (!isValidation(e)) throw e;
      const b = req.body as any;
      const values = { ...b, commercial_roles: [].concat(b?.commercial_roles ?? []), confirm_fictional: !!b?.confirm_fictional };
      return send(req, reply, 'Request access', v.applyPage(values, e.fields, e.message), { status: 422, current: '/apply' });
    }
  });

  app.get<{ Params: { token: string } }>('/apply/status/:token', async (req, reply) => {
    const { application, revisions, history } = await apps.getApplicationByToken(db, req.params.token);
    return send(req, reply, `Application ${application.reference}`, v.applicationStatusPage(application, revisions, history, `/apply/status/${req.params.token}`));
  });
  app.post<{ Params: { token: string } }>('/apply/status/:token/resubmit', async (req, reply) => {
    const path = `/apply/status/${req.params.token}`;
    try {
      await apps.resubmitApplication(db, req.params.token, req.body);
      return reply.redirect(`${path}?notice=resubmitted`, 303);
    } catch (e) {
      if (!isValidation(e)) throw e;
      const { application, revisions, history } = await apps.getApplicationByToken(db, req.params.token);
      const b = req.body as any;
      const values = { ...b, commercial_roles: [].concat(b?.commercial_roles ?? []), confirm_fictional: !!b?.confirm_fictional };
      return send(req, reply, `Application ${application.reference}`, v.applicationStatusPage(application, revisions, history, path, e.fields, values, e.message), { status: e.status });
    }
  });

  app.get<{ Querystring: { next?: string } }>('/signin', async (req, reply) => {
    if (req.actor) return reply.redirect('/desk', 303);
    return send(req, reply, 'Partner sign-in', v.signInPage('', undefined, req.query.next), { current: '/signin' });
  });
  app.post('/signin', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    try {
      const { sessionToken, actor } = await signIn(db, b.email, b.password);
      await recordSignIn(db, actor);
      setSessionCookie(reply, sessionToken, config.cookieSecure);
      const next = typeof b.next === 'string' && b.next.startsWith('/') && !b.next.startsWith('//') ? b.next : '/desk';
      return reply.redirect(next, 303);
    } catch (e) {
      if (!(e instanceof HttpError) || ![401, 429].includes(e.status)) throw e;
      return send(req, reply, 'Partner sign-in', v.signInPage(String(b.email ?? ''), e.message, b.next), { status: e.status, current: '/signin' });
    }
  });
  app.post('/signout', async (req, reply) => {
    await signOut(db, req.sessionToken);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.redirect('/', 303);
  });

  app.get<{ Params: { token: string } }>('/invite/:token', async (req, reply) => {
    const { invitation, existingAccount } = await invs.getInvitationByToken(db, req.params.token);
    return send(req, reply, 'Invitation', v.invitationPage(invitation, existingAccount, req.params.token));
  });
  app.post<{ Params: { token: string } }>('/invite/:token', async (req, reply) => {
    try {
      const r = await invs.acceptInvitation(db, req.params.token, req.body);
      setSessionCookie(reply, r.sessionToken, config.cookieSecure);
      return reply.redirect('/desk?notice=welcome', 303);
    } catch (e) {
      if (!isValidation(e)) throw e;
      const { invitation, existingAccount } = await invs.getInvitationByToken(db, req.params.token);
      return send(req, reply, 'Invitation', v.invitationPage(invitation, existingAccount, req.params.token, e.fields, e.message), { status: e.status });
    }
  });

  app.get('/dev/outbox', async (req, reply) => {
    if (!config.devPreview || !isLoopback(req.ip)) throw notFound();
    return send(req, reply, 'Message preview', v.outboxPage(await listOutbox(db)), { current: '/dev/outbox' });
  });

  /* Private */
  app.get('/desk', async (req, reply) => {
    const actor = signedIn(req, reply);
    if (!actor) return reply;
    const myCases = await cases.listMyCases(db, actor);
    let operatorData;
    if (isOperator(actor, 'admission.review')) {
      const all = await apps.listApplications(db, actor);
      const counts: Record<string, number> = {};
      for (const a of all) counts[a.status] = (counts[a.status] ?? 0) + 1;
      const invitations = (await invs.listInvitations(db, actor)).filter((i) => i.status === 'pending' && !i.expired).length;
      operatorData = { pending: all.filter((a) => a.status === 'pending'), counts, invitations };
    }
    return send(req, reply, 'Trade desk', v.deskPage(actor, myCases, operatorData), { current: '/desk' });
  });

  const today = () => todayOf(config);
  const caseView = async (actor: Actor, caseId: string, extras: CaseExtras = {}) => {
    const view: any = await cases.getCase(db, actor, caseId, today());
    const directory = view.rfq && view.permissions?.includes('rfq.invite') && view.rfq.status === 'open'
      ? await rfq.supplierDirectory(db, actor, caseId) : null;
    return v.casePage(view, actor, { ...extras, directory });
  };
  app.get<{ Params: { id: string } }>('/cases/:id', async (req, reply) => {
    const actor = signedIn(req, reply);
    if (!actor) return reply;
    return send(req, reply, `Case ${req.params.id}`, await caseView(actor, req.params.id));
  });

  /* Milestone 2: RFQs, offers, corrections and award. Same services and checks as the API. */
  const rfqCompany = (actor: Actor) => actor.memberships.find((m) => isActiveMembership(m) && !m.is_operator_org && m.permissions.includes('rfq.create'));
  app.get('/rfqs/new', async (req, reply) => {
    const actor = signedIn(req, reply);
    if (!actor) return reply;
    const m = rfqCompany(actor);
    if (!m) throw new HttpError(403, 'Only a company admin with an active membership may issue a request for quotation.', 'forbidden');
    return send(req, reply, 'New request for quotation', newRfqPage(actor, m.organization_name), { current: '/desk' });
  });
  app.post('/rfqs', async (req, reply) => {
    const actor = requireActor(req.actor);
    try {
      const r = await rfq.createRfq(db, actor, req.body, today());
      return reply.redirect(`/cases/${r.caseId}?notice=rfq_issued#invite`, 303);
    } catch (e) {
      if (!isValidation(e)) throw e;
      return send(req, reply, 'New request for quotation', newRfqPage(actor, rfqCompany(actor)?.organization_name ?? '', req.body as any, e.fields, e.message), { status: e.status });
    }
  });
  /** Runs a case action; on a validation error or conflict, shows the case again with the message next to the form. */
  const caseAction = async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply, form: string,
    run: (actor: Actor, body: Record<string, unknown>) => Promise<unknown>, notice: string, anchor: string) => {
    const actor = requireActor(req.actor);
    const body = req.isMultipart() ? await formFields(req.body) : ((req.body ?? {}) as Record<string, unknown>);
    try {
      await run(actor, body);
      return reply.redirect(`/cases/${req.params.id}?notice=${notice}${anchor}`, 303);
    } catch (e) {
      if (!isValidation(e)) throw e;
      const { specification_file, evidence_file, statement_file, _csrf, ...values } = body;
      return send(req, reply, `Case ${req.params.id}`, await caseView(actor, req.params.id, { errors: e.fields, values, message: e.message, form }), { status: e.status });
    }
  };
  type OP = { Params: { id: string; offerId: string } };
  app.post<{ Params: { id: string } }>('/cases/:id/rfq/invitations', async (req, reply) => caseAction(req, reply, 'invite', (a, b) => {
    const [organization_id, user_id] = String(b.invitee ?? '').split('|');
    return rfq.inviteSupplier(db, a, req.params.id, { ...b, organization_id, user_id }, today());
  }, 'invited', '#rfq'));
  app.post<{ Params: { id: string } }>('/cases/:id/offers', async (req, reply) => caseAction(req, reply, 'offer', (a, b) => rfq.submitOffer(db, a, req.params.id, b, today()), 'offer_submitted', '#your-offer'));
  app.post<OP>('/cases/:id/offers/:offerId/revisions', async (req, reply) => caseAction(req, reply, 'offer', (a, b) => rfq.reviseOffer(db, a, req.params.id, req.params.offerId, b, today()), 'offer_revised', '#your-offer'));
  app.post<OP>('/cases/:id/offers/:offerId/correction', async (req, reply) => caseAction(req, reply, `correction:${req.params.offerId}`, (a, b) => rfq.requestCorrection(db, a, req.params.id, req.params.offerId, b), 'correction', '#offers'));
  app.post<OP>('/cases/:id/offers/:offerId/withdraw', async (req, reply) => caseAction(req, reply, 'withdraw', (a, b) => rfq.withdrawOffer(db, a, req.params.id, req.params.offerId, b), 'withdrawn', '#your-offer'));
  app.post<{ Params: { id: string } }>('/cases/:id/award', async (req, reply) => caseAction(req, reply, 'award', (a, b) => rfq.selectRevision(db, a, req.params.id, b, today()), 'selected', ''));
  /* Milestone 3: contract, delivery, invoice, payment matching and closure. Same services and checks as the API. */
  type CP = { Params: { id: string } };
  app.post<CP>('/cases/:id/contract/versions', async (req, reply) => caseAction(req, reply, 'contract', (a, b) => stl.replaceContract(db, a, req.params.id, b), 'contract_replaced', '#contract'));
  app.post<CP>('/cases/:id/contract/signatures', async (req, reply) => caseAction(req, reply, 'sign', (a, b) => stl.signContract(db, a, req.params.id, b), 'signed', '#contract'));
  app.post<CP>('/cases/:id/discharges', async (req, reply) => caseAction(req, reply, 'discharge', (a, b) => stl.recordDischarge(db, a, req.params.id, b), 'discharge', '#delivery'));
  app.post<CP>('/cases/:id/delivery/discrepancy', async (req, reply) => caseAction(req, reply, 'discrepancy', (a, b) => stl.reportDiscrepancy(db, a, req.params.id, b), 'discrepancy', '#exceptions'));
  app.post<CP>('/cases/:id/delivery/acceptance', async (req, reply) => caseAction(req, reply, 'accept', (a, b) => stl.acceptDelivery(db, a, req.params.id, b), 'delivered', '#delivery'));
  app.post<{ Params: { id: string; excId: string } }>('/cases/:id/exceptions/:excId/resolve', async (req, reply) =>
    caseAction(req, reply, `resolve:${req.params.excId}`, (a, b) => stl.resolveException(db, a, req.params.id, req.params.excId, b), 'resolved', '#delivery'));
  app.post<CP>('/cases/:id/invoice', async (req, reply) => caseAction(req, reply, 'invoice', (a, b) => stl.issueInvoice(db, a, req.params.id, b), 'invoiced', '#invoice'));
  app.post<CP>('/cases/:id/receipts', async (req, reply) => caseAction(req, reply, 'receipt', (a, b) => stl.recordReceipt(db, a, req.params.id, b), 'receipt', '#payment'));
  app.post<CP>('/cases/:id/close', async (req, reply) => caseAction(req, reply, 'close', (a, b) => stl.closeCase(db, a, req.params.id, b), 'closed', ''));
  app.get<OP>('/cases/:id/offers/:offerId', async (req, reply) => {
    const actor = signedIn(req, reply);
    if (!actor) return reply;
    const r = await rfq.getOffer(db, actor, req.params.id, req.params.offerId, today());
    return send(req, reply, `${r.offer.company} offer`, offerPage(actor, r));
  });
  app.get<{ Params: { id: string } }>('/cases/:id/export.csv', async (req, reply) => {
    if (!signedIn(req, reply)) return reply;
    const body = await cases.exportCase(db, req.actor, req.params.id, todayOf(config));
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${req.params.id}-summary.csv"`).send(body);
  });
  app.get<{ Params: { id: string; docId: string } }>('/cases/:id/documents/:docId', async (req, reply) => {
    if (!signedIn(req, reply)) return reply;
    const d = await cases.downloadDocument(db, req.actor, req.params.id, req.params.docId);
    return reply.type(d.mimeType).header('Content-Disposition', `attachment; filename="${d.filename}"`).send(d.content);
  });

  app.get<{ Params: { id: string } }>('/company/:id', async (req, reply) => {
    const actor = signedIn(req, reply);
    if (!actor) return reply;
    const r = await orgs.getOrganization(db, actor, req.params.id);
    return send(req, reply, r.organization.name, v.companyPage(actor, r.organization, r.members, r.canEdit), { current: `/company/${req.params.id}` });
  });
  app.post<{ Params: { id: string } }>('/company/:id', async (req, reply) => {
    const actor = requireActor(req.actor);
    try {
      await orgs.updateOrganization(db, actor, req.params.id, req.body);
      return reply.redirect(`/company/${req.params.id}?notice=saved`, 303);
    } catch (e) {
      if (!isValidation(e)) throw e;
      const r = await orgs.getOrganization(db, actor, req.params.id);
      return send(req, reply, r.organization.name, v.companyPage(actor, r.organization, r.members, r.canEdit, e.fields), { status: e.status });
    }
  });

  /* Operator */
  app.get<{ Querystring: { status?: string } }>('/admin/applications', async (req, reply) => {
    if (!signedIn(req, reply)) return reply;
    const list = await apps.listApplications(db, req.actor, req.query.status);
    return send(req, reply, 'Applications', v.adminApplicationsPage(list, req.query.status), { current: '/admin/applications' });
  });
  app.get<{ Params: { id: string } }>('/admin/applications/:id', async (req, reply) => {
    const actor = signedIn(req, reply);
    if (!actor) return reply;
    const r = await apps.getApplication(db, actor, req.params.id);
    return send(req, reply, r.application.company_name, v.adminApplicationPage(actor, r.application, r.revisions, r.history), { current: '/admin/applications' });
  });
  app.post<{ Params: { id: string } }>('/admin/applications/:id/approve', async (req, reply) => {
    const actor = requireActor(req.actor);
    await apps.approveApplication(db, actor, req.params.id, (req.body as any)?.expected_version);
    return reply.redirect(`/admin/applications/${req.params.id}?notice=approved`, 303);
  });
  app.post<{ Params: { id: string } }>('/admin/applications/:id/reject', async (req, reply) => {
    const actor = requireActor(req.actor);
    const b = (req.body ?? {}) as any;
    try {
      await apps.rejectApplication(db, actor, req.params.id, b.reason, b.expected_version);
      return reply.redirect(`/admin/applications/${req.params.id}?notice=rejected`, 303);
    } catch (e) {
      if (!(e instanceof HttpError) || e.code !== 'validation') throw e;
      const r = await apps.getApplication(db, actor, req.params.id);
      return send(req, reply, r.application.company_name, v.adminApplicationPage(actor, r.application, r.revisions, r.history, e.fields), { status: 422 });
    }
  });

  app.get('/admin/companies', async (req, reply) => {
    const actor = signedIn(req, reply);
    if (!actor) return reply;
    const list = await orgs.listOrganizations(db, actor);
    const details = new Map();
    for (const o of list) details.set(o.id, (await orgs.getOrganization(db, actor, o.id)).members ?? []);
    return send(req, reply, 'Partner CRM', v.adminCompaniesPage(actor, list, details), { current: '/admin/companies' });
  });
  app.post<{ Params: { id: string } }>('/admin/memberships/:id/revoke', async (req, reply) => {
    await orgs.revokeMembership(db, requireActor(req.actor), req.params.id, (req.body as any)?.reason);
    return reply.redirect('/admin/companies?notice=revoked', 303);
  });
  app.post<{ Params: { id: string } }>('/admin/companies/:id/revoke', async (req, reply) => {
    await orgs.revokeOrganization(db, requireActor(req.actor), req.params.id, (req.body as any)?.reason);
    return reply.redirect('/admin/companies?notice=revoked', 303);
  });

  const invitationsView = async (actor: Actor, values: any, errors?: Record<string, string>, message?: string, created?: { invitePath: string }) => {
    const [list, orgList, caseList] = await Promise.all([
      invs.listInvitations(db, actor), orgs.listOrganizations(db, actor), db.query<{ id: string; title: string }>('SELECT id, title FROM cases ORDER BY id'),
    ]);
    return v.adminInvitationsPage(actor, list, orgList, caseList.rows, values, errors, message, created);
  };
  app.get<{ Querystring: Record<string, string> }>('/admin/invitations', async (req, reply) => {
    const actor = signedIn(req, reply);
    if (!actor) return reply;
    requireOperator(actor, 'invitation.manage');
    const created = req.query.created ? { invitePath: '' } : undefined;
    return send(req, reply, 'Invitations', await invitationsView(actor, req.query, undefined, undefined, created), { current: '/admin/invitations' });
  });
  app.post('/admin/invitations', async (req, reply) => {
    const actor = requireActor(req.actor);
    try {
      await invs.createInvitation(db, actor, req.body);
      return reply.redirect('/admin/invitations?created=1', 303);
    } catch (e) {
      if (!isValidation(e)) throw e;
      return send(req, reply, 'Invitations', await invitationsView(actor, req.body, e.fields, e.message), { status: e.status, current: '/admin/invitations' });
    }
  });
  app.post<{ Params: { id: string } }>('/admin/invitations/:id/revoke', async (req, reply) => {
    await invs.revokeInvitation(db, requireActor(req.actor), req.params.id, (req.body as any)?.reason);
    return reply.redirect('/admin/invitations?notice=inv_revoked', 303);
  });

  app.get('/admin/audit', async (req, reply) => {
    const actor = signedIn(req, reply);
    if (!actor) return reply;
    requireOperator(actor, 'audit.view');
    return send(req, reply, 'Audit history', v.adminAuditPage(await listAudit(db, 300)), { current: '/admin/audit' });
  });
}
