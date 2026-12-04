> **Finished job.** Milestone 4 was built and checked on 4 December 2026 (two fresh-copy checks, 716 tests on PGlite and PostgreSQL). The owner told Claude on 4 December 2026 to continue without asking for approvals, so it was merged without the run on the owner's Windows PC. This file is history: do not change it.

# Instruction: Milestone 4, JARVIS email intake, drafts, human review and safe retries

Read this file first. You are a new Claude session. You have not seen the chat
that wrote this file. Follow CLAUDE.md for who does what, and
`Diesel-Global-Trading-2027/CLAUDE.md` for the business rules.

## Task
Add **JARVIS**, the assistant service of Diesel Global Trading 2027 (DGT), next to the platform built in milestones 1
to 3, so that on my Windows PC:
1. JARVIS runs as its **own program** (VPS 2 in the sources), started separately from the platform (VPS 1). It has
   **no database access**: it reads committed case events and permitted files through a **scoped API** with a service
   token, and sends tasks and drafts back through the same API. The platform keeps working when JARVIS is stopped.
2. **Email intake (simulated).** JARVIS reads incoming emails from a **simulated mailbox** (nothing real is received or
   sent). The inbox agent stores each email once (provider message ID), matches a **verified sender** to one case, and
   hands the email and its original attachments to the platform. An **unknown sender, an ambiguous case or an
   ambiguous attachment** goes to **manual review** for the operator (Iris Chen, DGT), never straight to a case.
3. **Attachment checks.** The document agent checks each attachment (is it a readable PDF, does it name the case, does it
   contain the agreed product specification, do price, quantity and delivery window match the current offer revision)
   and writes its findings as a task on the case. It never changes an offer, a revision or a status.
4. **Source-linked drafts.** For case events, JARVIS prepares drafts, each linked to the event, email, revision or
   document it came from, with its intended audience. Example on `DGT-2027-027`: v1 arrives without the specification
   sheet → JARVIS flags it ("Attachment check") and drafts the correction message to Leon Hart for the buyer
   (Mara Vale) to review; later Leon **emails** the specification PDF → JARVIS matches it to the case, checks it, and
   gives Leon a task to submit v2 with that attachment; then a "Revision comparison ready" note for Mara.
5. **Human review.** Every draft waits in a **review queue** on the platform's new **JARVIS** screen. Only the assigned,
   authorized reviewer can approve, edit and approve, or reject (with a reason). Humans make every decision; JARVIS
   never approves, selects, signs, confirms delivery or payment, or changes bank details.
6. **Safe retries.** An approved draft becomes **one notification**, delivered through the simulated email provider.
   A worker restart, a replayed event, a double click or two approvals at the same moment still give exactly **one task,
   one draft and one notification**. A provider timeout after sending triggers a **receipt check** with the provider
   before any retry. Failed deliveries show in a **delivery failures** list with a retry button.
7. **Backup and restore.** A command saves the database and evidence files; another restores them **in isolation**
   (a separate folder and port, never over the working data), checks that every evidence file is intact, and reopens
   `DGT-2027-027` from its selected revision.
This is item 3 of "Then complete the pilot in order" in `Diesel-Global-Trading-2027/CLAUDE-PROJECT-INSTRUCTIONS.txt`
and step 4 of "MVP build order" in `Diesel-Global-Trading-2027/CLAUDE.md`. Other channels (internal chat, WhatsApp,
Telegram), market data and the other screens not yet built (Marketplace lots, Market reference, platform fees) are not
part of this job.
Work on your own without stopping to ask.
Anything not decided here: you decide, and note it in your final message.

## Sources
All in `Diesel-Global-Trading-2027/` (paths below start there), plus the earlier milestone records:
- `CLAUDE-PROJECT-INSTRUCTIONS.txt`: scope ("JARVIS email intake, attachment checks, source-linked drafts, human review
  and safe retries"), what to deliver. Source for scope.
- `CLAUDE.md`: "Two-server design" (scoped API and event queue, no direct database access, humans decide, unknown senders
  and ambiguous attachments to manual review, email first, recheck recipient access at send time, one transaction for
  status + audit + outbound event, event ID / case ID / version / type, deduplicated retries, provider receipt check,
  CRM usable while JARVIS is offline), "Relational model" (agent tasks, messages and approvals linked to the source
  event; unique event handling), "MVP build order" step 4. Source for rules and tests.
- `Diesel-Business-Blueprint.html`: the prototype. Source for the JARVIS tab wording, the system diagram and the
  integration table. Skip the embedded image data.
- `PDF/DGT-Blueprint.pdf`: partner brief, pages on the two servers, "Email first" and "4 Assist and recover".
- `../app/docs/api-contract.md`: routes, accounts and rules of milestones 1 to 3. Extend it; do not break it.
- `../app/jarvis/README.md`: what milestone 1 prepared for JARVIS (outbox table, audit log). Replace it with the real README.
- `../milestones/m1-admission/`, `../milestones/m2-rfq/`, `../milestones/m3-settlement/` (`instruction.md`, "What was
  decided") and `../decision-log.md`: choices to keep.
- Ignore: `Archive/`, `PDF/DGT-Claude-Instructions.pdf`, `START-HERE.html`, `Images/Twilight-Industrial-Tanker-Terminal.png`.

## Rules decided for this milestone (the sources do not say)
- **Two programs.** The platform stays in `app/platform/`. JARVIS goes in `app/jarvis/` as a separate Node.js program
  (`npm run jarvis`), on its own port (3100), sharing no code that touches the database. It talks to the platform only
  over HTTP with a **service token** (`JARVIS_SERVICE_TOKEN`; `.env.example` holds a placeholder; for the local demo the
  platform may generate one on first start and print where it is saved, never committed). The token gives the JARVIS
  service account only the JARVIS routes below; it cannot sign in, open partner pages or call partner routes (403).
- **Event queue.** Every committed case event (the existing `outbox_events` rows, written in the same transaction as the
  status change and audit entry since milestone 1) is readable by JARVIS in order through
  `GET /jarvis/v1/events?after=CURSOR`. Each event carries event ID, case ID, case version and type. JARVIS
  acknowledges an event after it has handled it. JARVIS keeps no database; its cursor lives on the platform (or in a
  small file in `app/jarvis/state/`, ignored by Git), and a lost cursor only causes replays, which are harmless.
- **What JARVIS may read.** Event metadata, the case's status, responsible person and next action, the current offer
  revisions' terms, and the documents it must check (offer sheets and emailed attachments). Not: passwords, sessions,
  invoices, receipts or bank details. Each read is logged in the audit history as "JARVIS · service account".
- **Exactly once, enforced by the database.** A task is unique per (source event or email, task kind); a draft per
  (task, audience); a notification per approved draft; an inbound email per provider message ID. A replay or retry hits
  the unique key and returns the existing record (200 with the same ID), never a second one. Concurrent requests are
  tested on both PGlite and PostgreSQL.
- **Simulated email.** The simulated mail provider is part of the JARVIS program: a local folder mailbox
  (`app/jarvis/mailbox/`, ignored by Git) plus a small page at http://localhost:3100 labelled **"Simulated mailbox —
  nothing is sent or received"**, where I (or the demo script) can drop one of the fictional sample emails or write one.
  Sample emails, all fictional, in `app/samples/emails/`: (a) Leon from his registered address with subject
  "DGT-2027-027 specification sheet" and the sample specification PDF; (b) an unknown sender with an attachment;
  (c) Leon with no case ID and two open cases (ambiguous); (d) a known sender with a file that is not a readable PDF.
  Outgoing notifications are written to the provider's "sent" folder and to the platform's `/dev/outbox` preview, never
  to a real mailbox. A switch (`SIMULATE_SEND_FAILURE=timeout_after_send | refuse`) makes the provider fail, for the
  retry tests and the demo.
- **Verified sender.** The sender's address must belong to an active user with an active membership and an assignment
  on the case named in the subject or body (exactly one `DGT-YYYY-NNN` ID that exists). Anything else (unknown address,
  revoked member, no case ID, two case IDs, a case the sender is not assigned to, a file that is not a readable PDF,
  an attachment over 10 MB) becomes a **manual review** item for Iris, with the reason. Iris can link it to a case and a
  sender (then it continues like a verified email) or dismiss it with a reason. A sender is never told whether a case exists.
- **Attachment checks** (document agent, rule-based, no outside AI service in this milestone): file type and size,
  readable PDF text, case ID present, specification sheet present (the text names the product and "sulfur" with a
  limit), and comparison with the case's current revision: price, quantity, delivery window. Each finding says
  "matches v1", "differs from v1: …" or "not found", and links to the document and revision it compared.
- **Drafts and who reviews them.** Draft kinds in this milestone: correction request (audience the supplier, reviewer the
  buyer); evidence received (audience the supplier, reviewer the supplier: "Submit v2 with this attachment", which opens
  the existing revision form with the emailed PDF already attached, so the supplier still submits v2 himself); revision
  comparison ready (audience and reviewer the buyer); case handoff reminder for the next responsible person
  (reviewer the operator). Each draft shows its sources as links. Rival privacy holds: a draft about one supplier's
  offer is never shown to, or addressed to, another supplier; Eva (broker), Tom (revoked) and Sofia (unrelated) see no
  JARVIS items.
- **Review and sending.** Approve, edit and approve, or reject with a reason, with `expected_version` (409 on a stale
  page). At approval the platform **rechecks** that the recipient still has active membership and case access; if not,
  the approval is refused and the draft is marked "Recipient no longer has access". The approval, the audit entry and
  the outbound notification event are saved in one transaction. JARVIS then delivers it through the simulated provider
  with the notification ID as the idempotency key.
- **Retries.** Delivery attempts are recorded (time, result, provider message ID). After a timeout JARVIS first asks the
  provider "did you receive notification X?": if yes, it records that receipt and does not send again; if no, it retries
  with a growing wait (up to 5 tries), then marks it **failed** in the delivery failures list, where the operator can
  retry it by hand. A worker crash after the platform has saved a task but before the event was acknowledged replays
  the event on restart and creates nothing new.
- **JARVIS offline.** The platform shows JARVIS's last heartbeat; after 60 seconds without one, the JARVIS screen says
  "JARVIS is offline. Cases continue; new emails and drafts wait." Every milestone 1–3 action keeps working.
- **Backup and restore.** `npm run backup` writes a dated folder with every table and every stored document, plus a
  manifest of SHA-256 checksums. `npm run restore -- FOLDER` loads it into a **new, separate** database (a new PGlite
  folder, or the `RESTORE_DATABASE_URL` database) and starts that copy on port 3200, never touching the working
  database. It refuses if any checksum differs. The restore test reopens `DGT-2027-027` in the copy and checks its
  selected revision, contract, documents and history match the original.
- **Case wording.** The case page's JARVIS panel (prototype: "JARVIS · DGT-2027-027") shows the current JARVIS task and
  draft and "Demo queue · external delivery disabled" in the prototype's words, now backed by the database.

- **Details** (from the test reader's questions):
  - The `outbox_events.delivery` check and the `/dev/outbox` contract (`preview_only`) stay as they are. Notifications
    and their delivery attempts get their own table; each approved notification also writes its `preview_only` outbox
    row, so it shows at `/dev/outbox` as before.
  - Migration 004 adds an ordered sequence number and the case version to `outbox_events`. The JARVIS API exposes only
    event ID, sequence, type, case ID, case version and entity, never recipients or message bodies. JARVIS
    deduplicates by event ID.
  - Seed and reset write one `case.seeded` event for `DGT-2027-027` (status "Offer under review", v1 without sheet), so
    JARVIS produces the first "Attachment check" on a fresh demo. On an existing milestone 3 database, 004 starts the
    JARVIS cursor at the newest event.
  - The correction draft is a message only. JARVIS drafts it while the case is "Offer under review"; it offers Mara a
    suggested reason, and Mara still clicks "Request missing specification" herself. Approving a draft never changes a
    case status. If Mara has already requested the correction, the draft is closed as "No longer needed" instead of
    sending a second message to Leon.
  - "Submit v2 with this attachment": the revision API gets an optional `specification_document_id` naming a stored
    emailed attachment, which must belong to the submitting company and case. The form offers it as a choice, no
    JavaScript.
  - Emailed attachments live in their own table (not `documents`, which requires a case and uploader). Before a revision
    uses one, only the sender's company and the operator can open it. When v2 uses it, it becomes the revision's
    document with the usual offer access.
  - Sample email (c) is a verified sender (Leon) with no case ID. No second case is seeded; the seed the earlier tests
    use stays as it is.
  - The JARVIS service account is a `users` row with no password, no membership and no sign-in. It logs one audit entry
    per handled event (not per poll). Partners do not see its reads in their case history. "No gaps or duplicates" is
    checked on the task, draft, approval and notification entries.
  - Backup works while the platform runs: `npm run backup` calls a local-only platform route (from 127.0.0.1, with the
    service token), so PGlite's one-program limit is respected. Each document's bytes are written as a separate file in
    the backup with its SHA-256.
  - Restore test on PostgreSQL uses `RESTORE_TEST_DATABASE_URL` when set; otherwise it restores into a separate schema of
    the test database. Say which in `TEST-RESULTS.md`.
  - On PGlite (one connection) "at the same moment" runs one after the other; PostgreSQL is the real concurrency proof.
    Say so in `TEST-RESULTS.md`. The worker tests start the platform on a real port and JARVIS as a second process.
  - The sample specification PDF in sample email (a) gets a price line (USD 710/t), so price, quantity and window are
    all compared. The existing sample PDF stays unchanged.
  - Check the 538 count by running the suite before you start; use the number you find.

## Can Claude open them?
Yes: all files are in this repo. The PDF and the big HTML go to the source readers ("Agents"): the PDF at most
20 pages per read, the HTML without its base64 image data.
If `Diesel-Global-Trading-2027/CLAUDE.md` or `CLAUDE-PROJECT-INSTRUCTIONS.txt` is missing or unreadable, stop and tell
me which one. Any other missing file: go on and say so in your final message.
On my PC: Node.js 24 and npm 11. No PostgreSQL, no Docker. The app runs on PGlite by default; keep it that way, and keep
the tests running on both PGlite and PostgreSQL (`TEST_DATABASE_URL`). PGlite allows one program at a time on a folder,
which is one more reason JARVIS must use the API only.
Milestones 1 to 3 ran on my PC at http://localhost:3000 from `app/SETUP-WINDOWS.md`.

## Start from
- The app in `app/` on GitHub `main` (commit 1352d0a, milestone 3). Same stack and conventions: Node.js + TypeScript
  (tsx), Fastify, server-rendered pages without JavaScript, plain SQL migrations (`app/platform/migrations/`), Vitest.
- Keep milestones 1 to 3 working: all 538 tests in `app/tests/acceptance/` must still pass. Change an earlier test only
  where this milestone changes the expected behavior on purpose, and list each changed test in `TEST-RESULTS.md`.
- Add new tables with a new migration (`004_...sql`); never edit `001`, `002` or `003`.
- Seeded case `DGT-2027-027` keeps its people, companies, values and starting point (**Offer under review**). An existing
  milestone 3 database on my PC gets the new tables on its next start without losing data; earlier events are not
  replayed to JARVIS as new work unless I reset the demo.
- The design restyle (branch `design-restyle`, PR #4) may reach `main` while you build. If it does, merge `main` into your
  branch and use its look for the new screens. If not, use the look on `main`.
- Do not use `Archive/`.

## Working means
- Two separate programs: the platform runs and passes its tests with JARVIS stopped; JARVIS reaches the platform only
  through the JARVIS API with its token, and the token is refused on every other route.
- Restart a worker after a committed update: stop JARVIS after the platform saved a task but before it acknowledged the
  event, start it again, replay the same event (and deliver it a second time on purpose): exactly one task, one draft and
  one notification, and the audit history has no gaps or duplicates.
- A provider timeout after sending is followed by a receipt check, not a blind second send: one message in the sent
  folder. A refusing provider leads to retries, then a visible failure the operator can retry.
- Unknown senders, ambiguous cases and ambiguous attachments land in manual review, never on a case; nothing from an
  email changes an offer, revision, status, signature, delivery, invoice or payment.
- Only the authorized reviewer can approve, edit or reject a draft; the recipient's access is rechecked at approval;
  two approvals at the same moment give one notification.
- Restore the database and evidence files in isolation and reopen the case: the copy runs on its own port and folder,
  every checksum matches, `DGT-2027-027` opens on its selected revision, and the working data is untouched.
- Tested with distinct accounts: Mara, Leon, Omar, Ines, Eva, Iris, Tom, Sofia and the JARVIS service account; each
  allowed action works and each forbidden read or write is refused (pages, API, documents).
- Everything I can click is either backed by the database or labelled "Simulated".

## Design
- Like the prototype and milestones 1 to 3 (or the restyle, if merged): deep teal, navy, ivory, restrained copper.
- New **JARVIS** item in the private menu with four parts, in the prototype's words where it has them: **Incoming tasks**,
  **Source documents**, **Drafts / approval queue**, **Delivery failures and retries**, plus **Manual review** for the
  operator. Each item shows case ID, status, who reviews it, its sources as links, and one clear button.
- On the case page: the JARVIS panel (current task, current draft, "Demo queue · external delivery disabled"),
  status, responsible person and next action still on top.
- Trade desk: a count of drafts waiting for the signed-in person and, for the operator, manual review items and
  delivery failures.
- A JARVIS status badge (online, offline with last heartbeat) on the JARVIS screen.
- The simulated mailbox page on port 3100 is plain and clearly labelled as a simulation.
- Check at 1440 × 900 and 390 × 844 (phone); no sideways scrolling of the whole page.

## Light or dark
As on `main` when you build: light, like the prototype, unless the design restyle has been merged; then its theme.

## Not allowed yet
Off until I authorize them in the chat: live messaging (real email, WhatsApp, Telegram), any real mailbox or mail
server, outside AI services, payments, deployment, real market data. Emails in and out are simulated in local folders
and shown at `/dev/outbox` and the simulated mailbox page. All people, companies, emails and files are fictional.

## Where to work
As CLAUDE.md, "6 Repo", says. If this session starts in the main folder instead of a worktree, make a branch
(`m4-jarvis`) for it first; never work on main itself.
This file is the open job; follow it where CLAUDE.md's general notes are older than this job (for example
"open now: milestone 1" and "PostgreSQL" on my PC). Updating CLAUDE.md is not part of this job.

## Output
- The app in `app/`: JARVIS in `app/jarvis/` (worker, simulated mail provider, mailbox page, README), platform changes
  in `app/platform/` (migration `004_...sql`, JARVIS API, review screens), backup and restore commands, fictional sample
  emails and PDFs, `.env.example` without secrets, tests, and `app/docs/api-contract.md` extended with the JARVIS API.
- `app/SETUP-WINDOWS.md` updated: how to get the new version, start the platform and JARVIS in two windows, a walk-through
  of the JARVIS demo (the four sample emails, a review, a failed delivery and its retry, stopping and restarting JARVIS,
  backup and restore) and the accounts to use for each.
- When you show me the work: push the branch `m4-jarvis` with a draft pull request (nothing reaches main before my yes),
  give me the short PowerShell commands to get that branch and start it on my PC, then drive it in the built-in browser
  pane on my PC, post screenshots in the chat, and list the test accounts. If my PC cannot be reached, show me
  screenshots from your own browser run and say so.
- The milestone record in a new folder `milestones/m4-jarvis/`: `TEST-RESULTS.md` (each test, passed / failed / not run,
  which database, what is simulated).
Claude adds a short README.md in that folder that points back to this prompt file at its final place,
`milestones/m4-jarvis/instruction.md` (see "After my yes").

## After my yes
In one commit:
- Fill in "Result" and "What was decided" below, add a "Finished job" line at the top, and move this file into
  `milestones/m4-jarvis/` (CLAUDE.md, "5 Responsibility", "Living documents").
- Add this milestone's decisions and open questions to `decision-log.md`, including: which real mailbox and provider
  for the pilot (open question 5), and whether JARVIS may later use an outside AI service to read documents.
- `app/`, `milestones/m4-jarvis/` and `decision-log.md` go to GitHub.
- Committed and pushed to main as CLAUDE.md, "6 Repo", says. If the push fails because main moved, `git fetch origin`,
  merge `origin/main` into the branch and push once more. On a merge conflict or a second failure, stop and tell me.

## Done when
- Every acceptance check of this milestone is written as a test and passes: the seven items in "Task", each item in
  "Working means", and step 4 of "MVP build order and acceptance checks" in `Diesel-Global-Trading-2027/CLAUDE.md`
  (restart a worker after a committed update, replay the event, one task and one notification; restore in isolation and
  reopen the case). The 538 tests of milestones 1 to 3 still pass. Count the tests, passed and failed, on PGlite and on
  PostgreSQL, and report the worker tests (two real processes) separately from API and database tests.
- You tested the finished work yourself before showing it to me: tests pass, the setup update works from a fresh clone,
  and in a browser the JARVIS demo works at 1440 × 900 and 390 × 844, signed in as each account, with nothing breaking.
  You say what is backed by the database, what is simulated and what is untested, with browser checks separate from
  API, storage and worker tests.
- I gave my yes.

## Agents
Same three helpers as milestone 3 (`milestones/m3-settlement/instruction.md`, "Agents"), with these changes. Only you
(the main session) edit the shared parts: the schema and migrations, the permission rules, the API code, the JARVIS
program, the screens and the shared layout.
Order: you build and extend `app/docs/api-contract.md` → test writer (alongside your work on the screens) → you run
everything → checker → you fix → checker once more → show me.
1. **Source reader**: not needed again; the reading done while writing this file is in "Notes from the sources" below.
   Start one (prompt `.claude/skills/write-prompt-file/prompts/source-reader-prompt.md`, read only) only if something is unclear.
2. **Test writer** (1 helper, general-purpose): prompt from `.claude/skills/write-prompt-file/prompts/test-writer-prompt.md`.
   Writes the new acceptance tests in `app/tests/acceptance/` from the business rules and the contract, not the code,
   including the two-process restart test, the replay and concurrency tests, the receipt-check test and the isolated
   restore test. Changes nothing else; does not commit. Starts after the JARVIS API contract and the seed accounts exist.
3. **Checker** (1 helper, general-purpose): prompt from `.claude/skills/write-prompt-file/prompts/checker-prompt.md`.
   Does the "Done when" check except my yes: fresh clone of the pushed `m4-jarvis` branch in a temporary folder, setup,
   both test runs, the browser demo at both sizes as each account. Fixes nothing, commits nothing, cleans up after itself.
   Its counts are the counts in your final message and under "Result". If the second check still finds problems, show
   me the work anyway and list them.

## Notes from the sources
Read while this file was written (prototype HTML without image data, and the PDF):
- **Prototype JARVIS tab** ("JARVIS · DGT-2027-027", tabs "Cargo dossier", "JARVIS queue", "Case history"). Per stage:
  Offer under review → "Attachment check": "JARVIS flagged the absent specification sheet on v1. Mara owns the decision
  to return or select the offer." Correction requested → "Correction request drafted": "Draft to Leon: Please attach the
  missing diesel specification sheet to DGT-2027-027 and submit a new offer revision." Revised offer under review →
  "Revision comparison ready": "The document agent matched the sample PDF to v2. Price and window match v1. Mara owns the
  specification review." Later stages → "Case handoff ready": "Next owner: NAME. The operations agent has prepared an
  internal reminder for the current step." Closed → "Queue clear": "The closing summary links the selected revision,
  both signatures, delivery record and matched cargo receipt." Footer: "Demo queue · external delivery disabled."
- **System design** (HTML "Two servers, one trade record", PDF p.4): "JARVIS reads scoped events, prepares work and sends
  approved notifications. Users can continue working in the CRM while the agent server is offline." "Orchestrator
  routes each event to the inbox, document or operations agent. A human receives exceptions in the CRM review queue."
  "A missing attachment creates a correction task. A subsequent email can supply evidence for a new revision. The buyer
  makes the selection." "Service credentials grant no direct database access."
- **Integration contracts** (HTML): "Each event carries event ID, case ID, case version and type. Each returned draft
  references the triggering event and intended audience. Write the status change, audit event and outbox row together.
  Retry by event ID. Reject stale updates and reload the current case." Email: "Store provider message ID, verified
  sender, recipient, case and original attachment. Human reviewer confirms extracted terms. Unknown sender or ambiguous
  case enters manual review. A provider timeout after sending triggers a receipt check before retry."
- **Roles** (PDF p.2): "JARVIS · service account — Reads the assigned event and permitted files. Creates a task or draft
  for a human reviewer." Menu: "Trade desk, Marketplace, Cargo dossier, Partner CRM, JARVIS, Market reference and
  Administration. Show each user only the tools and records they may access."
- **Acceptance** (HTML build order row 4, PDF p.6): "Stop the worker after CRM commit and restart it. Deliver an event
  twice. Verify one draft, one notification and an unbroken audit trail. Restore the database and evidence files into an
  isolated pilot environment and reopen the deal from the selected revision."
- **Gaps the sources leave** (decided in "Rules decided for this milestone"): no mailbox, provider or retry limits are
  named; no rule for who reviews which draft; no format for backups. Which real mailbox to use is open question 5 in
  `decision-log.md`.

## Claude decides
- Table, route and file names inside `app/`, and the exact wording of screens not in the prototype.
- How JARVIS's three agents (inbox, document, operations) are split in code, and how the worker polls (interval, batch).
- How the token is generated for the local demo, and how the two-process tests start and stop the worker.
- How PDF text is read for the attachment checks (a small library or the platform's own sample format).
- The backup file format and how the restored copy is started.
Claude lists what it chose in its final message.

## Result
Done. Merged on 4 December 2026 on the owner's instruction "continue without asking for approvals"; the try-out on the owner's Windows PC was not done.
- Start: `cd app`, `npm install`, `npm run db:reset`, `npm start` (http://localhost:3000); second window `npm run jarvis` (simulated mailbox page http://localhost:3100). `app/SETUP-WINDOWS.md`, section 5d, walks through it, with backup and restore.
- Files: migration `app/platform/migrations/004_jarvis.sql`; platform service `app/platform/src/services/jarvis.ts`, routes `routes/jarvis.ts` (service API `/jarvis/v1` and `/api/jarvis…`), screen `views/jarvis.ts`, backup `backup.ts` and `backup-cli.ts`, token `jarvisToken.ts`; the JARVIS program in `app/jarvis/src/` (worker, agents, checks, PDF reader, simulated mailbox, mailbox page); sample emails in `app/samples/emails/`; 9 new test files `app/tests/acceptance/m4-*.test.ts` and helper `_m4.ts`; contract `app/docs/api-contract.md`, section "Milestone 4"; `app/jarvis/README.md`. The milestone record is in `milestones/m4-jarvis/`.
- Proof: 716 tests (178 new, 538 from milestones 1 to 3 unchanged), 716 passed, 0 failed, on PGlite and on PostgreSQL 16, including 27 tests with two real processes (crash after a saved task and restart, full replay, provider timeout with receipt check, refusing provider, bad inbox files). Typecheck clean. The checker ran the full walkthrough from a fresh clone twice at 1440 × 900 and 390 × 844 (touch) as all 8 accounts; run 1 found 5 problems (fixed), run 2 none.
- Simulated: all email in and out (folders on this computer), the mail provider and its failures, message preview, signatures; JARVIS checks are plain rules, no outside AI. All data fictional.
- Untested: the owner's Windows PC and PowerShell; rejecting a draft and the "timeout after accepting" mode in a browser (covered by API and worker tests).

## What was decided
- JARVIS is its own program with no database access. It reads committed events (`outbox_events` with `seq` and case version) and permitted files through `/jarvis/v1` with a bearer service token, stored hashed; the token is refused (403) on every other route, and a session cookie is refused (401) on `/jarvis/v1`. The platform creates the token at `app/.jarvis/service-token` on first start.
- An event is acknowledged only after it was handled; unique keys (task per source and kind, draft per task and audience, notification per draft, email per provider message ID, attempt per key, ack per event) make replays and restarts change nothing twice.
- Email intake: the platform verifies the sender (active member with access to the one case ID in the subject); anything else (unknown, revoked, unrelated, broker, no or two case IDs, not a readable PDF, over 10 MB) goes to manual review for the operator, who links it or dismisses it with a reason. Emails never change an offer or a status. A supplier may submit its next revision with an emailed sheet, once.
- Drafts go to one named reviewer (correction and comparison: the buyer; evidence: the sender; handoff: the operator). Approval rechecks the recipient's access (else blocked) and writes approval, notification and outbox message in one transaction. A draft whose reviewer is its audience is just marked read. The buyer's own correction request supersedes the JARVIS correction draft.
- Delivery: receipt check before every send, doubling waits, "gave up" after 5 tries; the operator retries from "Delivery failures".
- JARVIS offline after 60 s without a heartbeat; cases keep working. An unusable inbox file is set aside in `mailbox/rejected` with its reason.
- Backup: one folder with every table as JSON, every stored file and a SHA-256 manifest; restore refuses any changed file and loads into a separate PGlite folder or database, served on port 3200, with sign-ins cleared and JARVIS shown offline.
- Revoked members get 403 on the JARVIS page; Eva keeps the introduction-only case view from milestone 1.
- Harness deviations: the checker used Playwright Chromium in the build container, not the built-in pane; the owner's PC run was skipped on the owner's instruction; draft PR #6 was opened next to the branch.
