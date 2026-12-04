> **Finished job.** Milestone 2 was built and checked on 4 December 2026, tested on the owner's Windows PC the same day and approved by the owner on 4 December 2026. This file is history: do not change it.

# Instruction: Milestone 2, private RFQs, offers, corrections and award

Read this file first. You are a new Claude session. You have not seen the chat
that wrote this file. Follow CLAUDE.md for who does what, and
`Diesel-Global-Trading-2027/CLAUDE.md` for the business rules.

## Task
Add the quoting part of Diesel Global Trading 2027 (DGT) to the app built in milestone 1, so that on my Windows PC:
1. A buyer (Mara Vale, Delta Fuels) creates a private request for quotation (RFQ) and invites one or more approved
   supplier companies to quote. Only invited companies see the RFQ.
2. Each invited supplier submits its own offer. Every submission is a new, unchanged revision (v1, v2, ...).
   Suppliers never see each other's companies, prices, offers, documents or history.
3. The buyer compares the offers side by side (product specification, delivery basis, freight, validity, payment terms, price).
4. The buyer can return an offer with a correction request and a reason. The returned revision is kept; the supplier is
   assigned the correction and submits the next revision.
5. The buyer selects exactly one eligible revision. The award is locked to that revision, the RFQ closes, and the
   suppliers that did not win are told only that they were not selected.
For the seeded case `DGT-2027-027` this is steps 1 to 3 of "Workflow and dashboard behavior" in
`Diesel-Global-Trading-2027/CLAUDE.md`: Mara clicks **Request missing specification** on v1 → Correction requested →
Leon submits v2 with the sample specification PDF, price and dates unchanged → Revised offer under review →
Mara checks the attachment and selects v2 → Offer selected.
This is item 1 of "Then complete the pilot in order" in `Diesel-Global-Trading-2027/CLAUDE-PROJECT-INSTRUCTIONS.txt`
and step 2 of "MVP build order". Contract signatures, delivery, invoices, payments (milestone 3) and JARVIS
(milestone 4) are not part of this job.
Work on your own without stopping to ask.
Anything not decided here: you decide, and note it in your final message.

## Sources
All in `Diesel-Global-Trading-2027/` (paths below start there), plus the milestone 1 record:
- `CLAUDE-PROJECT-INSTRUCTIONS.txt`: scope, order of milestones, what to deliver. Source for scope.
- `CLAUDE.md`: business rules, people and permissions, workflow steps 1–3, relational model (one RFQ, many invitations
  and offers, immutable revisions, one award), acceptance checks for step 2. Source for rules, sample data and tests.
- `Diesel-Business-Blueprint.html`: the prototype. Source for the design and wording of the offer review, correction
  request, revised offer and selection screens, and the case `DGT-2027-027`. Skip the embedded image data.
- `PDF/DGT-Blueprint.pdf`: partner brief. Source for the RFQ and quote comparison texts (for example p.5,
  "Each invited company sees the RFQ and its own submissions").
- `../app/docs/api-contract.md`: milestone 1 routes, accounts and the rival-bid rules. Extend it; do not break it.
- `../milestones/m1-admission/instruction.md` ("What was decided") and `../decision-log.md`: choices to keep.
- Ignore: `Archive/`, `PDF/DGT-Claude-Instructions.pdf`, `START-HERE.html`, `Images/Twilight-Industrial-Tanker-Terminal.png`.

## Rules decided for this milestone (the sources do not say)
- **A new RFQ opens a new case.** Mara creates an RFQ from her trade desk; it gets the next case ID
  (`DGT-2027-028`, `DGT-2027-029`, ...), with Delta Fuels as buyer and Mara assigned as buyer. One case has one RFQ.
- **Inviting a supplier.** The buyer invites a company by naming one of its active members. That person gets a
  `supplier` assignment on the case; other members get access only if the operator or that company's admin adds them
  (the operator can, as in milestone 1). On `DGT-2027-027` Leon (supplier) and Omar (seller finance) keep their access.
- **Two offers, one case status.** Each offer has its own status (for example "Correction requested",
  "Under review", "Not selected", "Selected"). The buyer and the operator see the case status from the workflow table in
  `Diesel-Global-Trading-2027/CLAUDE.md` (it follows the latest buyer action: "Offer under review" →
  "Correction requested" → "Revised offer under review" → "Offer selected"). A supplier sees its own offer's status as
  the case status, with itself or the buyer as the responsible person, never the rival.
- **Dates on `DGT-2027-027`.** RFQ reply deadline 15 January 2027. North Quay's v1 is valid until 31 January 2027,
  delivery Rotterdam 10–15 March 2027. v2 keeps the same price, delivery window and validity date
  (all fictional). Expiry is tested with a test clock, not by waiting.
- **Withdrawal.** A supplier may withdraw its own offer before the award (kept in history, not deleted); it cannot
  withdraw another company's offer, and no one can withdraw after the award.
- **Wording.** "Request missing specification" is the prototype's button. "Submit revised offer" and
  "Select this revision" are new wording; use the prototype's tone.

## Can Claude open them?
Yes: all files are in this repo. The PDF and the big HTML go to the source readers ("Agents"): the PDF at most
20 pages per read, the HTML without its base64 image data.
If `Diesel-Global-Trading-2027/CLAUDE.md` or `CLAUDE-PROJECT-INSTRUCTIONS.txt` is missing or unreadable, stop and tell
me which one. Any other missing file: go on and say so in your final message.
On my PC: Node.js 24 and npm 11. No PostgreSQL, no Docker. The app runs on PGlite by default (milestone 1 decision);
keep it that way, and keep the tests running on both PGlite and PostgreSQL (`TEST_DATABASE_URL`).
Milestone 1 ran on my PC at http://localhost:3000 from `app/SETUP-WINDOWS.md`.

## Start from
- The app in `app/` on GitHub `main` (commit f8ea16f): Node.js + TypeScript (tsx), Fastify, server-rendered pages
  without JavaScript, plain SQL migrations (`app/platform/migrations/`), Vitest. Same stack, same conventions.
- Keep milestone 1 working: all 97 acceptance tests in `app/tests/acceptance/` must still pass. Change a milestone 1
  test only where this milestone changes the expected behavior on purpose (for example the disabled
  "Request missing specification" button now works), and list each changed test in `TEST-RESULTS.md`.
- Add new tables with a new migration (`002_...sql`); never edit `001_admission.sql`.
- Seeded case `DGT-2027-027` keeps its people, companies and values. It now also has a real RFQ record with its
  invitation to North Quay, and North Quay's offer v1 as a stored revision (no specification sheet), status
  **Offer under review**, so the demo starts where milestone 1 left it.
- The rival-bid privacy from milestone 1 ("Rival bids stay private" in the contract) is kept and extended to RFQs,
  invitations, offers, revisions, correction requests, the award and history.
- Extra fictional test data (label it "fictional test data" in the seed and in `TEST-RESULTS.md`):
  - a second invited supplier company with one person on `DGT-2027-027` (a rival to North Quay) that submits its own
    offer, so the comparison and the privacy rules can be tested with two real offers;
  - a sample specification PDF for Leon's v2 (a small fictional file, clearly marked fictional).
- Do not use `Archive/`.

## Working means
- Every rule is enforced on the server, on every API request, page, export and document download: active membership,
  case access and action permission (only the buyer creates RFQs, invites, returns and selects; only the offering
  supplier's company submits and revises its own offer; the operator can view all).
- Rival suppliers never see each other: tested with Leon (North Quay) and the rival supplier, by direct links to
  offers, revisions, documents, the comparison, the export and the API, and by cross-company writes (one supplier
  revising or withdrawing the other's offer is refused; see "Rules decided for this milestone").
- Revisions are immutable: a returned v1 is never overwritten; v2 keeps its own specification document; a revision
  cannot be edited after submission (the database refuses it, not only the screen).
- Selection is safe: v1 cannot win (returned for correction); an incomplete revision (no specification sheet) or an
  expired one (validity date passed) cannot be selected; two simultaneous selections give exactly one award
  (a database uniqueness rule, tested with concurrent requests).
- Each state change saves status, responsible person, next action, the audit entry (actor, time, reason, prior and new
  status, case version) and the outbound message in one database transaction. A retried or stale request
  (old case version) is refused with 409 and changes nothing.
- Tested with distinct accounts: Mara (buyer), Leon (supplier), Omar (seller finance, sees his company's offer but
  cannot submit or select unless the rule says so; you decide and note it), the rival supplier, Eva (broker, introduction
  only), Iris (operator), Tom (revoked), Sofia (unrelated).
- Data survives a restart, including after a correction ("reload after correction").
- Everything I can click is either backed by the database or labelled "Simulated".

## Design
- Like the prototype and milestone 1: deep teal, navy, ivory, restrained copper; the tanker image shown whole on the
  public page as now.
- The case page keeps status, responsible person and next action prominent, and adds an offers section: for the buyer
  a side-by-side comparison of offers by specification, delivery basis, freight, validity, payment terms and price,
  each with its revision history; for a supplier only its own offer and revisions.
- Buttons from the prototype wording: "Request missing specification", "Submit revised offer", "Select this revision".
  A blocked choice shows why (for example "Returned for correction" or "Specification sheet missing").
- Trade desk: the RFQs and invitations waiting for the signed-in person, with deadlines.
- Check at 1440 × 900 and 390 × 844 (phone); the comparison must stay readable on the phone without sideways
  scrolling of the whole page.

## Light or dark
Light only, like the prototype.

## Not allowed yet
Off until I authorize them in the chat: live messaging (email, WhatsApp, Telegram), payments, deployment, real market
data. RFQ invitations, correction requests and award notices appear only in the local message preview `/dev/outbox`.
All prices are fictional; never present a simulated price, signature or payment as real.

## Where to work
As CLAUDE.md, "6 Repo", says. If this session starts in the main folder instead of a worktree, make a worktree or a
branch (`m2-rfq`) for it first; never work on main itself.
This file is the open job; follow it where CLAUDE.md's general notes are older than this job.

## Output
- The app in `app/`: source, migration `002_...sql`, seed data, `.env.example` without secrets, tests,
  and `app/docs/api-contract.md` extended with the new routes and rules.
- `app/SETUP-WINDOWS.md` updated: how to get the new version (`git pull`, `npm install`, reset the demo data) and start it.
- When you show me the work: push the branch `m2-rfq` with a draft pull request (nothing reaches main before my yes),
  give me the short commands to get that branch and start it on my PC at http://localhost:3000, then drive it in the
  built-in browser pane on my PC, post screenshots in the chat, and list the test accounts. If my PC cannot be reached,
  show me screenshots from your own browser run and say so.
- The checker's "fresh clone" clones the pushed `m2-rfq` branch from GitHub.
- The milestone record in a new folder `milestones/m2-rfq/`: `TEST-RESULTS.md` (each test, passed / failed / not run,
  which database, what is simulated).
Claude adds a short README.md in that folder that points back to this prompt file at its final place,
`milestones/m2-rfq/instruction.md` (see "After my yes").

## After my yes
In one commit:
- Fill in "Result" and "What was decided" below, add a "Finished job" line at the top, and move this file into
  `milestones/m2-rfq/` (CLAUDE.md, "5 Responsibility", "Living documents").
- Add this milestone's decisions and open questions to `decision-log.md`.
- `app/`, `milestones/m2-rfq/` and `decision-log.md` go to GitHub.
- Committed and pushed to main as CLAUDE.md, "6 Repo", says. If the push fails because main moved, `git fetch origin`,
  merge `origin/main` into the branch and push once more. On a merge conflict or a second failure, stop and tell me.

## Done when
- Every acceptance check of this milestone is written as a test and passes: the five steps in "Task", each item in
  "Working means", and step 2 of "MVP build order and acceptance checks" in `Diesel-Global-Trading-2027/CLAUDE.md`
  (v1 cannot win, v2 retains its evidence, simultaneous selections yield one award). The 97 milestone 1 tests still pass.
  Count the tests, passed and failed, on PGlite and on PostgreSQL. Tests for milestones 3 and 4 do not count.
- You tested the finished work yourself before showing it to me: tests pass, the setup update works from a fresh clone,
  and in a browser the full path (RFQ → two offers → correction → v2 → selection) works at 1440 × 900 and 390 × 844,
  signed in as each account, with nothing breaking. You say what is backed by the database, what is simulated and what
  is untested, with browser checks separate from API and database tests.
- I gave my yes.

## Agents
Same three helpers as milestone 1 (`milestones/m1-admission/instruction.md`, "Agents"), with these changes. Only you
(the main session) edit the shared parts: the schema and migrations, the permission rules, the API code, the screens
and the shared layout.
Order: source readers → you build and extend `app/docs/api-contract.md` → test writer (alongside your work on the
screens) → you run everything → checker → you fix → checker once more → show me.
1. **Source reader** (2 helpers): `Diesel-Business-Blueprint.html` and `PDF/DGT-Blueprint.pdf`, focused on RFQs,
   offers, corrections, comparison and award. Prompt from `.claude/skills/write-prompt-file/prompts/source-reader-prompt.md`,
   worker `.claude/agents/source-reader.md`. Changes no files. Returns Results, Checks done, Blockers. Retry once alone
   if blocked; still blocked: go on and say so.
2. **Test writer** (1 helper, general-purpose): prompt from `.claude/skills/write-prompt-file/prompts/test-writer-prompt.md`.
   Writes the new acceptance tests in `app/tests/acceptance/` from the business rules and the contract, not the code,
   including the concurrency test for the award. Changes nothing else; `git status --short` afterwards shows changes
   only there. Does not commit. Starts after the contract and the seed accounts exist.
3. **Checker** (1 helper, general-purpose): prompt from `.claude/skills/write-prompt-file/prompts/checker-prompt.md`.
   Does the "Done when" check except my yes: fresh clone in a temporary folder, setup, both test runs, the browser path
   at both sizes as each account. Fixes nothing, commits nothing, cleans up after itself. Its counts are the counts in
   your final message and under "Result". If the second check still finds problems, show me the work anyway and list them.

## Claude decides
- Table and route names, how files are split inside `app/`, and the exact wording of screens not in the prototype.
- How offer validity and RFQ deadlines are entered and checked (date format, time zone).
- What Omar (seller finance) may do with his company's offer (at least: view it).
- How the concurrency test is run on PGlite (single connection) and on PostgreSQL.
Claude lists what it chose in its final message.

## Result
Done. Approved by the owner on 4 December 2026, after the run on the owner's Windows PC.
- Start the app: `cd app`, `npm install`, `npm start`, then open http://localhost:3000. An existing milestone 1 database gets the milestone 2 sample records on its first start (`app/SETUP-WINDOWS.md`, section 5b walks through the path).
- Files: migration `app/platform/migrations/002_rfq.sql`; services `app/platform/src/services/rfq.ts` and `cases.ts`; screens `app/platform/src/views/rfq.ts` and `pages.ts`; routes in `routes/api.ts` and `routes/pages.ts`; sample PDF `app/samples/DGT-2027-027-specification-sheet-FICTIONAL.pdf`; 9 new test files `app/tests/acceptance/m2-*.test.ts`; contract `app/docs/api-contract.md`, section "Milestone 2". The milestone record is in `milestones/m2-rfq/`.
- Proof: 251 tests (154 new, 97 from milestone 1 unchanged), 251 passed, 0 failed, on PGlite and again on PostgreSQL 16. Typecheck clean. The checker drove the full path at 1440 × 900 and 390 × 844 (touch) twice; the second run found no problems. A fresh clone of the branch installs and starts. On the owner's PC: correction, v2 with the PDF, selection of v2, both suppliers refused (403) on each other's offers, phone width fits.
- Simulated: email (only `/dev/outbox`), all prices, companies and documents (fictional), the next action "Sign the contract" (milestone 3).
- Untested: the automated tests on Windows; choosing a PDF by hand in the PC's browser (attached by script there); real supplier PDFs.

## What was decided
- One RFQ per case (`rfqs.case_id` unique). A new request opens a new case (DGT-2027-028, ...). Only a company admin of the buyer creates one (`rfq.create`).
- The buyer invites a company by naming one active member of an approved company; one invitation per company per RFQ. Only invited companies may quote.
- One offer per company per RFQ; its content lives only in revisions v1, v2, ... Revisions, correction requests, awards and documents are immutable: a database trigger refuses any change or delete.
- A revision cannot be selected when it is: returned for correction, replaced by a newer one, withdrawn, without a specification sheet, past its validity, or when the request already has an award. The reason is shown next to it.
- One award per RFQ and per case, unique in the database. Two selections at the same moment: one succeeds, the other gets 409. An optional `expected_version` gives 409 on a stale page.
- Dates: validity and deadlines are calendar dates; "today" is the server's date (UTC), or `DGT_TODAY` for demos and tests.
- Omar (seller finance) sees his company's offer, read only. Iris (operator) sees all offers but takes no buying or selling decision.
- Rival privacy: each supplier sees only its own offer and its own history lines; other sellers are hidden from its parties list; the not-selected message names no winner and no price.
- Uploads: PDF only, up to 5 MB, stored as a new document version with access scope.
- Fictional test data added: Saltmarsh Energy (Ines Duarte), a rival supplier with v1 at USD 724/t.
- Harness deviations: the checker used Playwright Chromium in the build container; the PC run used the built-in browser, where the PDF was attached by script. A draft PR (#2) was opened next to the branch.
