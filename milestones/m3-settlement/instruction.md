> **Finished job.** Milestone 3 was built and checked on 4 December 2026, tested on the owner's Windows PC the same day and approved by the owner on 4 December 2026. This file is history: do not change it.

# Instruction: Milestone 3, contract, delivery, invoice and payment matching

Read this file first. You are a new Claude session. You have not seen the chat
that wrote this file. Follow CLAUDE.md for who does what, and
`Diesel-Global-Trading-2027/CLAUDE.md` for the business rules.

## Task
Add the settlement part of Diesel Global Trading 2027 (DGT) to the app built in milestones 1 and 2, so that on my
Windows PC, after the buyer has selected one offer revision:
1. The case becomes a **cargo dossier**: parties, mandate, the chosen revision, the contract, documents, shipments,
   invoices, receipts, open exceptions, messages and history in one place.
2. The platform drafts **one contract version** from the selected revision. The buyer (Mara Vale, Delta Fuels) signs it,
   then the supplier (Leon Hart, North Quay) countersigns **the same version**. Both signatures point to that version.
3. The supplier side records the **discharge evidence** (quantity, date, a PDF). The buyer checks it and either accepts
   the delivered quantity or reports a discrepancy.
4. Seller finance (Omar Reed, North Quay) issues North Quay's **invoice** to Delta Fuels. The server calculates the amount
   from the accepted quantity and the contract price.
5. Omar records **bank receipt evidence** and matches it to the invoice. The open balance is shown everywhere it matters.
6. The operator (Iris Chen, DGT) checks both signatures, delivery, a zero balance and that no exception is open, then
   **closes** the case.
7. When delivery differs or a payment falls short, the platform shows the discrepancy, assigns a reviewer and keeps
   closure blocked until it is resolved.
For the seeded case `DGT-2027-027` this is steps 4 to 9 of "Workflow and dashboard behavior" in
`Diesel-Global-Trading-2027/CLAUDE.md`: Offer selected → Mara signs → **Buyer signature recorded** → Leon countersigns →
**Contract signed** → Mara accepts 25,000 t delivered on 12 March 2027 → **Delivery confirmed** → Omar issues the
USD 17,750,000 invoice → **Invoice issued** → Omar matches the USD 17,750,000 receipt → **Payment confirmed** (balance
USD 0) → Iris closes → **Closed**.
This is item 2 of "Then complete the pilot in order" in `Diesel-Global-Trading-2027/CLAUDE-PROJECT-INSTRUCTIONS.txt`
and step 3 of "MVP build order". JARVIS (email intake, drafts, retries) is milestone 4 and not part of this job.
Work on your own without stopping to ask.
Anything not decided here: you decide, and note it in your final message.

## Sources
All in `Diesel-Global-Trading-2027/` (paths below start there), plus the earlier milestone records:
- `CLAUDE-PROJECT-INSTRUCTIONS.txt`: scope, order of milestones, what to deliver. Source for scope.
- `CLAUDE.md`: business rules, people and permissions, workflow steps 4–9, the sample values (25,000 t, USD 710/t,
  USD 17,750,000, balance USD 0, delivery 12 March 2027), relational model (signatures on one contract version, shipments
  separate from ordered quantity, invoices linked to payment allocations and evidence, decimal amounts with units and
  currencies, unique receipt allocation), acceptance checks for step 3. Source for rules, sample data and tests.
- `Diesel-Business-Blueprint.html`: the prototype. Source for the design and wording of the contract, delivery, invoice,
  payment and closure steps, the cargo dossier and the trade desk. Skip the embedded image data.
- `PDF/DGT-Blueprint.pdf`: partner brief. Source for the settlement texts and for who may see what.
- `../app/docs/api-contract.md`: milestone 1 and 2 routes, accounts and the rival-bid rules. Extend it; do not break it.
- `../milestones/m1-admission/instruction.md` and `../milestones/m2-rfq/instruction.md` ("What was decided"), and
  `../decision-log.md`: choices to keep.
- Ignore: `Archive/`, `PDF/DGT-Claude-Instructions.pdf`, `START-HERE.html`, `Images/Twilight-Industrial-Tanker-Terminal.png`.

## Rules decided for this milestone (the sources do not say)
- **The contract.** When an award exists, the platform drafts contract version 1 from the selected revision: parties,
  product and specification sheet, quantity, delivery basis and window, price, currency, freight, payment terms and the
  award reference, stored as an immutable record with a generated contract document. The buyer may replace the draft
  with a new version (with a reason) only while no signature exists; after the first signature the version is locked.
  A signature on any other than the current version is refused.
- **Signatures are simulated.** A signature is the signer typing their full name and ticking a confirmation, saved with
  person, company, time and contract version. Every screen and document labels it "Simulated signature, not legally
  binding". Order: buyer first, then supplier. Only the person with the `buyer` assignment signs for the buyer and only
  the person with the `supplier` assignment signs for the seller; Omar, Iris, Eva and others cannot sign.
- **Delivery.** Leon (supplier) records one or more discharge records: vessel name, location, discharge date, quantity
  in metric tonnes and a discharge evidence PDF (a fictional sample is provided). Ordered, discharged and accepted tonnes
  are kept apart. Mara then either accepts the total ("Confirm 25,000 t received") or reports
  a discrepancy with a reason. If the discharged total is not exactly the contract quantity, accepting is blocked and only
  "Report a discrepancy" is offered; reporting opens a **delivery exception**, assigned to Iris as reviewer. The exception
  opens only when Mara reports it (never automatically on a part discharge). Iris resolves it with a reason and the
  quantity both parties agreed; Mara then accepts that quantity. No quantity tolerance in this milestone (see "Open question" below).
- **Invoice.** Only seller finance (Omar) issues it, only after delivery is confirmed, once per case. Amount = accepted
  quantity × contract price, calculated on the server with exact decimals (no floating point), currency from the contract.
  Invoice number `INV-DGT-2027-027-01`, issue date, due date from the payment terms (30 days after delivery), from
  North Quay to Delta Fuels. Immutable once issued; a correction would be a credit note, which is not part of this
  milestone. Leon and Mara can view it; Mara cannot change it.
- **Payment matching.** No money moves through DGT (payments stay off). Omar records receipt evidence from North Quay's
  bank: bank reference, value date, payer, amount, currency and a bank statement PDF, and allocates it to the invoice.
  The same bank reference can be recorded only once per receiving company (the database refuses a second one), so a
  replayed receipt never counts twice. An allocation cannot be more than the open balance or in another currency. A
  receipt that leaves a balance above zero opens a **payment shortfall exception**, assigned to Iris, and the case
  stays at "Invoice issued" with the balance shown. When the balance reaches USD 0 the case moves to "Payment confirmed"
  and an open shortfall exception is resolved automatically with a note.
- **Details of delivery, invoice and payment** (from the test reader's questions):
  - Recording a discharge record is a write with `expected_version`, an audit entry and a message to the buyer, but no
    status change. Mara is offered "Confirm N t received" only when the discharged total equals the contract quantity;
    otherwise only "Report a discrepancy". She may also report a discrepancy when the quantities match (for example a
    quality issue).
  - Reporting a discrepancy opens a delivery exception (reason required), assigned to Iris. The status stays
    "Contract signed"; responsible becomes Iris, next action "Resolve the delivery exception". Iris resolves it with a
    reason and the agreed accepted quantity (above 0, at most the discharged total). Mara then confirms that quantity;
    the button, the invoice, the balance and the closure checks all use the accepted quantity.
  - When issuing the invoice, Omar enters the issue date (proposed: the delivery date) and the due date; the form proposes the delivery date + 30 days (the sample
    payment terms). The due date is stored on the invoice.
  - "Confirm matched payment" is one form: it records the receipt and allocates it to the invoice in one step.
  - A receipt larger than the open balance, or in another currency, is refused (422) in this milestone; nothing is
    recorded. (Unallocated money and refunds are a later question.)
  - A replayed receipt (same bank reference for the same receiving company) is refused with 409 `duplicate_receipt`,
    naming the existing receipt; the balance is unchanged.
  - Iris cannot close a payment shortfall exception by hand: it resolves only when the balance reaches 0. Credit notes
    and write-offs are not part of this milestone.
  - Only the buyer may replace the draft contract, only before the first signature. The commercial terms always come
    from the selected revision; a new version may change only the "Additional clauses" text.
- **Closure.** Only the operator closes. The close screen lists each check with a tick or the reason it fails: buyer
  signature, supplier signature on the same version, delivery confirmed, invoice issued, balance 0, no open exception.
  After closing, every write on the case is refused (409) and the dossier is read only.
- **Who sees what.** Buyer, supplier and seller finance of the winning company see the dossier. Iris sees everything.
  The rival supplier (Ines Duarte, Saltmarsh Energy) sees only "Not selected", never the contract, delivery, invoice,
  receipts, exceptions or balance. Eva (broker) still sees only the introduction. Tom (revoked) and Sofia (unrelated)
  see nothing. This holds for pages, API, export and every document download.
- **Mandate and fees.** The dossier shows "No brokerage mandate on this case; DGT earns no transaction commission"
  (CLAUDE.md, "Business model"). Platform fees are not recorded in this milestone and never mixed with cargo amounts.
- **Dates on `DGT-2027-027`.** Discharge 12 March 2027, invoice issued 12 March 2027, due 11 April 2027, receipt value
  date 9 April 2027 (all fictional). Evidence dates are not checked against today's date, so the demo works now; this is
  noted as a demo shortcut.
- **Fictional sample files**, clearly marked fictional: a discharge evidence PDF (25,000 t, 12 March 2027), a bank
  statement PDF for the full receipt, and one for a part payment used in the shortfall test.

## Can Claude open them?
Yes: all files are in this repo. The PDF and the big HTML go to the source readers ("Agents"): the PDF at most
20 pages per read, the HTML without its base64 image data.
If `Diesel-Global-Trading-2027/CLAUDE.md` or `CLAUDE-PROJECT-INSTRUCTIONS.txt` is missing or unreadable, stop and tell
me which one. Any other missing file: go on and say so in your final message.
On my PC: Node.js 24 and npm 11. No PostgreSQL, no Docker. The app runs on PGlite by default; keep it that way, and keep
the tests running on both PGlite and PostgreSQL (`TEST_DATABASE_URL`).
Milestones 1 and 2 ran on my PC at http://localhost:3000 from `app/SETUP-WINDOWS.md`.

## Start from
- The app in `app/` on GitHub `main` (commit b27830f): Node.js + TypeScript (tsx), Fastify, server-rendered pages
  without JavaScript, plain SQL migrations (`app/platform/migrations/`), Vitest. Same stack, same conventions.
- Keep milestones 1 and 2 working: all 251 tests in `app/tests/acceptance/` must still pass. Change an earlier test only
  where this milestone changes the expected behavior on purpose (for example the "Sign the contract" button now works),
  and list each changed test in `TEST-RESULTS.md`.
- Add new tables with a new migration (`003_...sql`); never edit `001_admission.sql` or `002_rfq.sql`.
- Seeded case `DGT-2027-027` keeps its people, companies, values and starting point (**Offer under review**, as in
  milestone 2), so the demo walks through all nine steps from the start. An existing milestone 2 database on my PC
  must get the new tables on its next start without losing its data.
- Keep the rival-bid privacy from milestones 1 and 2 and extend it to every new record.
- Do not use `Archive/`.

## Working means
- Every rule is enforced on the server, on every API request, page, export and document download: active membership,
  case access and action permission (only the buyer signs for the buyer and accepts delivery; only the supplier signs for
  the seller and records discharge; only seller finance issues the invoice and records receipts; only the operator
  resolves exceptions and closes).
- Both signatures point to the same contract version, and the database refuses a signature on another version, a second
  signature by the same side, and any change or delete of a signed contract version, signature, invoice, receipt or
  allocation.
- Partial payment blocks closure: after a part payment the balance shows the rest, a shortfall exception is open and
  assigned, and closing is refused with the reason.
- A replayed receipt cannot count twice: recording the same bank reference again (also at the same moment, tested with
  concurrent requests) gives exactly one receipt and one allocation, and the balance is unchanged.
- A delivery that differs from the contract quantity cannot be accepted as it is: the buyer reports the discrepancy, an
  exception opens, assigned to a reviewer, and closure stays blocked until it is resolved.
- Each state change saves status, responsible person, next action, the audit entry (actor, time, reason, prior and new
  status, case version) and the outbound message in one database transaction. A retried or stale request (old case
  version) is refused with 409 and changes nothing.
- Tested with distinct accounts: Mara (buyer), Leon (supplier), Omar (seller finance), Ines (rival supplier),
  Eva (broker, introduction only), Iris (operator), Tom (revoked), Sofia (unrelated): each allowed action works and each
  forbidden read or write is refused, by direct links to pages, API, export and documents.
- Data survives a restart at every step ("reload after" each of the nine transitions).
- Everything I can click is either backed by the database or labelled "Simulated".

## Design
- Like the prototype and milestones 1 and 2: deep teal, navy, ivory, restrained copper; the tanker image shown whole on
  the public page as now.
- The case page keeps status, responsible person and next action prominent at the top, and becomes the cargo dossier:
  a step line for the nine workflow steps (done, current, blocked), then sections for parties and mandate, chosen
  revision, contract and signatures, delivery, invoice, receipts and balance, exceptions, documents and history.
  Wording from the prototype where it has it; new wording in its tone.
- One clear button for the next action of the signed-in person, with the prototype's wording ("Record buyer signature",
  "Record seller signature", "Confirm 25,000 t received" with the actual quantity, "Issue cargo invoice", "Confirm matched
  payment", "Close cargo case"; new: "Record discharge", "Report a discrepancy", "Resolve exception"). A blocked action
  shows why.
- Money always with currency and unit (USD 710/t, USD 17,750,000), balance prominent, discrepancies in a copper warning box.
- Trade desk: the signing, delivery, invoice and payment tasks waiting for the signed-in person, open exceptions and
  open balances.
- Check at 1440 × 900 and 390 × 844 (phone); the dossier must stay readable on the phone without sideways scrolling of
  the whole page.

## Light or dark
Light only, like the prototype.

## Not allowed yet
Off until I authorize them in the chat: live messaging (email, WhatsApp, Telegram), payments, deployment, real market
data, real electronic signatures. Signature, delivery, invoice and payment notices appear only in the local message
preview `/dev/outbox`. Signatures are labelled simulated, receipts are recorded evidence only (no money moves), and all
amounts are fictional; never present a simulated signature or payment as real.

## Where to work
As CLAUDE.md, "6 Repo", says. If this session starts in the main folder instead of a worktree, make a branch
(`m3-settlement`) for it first; never work on main itself.
This file is the open job; follow it where CLAUDE.md's general notes are older than this job (for example
"open now: milestone 1" and "PostgreSQL" on my PC). Updating CLAUDE.md is not part of this job.

## Output
- The app in `app/`: source, migration `003_...sql`, seed data and fictional sample PDFs, `.env.example` without secrets,
  tests, and `app/docs/api-contract.md` extended with the new routes and rules.
- `app/SETUP-WINDOWS.md` updated: how to get the new version (`git pull`, `npm install`, reset the demo data) and start it,
  with a walk-through of the nine steps and the accounts to use for each.
- When you show me the work: push the branch `m3-settlement` with a draft pull request (nothing reaches main before my
  yes), give me the short PowerShell commands to get that branch and start it on my PC at http://localhost:3000, then
  drive it in the built-in browser pane on my PC, post screenshots in the chat, and list the test accounts. If my PC
  cannot be reached, show me screenshots from your own browser run and say so.
- The checker's "fresh clone" clones the pushed `m3-settlement` branch from GitHub.
- The milestone record in a new folder `milestones/m3-settlement/`: `TEST-RESULTS.md` (each test, passed / failed / not
  run, which database, what is simulated).
Claude adds a short README.md in that folder that points back to this prompt file at its final place,
`milestones/m3-settlement/instruction.md` (see "After my yes").

## After my yes
In one commit:
- Fill in "Result" and "What was decided" below, add a "Finished job" line at the top, and move this file into
  `milestones/m3-settlement/` (CLAUDE.md, "5 Responsibility", "Living documents").
- Add this milestone's decisions and open questions to `decision-log.md`, including the open question on delivery
  tolerance (should a small difference, for example ±0.5 %, be accepted without an exception?).
- `app/`, `milestones/m3-settlement/` and `decision-log.md` go to GitHub.
- Committed and pushed to main as CLAUDE.md, "6 Repo", says. If the push fails because main moved, `git fetch origin`,
  merge `origin/main` into the branch and push once more. On a merge conflict or a second failure, stop and tell me.

## Done when
- Every acceptance check of this milestone is written as a test and passes: the seven items in "Task", each item in
  "Working means", and step 3 of "MVP build order and acceptance checks" in `Diesel-Global-Trading-2027/CLAUDE.md`
  (partial payment blocks closure, a replayed receipt cannot count twice). The 251 tests of milestones 1 and 2 still
  pass. Count the tests, passed and failed, on PGlite and on PostgreSQL. Tests for milestone 4 do not count.
- You tested the finished work yourself before showing it to me: tests pass, the setup update works from a fresh clone,
  and in a browser the full path (all nine steps from "Offer under review" to "Closed", plus one part payment and one
  delivery discrepancy) works at 1440 × 900 and 390 × 844, signed in as each account, with nothing breaking. You say what
  is backed by the database, what is simulated and what is untested, with browser checks separate from API and database
  tests.
- I gave my yes.

## Agents
Same three helpers as milestone 2 (`milestones/m2-rfq/instruction.md`, "Agents"), with these changes. Only you
(the main session) edit the shared parts: the schema and migrations, the permission rules, the API code, the screens
and the shared layout.
Order: source readers → you build and extend `app/docs/api-contract.md` → test writer (alongside your work on the
screens) → you run everything → checker → you fix → checker once more → show me.
1. **Source reader** (2 helpers): `Diesel-Business-Blueprint.html` and `PDF/DGT-Blueprint.pdf`, focused on contract,
   signatures, delivery, invoice, payment matching, closure and the cargo dossier. Prompt from
   `.claude/skills/write-prompt-file/prompts/source-reader-prompt.md`, worker `.claude/agents/source-reader.md` (where
   that worker type is not available, a read-only helper with the same prompt). Changes no files. Returns Results, Checks
   done, Blockers. Retry once alone if blocked; still blocked: go on and say so. The readers' notes from writing this file
   are summarised in "Notes from the sources" below; read again only if something is unclear.
2. **Test writer** (1 helper, general-purpose): prompt from `.claude/skills/write-prompt-file/prompts/test-writer-prompt.md`.
   Writes the new acceptance tests in `app/tests/acceptance/` from the business rules and the contract, not the code,
   including the concurrency test for a replayed receipt. Changes nothing else; `git status --short` afterwards shows
   changes only there. Does not commit. Starts after the contract and the seed accounts exist.
3. **Checker** (1 helper, general-purpose): prompt from `.claude/skills/write-prompt-file/prompts/checker-prompt.md`.
   Does the "Done when" check except my yes: fresh clone in a temporary folder, setup, both test runs, the browser path
   at both sizes as each account. Fixes nothing, commits nothing, cleans up after itself. Its counts are the counts in
   your final message and under "Result". If the second check still finds problems, show me the work anyway and list them.

## Notes from the sources
Two read-only source readers read the prototype HTML and the PDF while this file was written (no blockers).
What they found that this file relies on:
- **Wording from the prototype dashboard** (HTML, `steps` script): for each status the actor label, heading and button.
  Offer selected: "Buyer signatory · Mara Vale · Delta Fuels", "Record the buyer's signature", button **Record buyer
  signature**. Buyer signature recorded: "Seller signatory · Leon Hart · North Quay", "Countersign the agreed terms",
  **Record seller signature**. Contract signed: "Buyer · Mara Vale · Delta Fuels", "Confirm receipt in Rotterdam",
  **Confirm 25,000 t received**. Delivery confirmed: "Seller finance · Omar Reed · North Quay", "Issue the cargo invoice",
  **Issue cargo invoice**. Invoice issued: same actor, "Reconcile the receipt", **Confirm matched payment**.
  Payment confirmed: "Platform operator · Iris Chen · DGT", "Close the case", **Close cargo case**. Closed: "Cargo case
  closed", no button. History lines: "Mara signed for Delta Fuels.", "Leon countersigned for North Quay. Both signatures
  recorded.", "Mara confirmed receipt of 25,000 t on 12 March 2027.", "Omar issued the $17,750,000 cargo invoice.",
  "Omar matched the full receipt. Cargo balance is $0.", "Iris closed the reconciled case."
- **Case record fields:** Contract "Awaiting signatures" → "Buyer signed · seller pending" → "Signed by buyer and seller";
  Settlement "Awaiting delivery" → "25,000 t received · ready to invoice" → "$17,750,000 outstanding" → "Paid · $0 outstanding".
- **Records** (HTML "Worked records", PDF p.5): one contract version, one buyer and one seller signature on it, each with
  signatory, company, evidence and time; one or more discharge records, each with quantity, unit, location and evidence;
  track ordered, shipped and accepted tonnes separately and sum accepted quantities before the invoice; invoice with
  issuer, payer, case, invoice kind, decimal amount and currency; each allocation linked to a bank reference; duplicate
  allocation prevented; operator fees kept separate. "Unmatched receipts remain open for finance."
- **Roles** (HTML "Authorization rules", PDF p.2): Iris "close[s] the dossier after finance confirms settlement.
  Contract signatures belong to the appointed counterparties." Eva's assignment "grants no quote, contract, invoice,
  payment or attachment access." Humans authorize signatures and settlement.
- **Acceptance** (HTML build order row 3, PDF p.6): "Both signatures refer to the same document. USD 17,750,000 matches
  25,000 t at USD 710/t. A short payment leaves an open balance. Replaying a receipt never duplicates the allocation.
  Closure requires full settlement and resolved exceptions." PDF p.3: "If quantity differs or payment falls short, open
  an exception, assign the reviewer and block closure."
- **Gaps the sources leave** (decided in "Rules decided for this milestone"): neither file has a screen or status for a
  discrepancy, a quantity tolerance, or who uploads the discharge record. "Mara ... signs and confirms receipt" means
  receipt of the cargo (step 6); Omar confirms the payment (step 8). Who may sign, accept delivery and confirm payment
  in the real pilot is still open question 4 in `decision-log.md`.

## Claude decides
- Table and route names, how files are split inside `app/`, and the exact wording of screens not in the prototype.
- How the contract document is generated (text or PDF) and what it contains beyond the terms listed above.
- How exceptions are stored and shown, and whether the buyer may also upload a proof of payment (view only for Omar).
- How the concurrency test for a replayed receipt runs on PGlite (single connection) and on PostgreSQL.
- How the demo database on my PC is upgraded (migration on start, plus `npm run db:reset` to start over).
Claude lists what it chose in its final message.

## Result
Done. Approved by the owner on 4 December 2026, after the run on the owner's Windows PC.
- Start the app: `cd app`, `npm install`, `npm run db:reset` (or keep the old data: an awarded case gets its contract drafted on the first start), `npm start`, then open http://localhost:3000. `app/SETUP-WINDOWS.md`, section 5c, walks through the nine steps, the short payment and the wrong quantity.
- Files: migration `app/platform/migrations/003_settlement.sql`; service `app/platform/src/services/settlement.ts` (plus changes in `cases.ts`, `rfq.ts`, `authz.ts`, `main.ts`); screens `app/platform/src/views/settlement.ts` and `pages.ts`; routes in `routes/api.ts` and `routes/pages.ts`; sample PDFs `app/samples/DGT-2027-027-discharge-record-FICTIONAL.pdf` and three bank statements; 12 new test files `app/tests/acceptance/m3-*.test.ts` and the helper `_m3.ts`; contract `app/docs/api-contract.md`, section "Milestone 3". The milestone record is in `milestones/m3-settlement/`.
- Proof: 538 tests (287 new, 251 from milestones 1 and 2), 538 passed, 0 failed, on PGlite and again on PostgreSQL 16. One milestone 2 test was changed on purpose (the next action after the award is now "Record the buyer's signature"). Typecheck clean. The checker ran the full path from a fresh clone twice at 1440 × 900 and 390 × 844 (touch); the second run found no problems. On the owner's PC: all nine steps to "Closed", with a 24,500 t discrepancy, a part payment, a replayed receipt refused, closing refused while money was outstanding, and the privacy checks for Ines, Eva, Tom and Sofia.
- Simulated: signatures (typed name, "not legally binding"), payments (evidence only, no money moves through DGT), messages (only `/dev/outbox`), all people, companies, amounts and PDFs (fictional).
- Untested: the automated tests on Windows; choosing a PDF by hand in the PC's browser (attached by script there); the contents of uploaded PDFs are stored but not read or compared with the typed amount.

## What was decided
- The award drafts contract v1 from the selected revision. The buyer may replace an unsigned draft with v2, v3 (with a reason); once anyone signs, the version is fixed. Both signatures must point to the same version, one per side: a database trigger refuses anything else.
- Signatures are simulated: the signer types their full name exactly and ticks a confirmation; the screen says "simulated signature, not legally binding".
- Delivery: the supplier records one or more discharge records (vessel, place, date, quantity, PDF); they add up. The buyer may confirm only when the total equals the contract quantity; otherwise only "Report a discrepancy". The exception opens only when the buyer reports it and is assigned to the operator, who resolves it with a reason and the agreed quantity (at most the total discharged). The buyer then confirms that quantity. No tolerance (open question 11).
- The invoice is issued by seller finance only, number `INV-<case>-01`, amount = accepted quantity × contract price, computed exactly in the database. Issue date proposed as the delivery date, due 30 days later.
- Receipts are evidence only. One receipt per bank reference per receiving company (unique in the database), so a replay, also at the same moment, counts once (409). A receipt over the open balance or in another currency is refused. A short payment opens a "Payment shortfall" exception for the operator, which closes itself when the balance reaches 0.
- Closing needs both signatures on one version, confirmed delivery, an issued invoice, balance 0 and no open exception; otherwise 409 with the missing checks listed. Only the operator closes; a closed case refuses every further change.
- Who sees what: the dossier is shown to the buyer, the operator and the winning seller-side company only. The rival supplier sees "Not selected"; the broker only the introduction; revoked and unrelated accounts nothing (403, as since milestone 1).
- Every change saves status, responsible person, next action, audit entry and outbox message in one transaction, with `expected_version` (409 on a stale page).
- Screens: the case header reads "Ordered quantity" and "Ordered value" (the invoice shows the invoiced amount), and "Value at your price" for seller-side readers.
- An existing milestone 2 database is upgraded on start: awarded cases get contract v1 drafted.
- Fictional data added: discharge record PDF and three bank statement PDFs (full, part 10,000,000, rest 7,750,000).
- Harness deviations: the source reader was run as a general reading helper (its agent type was not available at the start); the checker used Playwright Chromium in the build container, not the built-in pane; on the PC the forms were filled by script and the PDFs attached by script. A draft PR (#5) was opened next to the branch.
