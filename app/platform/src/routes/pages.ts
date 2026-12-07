// Server-rendered pages. They work without JavaScript and call the same services (and permission checks) as the API.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from '../server.js';
import { attachmentHeader, isLocalRequest, SESSION_COOKIE } from '../server.js';
import { getCaseAccess, isOperator, requireActor, requireOperator, type Actor } from '../authz.js';
import { actorFromSession, createSession, recordSignIn, signIn, signOut } from '../services/auth.js';
import { audit } from '../services/audit.js';
import { dropAll, migrate } from '../db.js';
import { seed, SEED_ACCOUNTS } from '../seed.js';
import { PILOT_ACCOUNTS } from '../seedPilot.js';
import { SCENARIO_KEYS, VIEWS, type JarvisView, type WorkspaceCtx } from '../views/jarvisWorkspace.js';
import * as apps from '../services/applications.js';
import * as invs from '../services/invitations.js';
import * as orgs from '../services/organizations.js';
import * as cases from '../services/cases.js';
import * as rfq from '../services/rfq.js';
import * as stl from '../services/settlement.js';
import * as jv from '../services/jarvis.js';
import * as brk from '../services/brokerage.js';
import { brokeragePage } from '../views/brokerage.js';
import { jarvisPage } from '../views/jarvis.js';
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

/** After sign-in, only a path on this site: not //host, /\host (browsers read it as //host) or control characters. */
export function safeNext(next: unknown): string {
  if (typeof next !== 'string' || !next.startsWith('/') || next.length > 2000) return '/desk';
  if (/^\/[\\/]/.test(next) || /[\\\x00-\x1f\x7f]/.test(next)) return '/desk';
  return next;
}

const DEMO_LABELS: Record<string, string> = {
  usr_iris: 'Operator', usr_mara: 'Buyer', usr_leon: 'Supplier', usr_omar: 'Seller finance', usr_eva: 'Broker', usr_ines: 'Rival supplier',
  usr_who: 'Pilot buyer', usr_santos_sig: 'Pilot seller', usr_santos_fin: 'Pilot finance', usr_ronifica: 'Intermediary',
};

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
  jv_approved: 'Draft approved. One notification is queued for JARVIS to deliver (simulated email, local preview only).',
  jv_noted: 'Marked as read.',
  jv_superseded: 'No longer needed: the offer is no longer under review on that revision. Nothing was sent.',
  jv_rejected: 'Draft rejected. Nothing will be sent.',
  jv_linked: 'Email linked to the case. JARVIS will check its attachments.',
  jv_dismissed: 'Email dismissed.',
  jv_retry: 'Delivery queued again. JARVIS checks the provider receipts before it sends.',
  sim_as: 'Local demo: you now see the workspace as this person. In the pilot the role comes only from the signed-in account.',
  sim_reset: 'Local demo: every fictional record is back at the start.',
  fee_signed: 'Fee agreement signed for your company (simulated, not legally binding).',
  fee_paid: 'Fee payment recorded. No money moved through DGT.',
};

export async function pageRoutes(app: FastifyInstance, { db, config }: AppContext) {
  const send = (req: FastifyRequest, reply: FastifyReply, title: string, body: Raw, opts: { current?: string; hero?: Raw; status?: number; wide?: boolean } = {}) => {
    const n = (req.query as any)?.notice as string | undefined;
    const flash = n && NOTICES[n] ? { kind: 'ok' as const, text: NOTICES[n] } : null;
    return reply.code(opts.status ?? 200).type('text/html; charset=utf-8')
      .send(page(body, { title, actor: req.actor, current: opts.current, hero: opts.hero, flash, devPreview: config.devPreview, wide: opts.wide }));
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
      const next = safeNext(b.next);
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
    if (!config.devPreview || !isLocalRequest(req)) throw notFound();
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
    const jarvis = actor.memberships.some(isActiveMembership) ? await jv.deskCounts(db, actor) : undefined;
    return send(req, reply, 'Trade desk', v.deskPage(actor, myCases, operatorData, jarvis), { current: '/desk' });
  });

  const today = () => todayOf(config);
  const caseView = async (actor: Actor, caseId: string, extras: CaseExtras = {}) => {
    const view: any = await cases.getCase(db, actor, caseId, today());
    // Milestone 4: the JARVIS panel and the emailed attachments a supplier may use for its next revision.
    if (view.scope === 'case') {
      extras = { ...extras, jarvis: await jv.casePanel(db, actor, caseId) };
      const access = await getCaseAccess(db, actor, caseId);
      if (access?.permissions.includes('offer.submit')) extras.emailed = await jv.usableAttachments(db, access, caseId);
    }
    const directory = view.rfq && view.permissions?.includes('rfq.invite') && view.rfq.status === 'open'
      ? await rfq.supplierDirectory(db, actor, caseId) : null;
    // Milestone 5: the brokerage card (operator, payer's seller side and each payee only).
    const brokerage = await brk.brokerageFor(db, actor, caseId);
    return v.casePage(view, actor, { ...extras, directory, brokerage });
  };
  app.get<{ Params: { id: string }; Querystring: { use?: string } }>('/cases/:id', async (req, reply) => {
    const actor = signedIn(req, reply);
    if (!actor) return reply;
    return send(req, reply, `Case ${req.params.id}`, await caseView(actor, req.params.id, { use: typeof req.query.use === 'string' ? req.query.use : undefined }));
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
  /* Milestone 5 (pilot): the brokerage record. Same services and checks as the API. */
  const brokerageView = async (actor: Actor, caseId: string, x: any = {}) => {
    const b = await brk.getBrokerage(db, actor, caseId);
    return brokeragePage(actor, b, await brk.brokerageHistory(db, b), x);
  };
  app.get<CP>('/cases/:id/brokerage', async (req, reply) => {
    const actor = signedIn(req, reply);
    if (!actor) return reply;
    return send(req, reply, `Brokerage · ${req.params.id}`, await brokerageView(actor, req.params.id));
  });
  const brokerageAction = async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply, form: string,
    run: (actor: Actor, body: Record<string, unknown>) => Promise<unknown>, notice: string, anchor: string) => {
    const actor = requireActor(req.actor);
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      await run(actor, body);
      return reply.redirect(`/cases/${req.params.id}/brokerage?notice=${notice}${anchor}`, 303);
    } catch (e) {
      if (!isValidation(e)) throw e;
      const { _csrf, ...values } = body;
      return send(req, reply, `Brokerage · ${req.params.id}`, await brokerageView(actor, req.params.id, { errors: e.fields, values, message: e.message, form }), { status: e.status });
    }
  };
  app.post<CP>('/cases/:id/brokerage/signatures', async (req, reply) => brokerageAction(req, reply, 'fee-sign', (a, b) => brk.signFeeAgreement(db, a, req.params.id, b), 'fee_signed', '#agreement'));
  app.post<{ Params: { id: string; feeId: string } }>('/cases/:id/brokerage/fees/:feeId/payment', async (req, reply) =>
    brokerageAction(req, reply, `fee:${req.params.feeId}`, (a, b) => brk.confirmFeePayment(db, a, req.params.id, req.params.feeId, b), 'fee_paid', '#fees'));
  app.get<OP>('/cases/:id/offers/:offerId', async (req, reply) => {
    const actor = signedIn(req, reply);
    if (!actor) return reply;
    const r = await rfq.getOffer(db, actor, req.params.id, req.params.offerId, today());
    return send(req, reply, `${r.offer.company} offer`, offerPage(actor, r));
  });
  app.get<{ Params: { id: string } }>('/cases/:id/export.csv', async (req, reply) => {
    if (!signedIn(req, reply)) return reply;
    const body = await cases.exportCase(db, req.actor, req.params.id, todayOf(config));
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition', attachmentHeader(`${req.params.id}-summary.csv`)).send(body);
  });
  app.get<{ Params: { id: string; docId: string } }>('/cases/:id/documents/:docId', async (req, reply) => {
    if (!signedIn(req, reply)) return reply;
    const d = await cases.downloadDocument(db, req.actor, req.params.id, req.params.docId);
    return reply.type(d.mimeType).header('Content-Disposition', attachmentHeader(d.filename)).send(d.content);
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

  /* Milestone 4: JARVIS screen. Same services and checks as /api/jarvis. */
  const jarvisCases = async (actor: Actor) => {
    if (!isOperator(actor, 'case.view_all')) return [];
    const list = (await db.query<{ id: string }>('SELECT id FROM cases ORDER BY id')).rows;
    const out = [];
    for (const c of list) {
      const people = (await db.query<{ id: string; name: string; role: string }>(
        `SELECT u.id, u.full_name AS name, ca.case_role AS role FROM case_assignments ca JOIN users u ON u.id = ca.user_id
          WHERE ca.case_id = $1 AND ca.status = 'active' AND ca.case_role IN ('buyer', 'supplier', 'seller_finance') ORDER BY u.full_name`, [c.id])).rows;
      out.push({ id: c.id, people });
    }
    return out;
  };
  /* JARVIS workspace (owner request 2026-12-04): the local demo controls appear only with DEV_PREVIEW on this computer. */
  const demoOn = (req: FastifyRequest) => config.devPreview && isLocalRequest(req);
  const DEMO_IDS = [...SEED_ACCOUNTS.filter((a) => a.id !== 'usr_tom' && a.id !== 'usr_sofia'), ...PILOT_ACCOUNTS];
  const demoAccounts = () => DEMO_IDS.map((a) => ({ id: a.id, name: a.name, label: DEMO_LABELS[a.id] ?? a.title }));
  const jarvisView = async (req: FastifyRequest, actor: Actor, x = {}, view: JarvisView = 'today') => {
    const scenario = String((req.query as any)?.scenario ?? '');
    const ws: WorkspaceCtx = {
      today: todayOf(config),
      cases: await cases.listMyCases(db, actor),
      demo: demoOn(req) ? { accounts: demoAccounts(), scenario: SCENARIO_KEYS.includes(scenario) ? scenario : undefined, mailboxUrl: `http://localhost:${process.env.JARVIS_PAGE_PORT ?? 3100}` } : undefined,
    };
    const qv = await jv.queueFor(db, actor);
    if (VIEWS[view].operator && !qv.operator) throw notFound();
    return jarvisPage(actor, qv, await jarvisCases(actor), x, ws, view);
  };
  // Each JARVIS menu item is its own page (owner request 2026-12-04).
  for (const [view, v] of Object.entries(VIEWS) as [JarvisView, (typeof VIEWS)[JarvisView]][]) {
    app.get(v.path, async (req, reply) => {
      const actor = signedIn(req, reply);
      if (!actor) return reply;
      return send(req, reply, view === 'today' ? 'JARVIS' : `JARVIS · ${v.title}`, await jarvisView(req, actor, {}, view), { current: '/jarvis', wide: true });
    });
  }
  const FORM_VIEW: Record<string, JarvisView> = { draft: 'drafts', email: 'manual', retry: 'failures' };
  const jarvisAction = async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply, form: string,
    run: (actor: Actor, body: Record<string, unknown>) => Promise<any>, notice: (r: any) => string, target: JarvisView) => {
    const actor = requireActor(req.actor);
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const r = await run(actor, body);
      return reply.redirect(`${VIEWS[target].path}?notice=${notice(r)}`, 303);
    } catch (e) {
      if (!isValidation(e)) throw e;
      const { _csrf, ...values } = body;
      return send(req, reply, 'JARVIS', await jarvisView(req, actor, { errors: e.fields, values, message: e.message, form }, FORM_VIEW[form.split(':')[0]] ?? 'today'), { status: e.status, current: '/jarvis', wide: true });
    }
  };
  /** Local demo only: switch to another fictional demo account (no password), like the prototype's role switcher. */
  app.post('/dev/simulate-as', async (req, reply) => {
    if (!demoOn(req)) throw notFound();
    const actor = requireActor(req.actor);
    const b = (req.body ?? {}) as any;
    const target = DEMO_IDS.find((a) => a.id === b.user_id);
    if (!target) throw new HttpError(400, 'Choose one of the demo accounts.', 'validation');
    await signOut(db, req.sessionToken);
    const token = await createSession(db, target.id);
    const next = (await actorFromSession(db, token))!;
    await audit(db, { actor: next, entityType: 'user', entityId: next.userId, action: 'signed_in', reason: `Local demo: "Simulate as" from ${actor.fullName}` });
    setSessionCookie(reply, token, config.cookieSecure);
    const scenario = SCENARIO_KEYS.includes(String(b.scenario)) ? `&scenario=${b.scenario}` : '';
    const v = VIEWS[b.view as JarvisView];
    const path = v && (!v.operator || isOperator(next, 'case.view_all')) ? v.path : '/jarvis';
    return reply.redirect(`${path}?notice=sim_as${scenario}`, 303);
  });
  /** Local demo only: put every fictional record back to the start (same as npm run db:reset), keeping JARVIS connected. */
  app.post('/dev/reset', async (req, reply) => {
    if (!demoOn(req)) throw notFound();
    const actor = requireActor(req.actor);
    if ((req.body as any)?.confirm !== 'yes') throw new HttpError(400, 'Tick the box to confirm the reset.', 'validation');
    const tokens = (await db.query<{ token_hash: string; user_id: string; label: string }>('SELECT token_hash, user_id, label FROM service_tokens')).rows;
    await dropAll(db);
    await migrate(db);
    await seed(db, config.seedPassword);
    for (const t of tokens) {
      await db.query('INSERT INTO service_tokens (token_hash, user_id, label) VALUES ($1, $2, $3) ON CONFLICT (token_hash) DO NOTHING', [t.token_hash, t.user_id, t.label]);
    }
    const back = (await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [actor.email])).rows[0];
    if (!back) { reply.clearCookie(SESSION_COOKIE, { path: '/' }); return reply.redirect('/signin', 303); }
    setSessionCookie(reply, await createSession(db, back.id), config.cookieSecure);
    return reply.redirect('/jarvis?notice=sim_reset', 303);
  });
  type JP = { Params: { id: string } };
  app.post<JP>('/jarvis/drafts/:id/approve', async (req, reply) => jarvisAction(req, reply, `draft:${req.params.id}`, (a, b) => jv.approveDraft(db, a, req.params.id, b), (r) => `jv_${r.status}`, 'drafts'));
  app.post<JP>('/jarvis/drafts/:id/reject', async (req, reply) => jarvisAction(req, reply, `draft:${req.params.id}`, (a, b) => jv.rejectDraft(db, a, req.params.id, b), () => 'jv_rejected', 'drafts'));
  app.post<JP>('/jarvis/emails/:id/link', async (req, reply) => jarvisAction(req, reply, `email:${req.params.id}`, (a, b) => jv.linkInbound(db, a, req.params.id, b), () => 'jv_linked', 'sources'));
  app.post<JP>('/jarvis/emails/:id/dismiss', async (req, reply) => jarvisAction(req, reply, `email:${req.params.id}`, (a, b) => jv.dismissInbound(db, a, req.params.id, b), () => 'jv_dismissed', 'manual'));
  app.post<JP>('/jarvis/notifications/:id/retry', async (req, reply) => jarvisAction(req, reply, `retry:${req.params.id}`, (a, b) => jv.retryNotification(db, a, req.params.id, b), () => 'jv_retry', 'failures'));
  app.get<JP>('/jarvis/attachments/:id', async (req, reply) => {
    if (!signedIn(req, reply)) return reply;
    const f = await jv.downloadInboundAttachment(db, req.actor, req.params.id);
    return reply.type(f.mimeType).header('Content-Disposition', attachmentHeader(f.filename)).send(f.content);
  });
}
