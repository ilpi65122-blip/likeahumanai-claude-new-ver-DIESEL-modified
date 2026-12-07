// JARVIS's three agents and the delivery step. The orchestrator (worker.ts) routes each committed event here.
// - Inbox agent: hands emails (simulated folders, or the real Gmail mailbox) to the platform, which verifies the sender (unknown or ambiguous: manual review).
// - Document agent: checks attachments and revisions, writes findings and source-linked drafts for a human reviewer.
// - Operations agent: prepares a reminder for the next responsible person after each step.
// No agent approves, selects, signs or changes a status. Every write is idempotent on the platform side.
import type { CaseContext, JarvisEvent, PlatformApi, Revision } from './api.js';
import { PlatformError } from './api.js';
import { allMatch, checkSheet, compareRevisions, type Finding } from './checks.js';
import type { JarvisConfig } from './config.js';
import { readPdf } from './pdf.js';
import { InboxFormatError, ProviderError, type InboxEmail, type MailProvider } from './provider.js';

export interface Ctx {
  api: PlatformApi;
  mailbox: MailProvider;
  config: JarvisConfig;
  log: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
}

const POST_AWARD = new Set(['Offer selected', 'Buyer signature recorded', 'Contract signed', 'Delivery confirmed', 'Invoice issued', 'Payment confirmed']);
const firstName = (name: string | null | undefined) => (name ?? '').split(' ')[0] || 'there';

/** Saves a task (and its draft). A crash switch for the restart test stops the worker after the save, before the ack. */
async function saveTask(c: Ctx, body: Record<string, unknown>) {
  const r = await c.api.task(body);
  c.log(`${r.duplicate ? 'Task already saved (replay, nothing new)' : 'Task saved'}: ${body.kind} ${r.taskId}${r.drafts.length ? ` with ${r.drafts.length} draft(s)` : ''}`);
  if (!r.duplicate && c.config.crashAfter === 'task_saved') {
    c.log('JARVIS_CRASH_AFTER=task_saved: stopping now, before the event is acknowledged (restart test).');
    process.exit(3);
  }
  return r;
}

/* ---------------- inbox agent ---------------- */

export async function processInbox(c: Ctx): Promise<number> {
  let n = 0;
  for (const file of await c.mailbox.pending()) {
    let e: InboxEmail;
    try { e = await c.mailbox.read(file); } catch (err) {
      if (!(err instanceof InboxFormatError)) throw err;
      await c.mailbox.reject(file, err.message);
      c.log(`Inbox file ${file} is not a usable email (${err.message}). Moved to the rejected folder; other work goes on.`);
      n++;
      continue;
    }
    const attachments = e.attachments.map((a) => {
      const content = Buffer.from(a.contentBase64, 'base64');
      const pdf = readPdf(content);
      return { filename: a.filename, mimeType: a.mimeType, contentBase64: a.contentBase64,
        check: { isPdf: pdf.isPdf, readable: pdf.readable, problem: pdf.problem ?? null, textLength: pdf.text.length } };
    });
    let r;
    try {
      r = await c.api.inbound({ providerMessageId: e.messageId, from: e.from, to: e.to, subject: e.subject, body: e.body, receivedAt: e.receivedAt, attachments,
        simulated: c.mailbox.kind !== 'gmail' });
    } catch (err) {
      // The platform refused this email's format (4xx): set it aside. Offline or server errors: keep it and try again later.
      if (!(err instanceof PlatformError) || ![400, 413, 415, 422].includes(err.status)) throw err;
      await c.mailbox.reject(file, `The platform refused it: ${err.message}`);
      c.log(`Email ${e.messageId} refused by the platform (${err.message}). Moved to the rejected folder; other work goes on.`);
      n++;
      continue;
    }
    c.log(`Email ${e.messageId} from ${e.from}: ${r.duplicate ? 'already received (stored once)' : r.status === 'matched' ? `matched to ${r.caseId}` : `manual review (${r.reason})`}`);
    await c.mailbox.markProcessed(file);
    c.mailbox.noteHandled?.(e);
    n++;
  }
  return n;
}

/** inbound.matched: check each attachment and give the sender a task to use it in a revision (the sender decides). */
async function evidenceReceived(c: Ctx, ev: JarvisEvent) {
  const email = await c.api.email(ev.entityId);
  if (email.status !== 'matched' || !email.caseId) return 'email not matched';
  const ctx = await c.api.context(email.caseId);
  const offer = ctx.offers.find((o) => o.organizationId === email.senderOrganizationId) ?? null;
  const current = offer ? offer.revisions[offer.revisions.length - 1] : null;
  const sender = ctx.people.find((p) => p.userId === email.senderUserId);
  const findings: Finding[] = [];
  const sources = [{ type: 'email', id: email.id, label: `Email "${email.subject}" from ${email.from}` }];
  for (const a of email.attachments) {
    const r = checkSheet(Buffer.from(a.contentBase64, 'base64'), ctx, current);
    findings.push(...r.findings.map((f) => ({ ...f, check: `${a.filename} · ${f.check}` })));
    sources.push({ type: 'attachment', id: a.id, label: `${a.filename} (SHA-256 ${a.sha256.slice(0, 12)}…)` });
  }
  if (!email.attachments.length) findings.push({ check: 'Attachments', outcome: 'not_found', text: 'The email has no attachment.' });
  if (current) sources.push({ type: 'revision', id: current.id, label: `${offer!.organizationName} offer v${current.revision}` });
  const good = email.attachments.length > 0 && !findings.some((f) => f.outcome === 'problem' || f.outcome === 'differs');
  const correcting = offer?.status === 'correction_requested';
  const list = findings.map((f) => `- ${f.check}: ${f.text}`).join('\n');
  await saveTask(c, {
    kind: 'evidence_received', sourceEmailId: email.id, title: 'Evidence received by email',
    detail: `JARVIS matched the email "${email.subject}" from ${sender?.name ?? email.from} to ${ctx.case.id} and checked ${email.attachments.length} attachment(s). `
      + (correcting ? `${sender?.name ?? 'The supplier'} can submit the next revision with it; nothing on the offer changed.` : 'Nothing on the case changed.'),
    findings, sources,
    draft: {
      subject: `${ctx.case.id}: your emailed ${email.attachments.length === 1 ? 'attachment was' : 'attachments were'} received`,
      body: `Hello ${firstName(sender?.name)},\n\nJARVIS received your email "${email.subject}" and checked the attachment against ${current ? `your v${current.revision}` : 'the case'}:\n${list}\n\n`
        + (correcting && good ? `To use it, choose "Submit v${(offer?.currentRevision ?? 0) + 1} with this attachment" on the case page. You submit the revision yourself; JARVIS changes nothing.`
          : 'Nothing was changed on your offer. Open the case page to decide what to do with it.'),
    },
  });
  return 'evidence task';
}

/* ---------------- document agent ---------------- */

/** A revision under review without a specification sheet: flag it and draft the correction message for the buyer to review. */
async function attachmentChecks(c: Ctx, ev: JarvisEvent, ctx: CaseContext, offerId?: string) {
  const buyer = ctx.people.find((p) => p.userId === ctx.rfq?.buyerUserId);
  let n = 0;
  for (const o of ctx.offers.filter((x) => !offerId || x.id === offerId)) {
    const cur = o.revisions[o.revisions.length - 1];
    if (o.status !== 'under_review' || !cur || cur.specDocumentId || ctx.rfq?.status !== 'open') continue;
    const supplier = ctx.people.find((p) => p.userId === cur.submittedBy);
    await saveTask(c, {
      kind: 'attachment_check', sourceEventId: ev.id, revisionId: cur.id, title: 'Attachment check',
      detail: `JARVIS flagged the absent specification sheet on v${cur.revision}. ${firstName(buyer?.name)} owns the decision to return or select the offer.`,
      findings: [
        { check: 'Specification sheet', outcome: 'not_found', text: `${o.organizationName} v${cur.revision} has no specification sheet attached.` },
        { check: 'Price', outcome: 'ok', text: `${cur.currency} ${Number(cur.price)}/t, ${cur.deliveryBasis}, freight ${cur.freight}.` },
      ],
      sources: [{ type: 'event', id: ev.id, label: `Event ${ev.type} (case version ${ev.caseVersion ?? '?'})` }, { type: 'revision', id: cur.id, label: `${o.organizationName} offer v${cur.revision}` }],
      draft: {
        subject: `${ctx.case.id}: please attach the missing specification sheet`,
        body: `Dear ${supplier?.name ?? 'supplier'},\n\nPlease attach the missing diesel specification sheet to ${ctx.case.id} and submit a new offer revision. Your v${cur.revision} stays unchanged.\n\nDGT operations`,
      },
    });
    n++;
  }
  return n;
}

/** A revised offer with a sheet: compare it with the earlier revision and the case, for the buyer. */
async function revisionComparison(c: Ctx, ev: JarvisEvent, ctx: CaseContext, offerId: string) {
  const o = ctx.offers.find((x) => x.id === offerId);
  if (!o || o.revisions.length < 2) return 0;
  const cur = o.revisions[o.revisions.length - 1];
  const prev = o.revisions[o.revisions.length - 2];
  if (!cur.specDocumentId) return 0;
  const findings: Finding[] = compareRevisions(prev, cur);
  const doc = await c.api.document(cur.specDocumentId);
  const sheet = checkSheet(Buffer.from(doc.contentBase64, 'base64'), ctx, cur);
  findings.push(...sheet.findings.map((f) => ({ ...f, check: `Sheet · ${f.check}` })));
  const priceWindow = allMatch(findings, ['Price', 'Sheet · Delivery window']);
  const buyer = ctx.people.find((p) => p.userId === ctx.rfq?.buyerUserId);
  const detail = `The document agent matched the ${sheet.readable ? 'sample PDF' : 'attachment'} to v${cur.revision}. `
    + (priceWindow ? `Price and window match v${prev.revision}.` : 'Check the differences listed below.') + ` ${firstName(buyer?.name)} owns the specification review.`;
  await saveTask(c, {
    kind: 'revision_comparison', sourceEventId: ev.id, revisionId: cur.id, title: 'Revision comparison ready', detail, findings,
    sources: [{ type: 'event', id: ev.id, label: `Event ${ev.type}` }, { type: 'revision', id: prev.id, label: `${o.organizationName} v${prev.revision}` },
      { type: 'revision', id: cur.id, label: `${o.organizationName} v${cur.revision}` }, { type: 'document', id: doc.id, label: `${doc.filename} (SHA-256 ${doc.sha256.slice(0, 12)}…)` }],
    draft: { subject: `${ctx.case.id}: revision comparison ready (v${prev.revision} → v${cur.revision})`, body: `${detail}\n\n${findings.map((f) => `- ${f.check}: ${f.text}`).join('\n')}` },
  });
  return 1;
}

/* ---------------- operations agent ---------------- */

async function operations(c: Ctx, ev: JarvisEvent, ctx: CaseContext) {
  // Only for the event that made the current case version, so a replay of an old event prepares nothing new.
  if (ev.caseVersion !== null && ev.caseVersion !== ctx.case.version) return 'older case version';
  if (ctx.case.status === 'Closed') {
    await saveTask(c, { kind: 'queue_clear', sourceEventId: ev.id, title: 'Queue clear',
      detail: 'The closing summary links the selected revision, both signatures, delivery record and matched cargo receipt.',
      sources: [{ type: 'event', id: ev.id, label: `Event ${ev.type}` }, ...(ctx.awardRevisionId ? [{ type: 'revision', id: ctx.awardRevisionId, label: 'Selected revision' }] : [])] });
    return 'queue clear';
  }
  if (!POST_AWARD.has(ctx.case.status) || !ctx.case.responsibleUserId) return 'no handoff';
  await saveTask(c, {
    kind: 'case_handoff', sourceEventId: ev.id, title: 'Case handoff ready',
    detail: `Next owner: ${ctx.case.responsibleName ?? ctx.case.responsibleLabel}. The operations agent has prepared an internal reminder for the current step.`,
    sources: [{ type: 'event', id: ev.id, label: `Event ${ev.type} (case version ${ev.caseVersion})` }],
    draft: { subject: `${ctx.case.id}: ${ctx.case.nextAction}`,
      body: `Hello ${firstName(ctx.case.responsibleName)},\n\n${ctx.case.id} is now "${ctx.case.status}". You are responsible for the next step: ${ctx.case.nextAction}.\n\nDGT operations` },
  });
  return 'handoff';
}

/* ---------------- delivery with receipt checks ---------------- */

/** Delivers one approved notification. Before every send it asks the provider whether the message was already accepted. */
export async function deliver(c: Ctx, ev: JarvisEvent) {
  const n = await c.api.notification(ev.entityId);
  if (n.status !== 'queued') return `notification ${n.status}`;
  const simulated = c.mailbox.mode() === 'simulated' || c.mailbox.mode() === 'gmail-receive';
  for (let attempt = 1; attempt <= c.config.maxTries; attempt++) {
    const key = `${ev.id}:${attempt}`;
    const receipt = await c.mailbox.lookup(n.idempotencyKey);
    if (receipt) {
      await c.api.attempt(n.id, { attemptKey: `${key}:receipt`, result: 'receipt_found', providerMessageId: receipt.providerMessageId, simulated, detail: 'Provider receipt found; not sent again.' });
      c.log(`Notification ${n.id}: provider already accepted it (${receipt.providerMessageId}); not sent again.`);
      return 'delivered (receipt found)';
    }
    if (attempt > 1) await c.api.attempt(n.id, { attemptKey: `${key}:receipt`, result: 'receipt_missing', detail: 'No provider receipt; sending again.' });
    try {
      const providerMessageId = await c.mailbox.send({ idempotencyKey: n.idempotencyKey, to: n.to, subject: n.subject, body: n.body });
      await c.api.attempt(n.id, { attemptKey: `${key}:send`, result: 'delivered', providerMessageId, simulated, detail: `Accepted by ${c.mailbox.acceptedBy()}.` });
      c.log(`Notification ${n.id} delivered to ${c.mailbox.acceptedBy()} for ${n.to}.`);
      return 'delivered';
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      await c.api.attempt(n.id, { attemptKey: `${key}:send`, result: e.kind === 'timeout' ? 'timeout' : 'refused', detail: e.message });
      c.log(`Notification ${n.id}: attempt ${attempt} ${e.kind}.`);
      if (e.kind === 'blocked') {
        // A safety rule, not a provider problem: trying again would give the same answer. The operator sees it under failures.
        await c.api.attempt(n.id, { attemptKey: `${ev.id}:gave_up`, result: 'gave_up', detail: `Not sent: ${e.message}` });
        c.log(`Notification ${n.id} not sent: ${e.message}`);
        return 'blocked';
      }
      if (attempt < c.config.maxTries) await c.sleep(c.config.retryBaseMs * 2 ** (attempt - 1));
    }
  }
  // Last look before giving up: a timeout may still have been accepted.
  const late = await c.mailbox.lookup(n.idempotencyKey);
  if (late) {
    await c.api.attempt(n.id, { attemptKey: `${ev.id}:final:receipt`, result: 'receipt_found', providerMessageId: late.providerMessageId, simulated, detail: 'Provider receipt found.' });
    return 'delivered (receipt found)';
  }
  await c.api.attempt(n.id, { attemptKey: `${ev.id}:gave_up`, result: 'gave_up', detail: `Not delivered after ${c.config.maxTries} attempts. The operator can retry it.` });
  c.log(`Notification ${n.id} failed after ${c.config.maxTries} attempts.`);
  return 'failed';
}

/* ---------------- orchestrator routing ---------------- */

export async function handleEvent(c: Ctx, ev: JarvisEvent): Promise<string> {
  if (ev.type === 'jarvis.notification' || ev.type === 'jarvis.notification_retry') return deliver(c, ev);
  if (ev.type === 'inbound.matched') return evidenceReceived(c, ev);
  if (!ev.caseId) return 'ignored (no case)';
  let ctx: CaseContext;
  try {
    ctx = await c.api.context(ev.caseId);
  } catch (e) {
    if (e instanceof PlatformError && e.status === 404) return 'ignored (case not found)';
    throw e;
  }
  if (ev.type === 'case.seeded') return `${await attachmentChecks(c, ev, ctx)} attachment check(s)`;
  if (ev.type === 'offer.submitted' || ev.type === 'offer.revised') {
    const a = await attachmentChecks(c, ev, ctx, ev.entityId);
    const r = ev.type === 'offer.revised' ? await revisionComparison(c, ev, ctx, ev.entityId) : 0;
    return `${a} attachment check(s), ${r} comparison(s)`;
  }
  if (ev.type.startsWith('offer.') || ev.type.startsWith('rfq.') || ev.type === 'invitation.email') return 'ignored';
  return operations(c, ev, ctx);
}
