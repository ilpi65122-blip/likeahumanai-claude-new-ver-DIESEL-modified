# Test results: milestone 3, contract, delivery, invoice, payment matching and closure

Date: 4 December 2026. Branch `m3-settlement`. All people, companies, prices and dates are fictional.

## Summary

| Check ("Done when") | Result |
|---|---|
| Every acceptance check of this milestone written as a test and passing | **Yes: 287 new tests, 287 passed, 0 failed, 0 not run** |
| The 251 tests of milestones 1 and 2 still pass | **Yes: 251 passed.** One milestone 2 test changed on purpose (see below) |
| All 538 tests on PGlite (default `npm test`) | **538 passed, 0 failed** |
| All 538 tests on real PostgreSQL 16 (`TEST_DATABASE_URL`, `--no-file-parallelism`) | **538 passed, 0 failed** |
| `npm run typecheck` | Clean |
| Setup from a fresh clone of `m3-settlement` | **Yes, on Linux** (checker, twice): copy `.env.example`, `npm install`, `npm run db:reset`, `npm start` |
| Upgrade of an existing milestone 2 database | **Yes**, in the build container: an awarded case gets contract v1 drafted on start |
| Full path in a browser at 1440 × 900 and 390 × 844 (touch) | **Yes** (checker, two runs; the second found no problems) |
| Full path in the built-in browser on the owner's Windows PC | **Yes**, see below |
| Owner's yes | **Yes, 4 December 2026** |

## Changed earlier test

`m2-transitions-audit.test.ts`: after the award the next action is now "Record the buyer's signature" (milestone 3 drafts the
contract) instead of the milestone 2 placeholder "Sign the contract". The test name and expected text were changed; nothing else.

## Which database each run used

| Run | Database |
|---|---|
| `npm test` (default) | **PGlite**, a fresh in-memory database per test file |
| `TEST_DATABASE_URL=... npx vitest run --no-file-parallelism` | **PostgreSQL 16** server in the build container |
| Checker browser runs | App on **PGlite** in the build container |
| Owner's PC run | App on **PGlite** (`app\.pglite`), after `npm run db:reset` |

The concurrency tests (two receipts with the same bank reference at the same moment, two closes at once) give exactly one
result on both databases; on PGlite the requests are serialized by its single connection, on PostgreSQL they really race.

## Browser checks (separate from the API and database tests)

**Checker** (Playwright Chromium in the build container, two runs from a fresh clone):
- 1440 × 900: all nine steps from "Offer under review" to "Closed" with 25,000 t, part payment USD 10,000,000, the same bank
  reference again (refused, balance unchanged), the rest, close.
- 390 × 844 with touch: the discrepancy path: 24,500 t recorded, Mara can only report a discrepancy, Iris resolves at
  24,500 t, Mara confirms, invoice USD 17,395,000, part payment, replay refused, rest, close.
- Every account: Ines sees only "Not selected"; Eva only the introduction; Tom (revoked) and Sofia (unrelated) get 403 on
  the case, export, every document and the API; wrong-role posts get 403.
- No sideways page scroll at either size; wide tables scroll inside their own box. No page errors.
- Problems found in run 1 and fixed: the footer said "Milestone 2"; the discharge notice said the buyer "can now confirm"
  also when the quantity differs; the case header said "Cargo value" for the ordered value. Run 2: none.

**Owner's Windows PC** (built-in browser pane, `http://localhost:3000`, 4 December 2026, footer "Milestone 3 pilot build"):
- Mara requested the missing specification, Leon sent v2 with the PDF, Mara selected v2 (contract v1 drafted).
- Mara typed her name and clicked "Record buyer signature"; Leon countersigned the same version → Contract signed.
- Leon recorded 24,500 t; Mara saw only "Report a discrepancy" and reported it; Iris resolved at 24,500 t; Mara confirmed →
  Delivery confirmed.
- Omar issued INV-DGT-2027-027-01, 24,500 t × USD 710/t = USD 17,395,000 → Invoice issued.
- Omar recorded USD 10,000,000: balance USD 7,395,000, shortfall exception open. The same reference again: 409, balance
  unchanged. Iris's close by API: 409 "closure_blocked" with both missing checks. The rest, USD 7,395,000 → Payment confirmed,
  balance USD 0. Iris clicked "Close cargo case" → Closed.
- Ines: "Not selected", no North Quay contract, invoice or receipt data; dossier API and all 6 documents 403. Eva: no
  contract, invoice or receipt; export, dossier API and documents 403. Tom and Sofia: case page, API, export and documents 403.
- Phone size (375 × 812): the closed case fits with no sideways scrolling.
- The signature and the close were typed and clicked by hand; the other forms were filled and sent by script, and the PDFs
  were attached by script (the pane cannot choose files on the disk).

## Backed by the database, simulated, untested

**Backed by the database (and tested):** contract versions and their PDF, both signatures on one version (trigger), discharge
records with evidence, delivery acceptance, exceptions with reviewer and resolution, the invoice and its amount (computed in
SQL), receipts unique by bank reference, payment allocations within the balance (trigger), closure checks, case status,
responsible person, next action, version and history, the outbox; signed versions, signatures, discharges, acceptances,
invoices, receipts and allocations can never be changed or deleted (trigger).

**Simulated (labelled in the app):**
- Signatures: a typed name, "simulated signature, not legally binding".
- Payments: receipts are evidence only, "No money moves through DGT".
- Email: never sent; messages appear only in the local preview `/dev/outbox`.
- All people, companies, amounts and PDFs: labelled "Fictional".

**Untested:**
- The automated tests on Windows (they ran on Linux with Node 22).
- Choosing a PDF by hand in the PC's browser.
- Uploaded PDFs are stored but not read: the typed amount is not compared with the bank statement.

## Every milestone 3 test

The 251 tests of milestones 1 and 2 are listed in `milestones/m1-admission/TEST-RESULTS.md` and
`milestones/m2-rfq/TEST-RESULTS.md`; all passed again on both databases. `m2-transitions-audit.test.ts` is repeated here
because one of its tests changed.

### `m2-transitions-audit.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Stale requests change nothing (instruction.md "Working means") the seeded case starts at version 4 (contract "Seeded records") | passed | passed |
| Stale requests change nothing (instruction.md "Working means") a correction request with a stale expected_version (3) is refused (409) and changes nothing | passed | passed |
| Stale requests change nothing (instruction.md "Working means") a selection with a stale expected_version (3) is refused (409) and changes nothing (no award row) | passed | passed |
| Stale requests change nothing (instruction.md "Working means") a withdrawal with a stale expected_version (3) is refused (409) and changes nothing | passed | passed |
| Each state change writes status, audit entry with case version and outbox message (CLAUDE.md "Two-server design") correction (expected_version 4): case version 5, audit entry with reason, prior/new status and version 5, message to Leon | passed | passed |
| Each state change writes status, audit entry with case version and outbox message (CLAUDE.md "Two-server design") the same correction sent again with the now stale version 4 is refused (409) and changes nothing | passed | passed |
| Each state change writes status, audit entry with case version and outbox message (CLAUDE.md "Two-server design") a revision v2 with a stale expected_version (4) while the correction is open is refused (409) and changes nothing | passed | passed |
| Each state change writes status, audit entry with case version and outbox message (CLAUDE.md "Two-server design") revision v2: case version 6, status "Revised offer under review", audit entry with version 6, offer.revised message to Mara | passed | passed |
| Each state change writes status, audit entry with case version and outbox message (CLAUDE.md "Two-server design") selection: case version 7, "Offer selected", next action "Record the buyer's signature" (milestone 3 wording), audit entry version 7, offer.selected and offer.not_selected messages | passed | passed |
| Each state change writes status, audit entry with case version and outbox message (CLAUDE.md "Two-server design") every message from these changes is preview only (contract "Messages") | passed | passed |

### `m3-contract-signatures.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Draft contract v1 is drafted from the selected revision (instruction.md "The contract") contract v1 carries the v2 terms: 25,000 t, USD 710/t, USD 17,750,000, payment 30 days after delivery, a generated document | passed | passed |
| Signature order and validation (instruction.md "Signatures are simulated") seller before buyer: Leon signing first -> 409, no signature stored | passed | passed |
| Signature order and validation (instruction.md "Signatures are simulated") Mara typing another name -> 422, no signature stored | passed | passed |
| Signature order and validation (instruction.md "Signatures are simulated") Mara without ticking the confirmation -> 422, no signature stored | passed | passed |
| Replacing the draft before any signature (instruction.md "The contract") replacing without a reason -> 422 | passed | passed |
| Replacing the draft before any signature (instruction.md "The contract") Mara replaces the draft with a reason -> v2; only the additional clauses change, v1 is kept unchanged | passed | passed |
| Both signatures on the same, current version (CLAUDE.md "Relational model") a buyer signature on the non-current version v1 -> 409 | passed | passed |
| Both signatures on the same, current version (CLAUDE.md "Relational model") Mara signs the current version v2 (name in any case) -> 201, simulated | passed | passed |
| Both signatures on the same, current version (CLAUDE.md "Relational model") a second buyer signature by Mara -> 409, still one buyer signature | passed | passed |
| Both signatures on the same, current version (CLAUDE.md "Relational model") replacing the contract after the first signature -> 409, version stays v2 | passed | passed |
| Both signatures on the same, current version (CLAUDE.md "Relational model") Leon countersigning the old version v1 -> 409 | passed | passed |
| Both signatures on the same, current version (CLAUDE.md "Relational model") Leon countersigns v2 -> both signatures point to contract v2 | passed | passed |
| Both signatures on the same, current version (CLAUDE.md "Relational model") a second seller signature by Leon -> 409, still two signatures | passed | passed |
| Both signatures on the same, current version (CLAUDE.md "Relational model") every signature is labelled "Simulated signature, not legally binding" (CLAUDE.md "Standing instructions") | passed | passed |

### `m3-delivery-discrepancy.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Discharge of 24,500 t against 25,000 t ordered Leon records 24,500 t: status stays "Contract signed"; no exception opens by itself | passed | passed |
| Discharge of 24,500 t against 25,000 t ordered Mara is not offered "Confirm 25,000 t received"; accept is blocked with a reason | passed | passed |
| Discharge of 24,500 t against 25,000 t ordered accepting 24,500 t as it is -> 409 with the reason; nothing changes | passed | passed |
| Discharge of 24,500 t against 25,000 t ordered a discrepancy without a reason -> 422 | passed | passed |
| Discharge of 24,500 t against 25,000 t ordered Mara reports the discrepancy -> a delivery exception opens assigned to Iris; status stays "Contract signed"; responsible Iris | passed | passed |
| Discharge of 24,500 t against 25,000 t ordered a second delivery discrepancy while one is open -> 409 | passed | passed |
| Discharge of 24,500 t against 25,000 t ordered closure stays blocked: Iris closing -> 409 | passed | passed |
| Discharge of 24,500 t against 25,000 t ordered with the exception open, Mara cannot accept and Omar cannot invoice -> 409 | passed | passed |
| Only Iris resolves the delivery exception (instruction.md "Delivery") resolve by mara -> 403 | passed | passed |
| Only Iris resolves the delivery exception (instruction.md "Delivery") resolve by leon -> 403 | passed | passed |
| Only Iris resolves the delivery exception (instruction.md "Delivery") resolve by omar -> 403 | passed | passed |
| Only Iris resolves the delivery exception (instruction.md "Delivery") resolve by ines -> 403 | passed | passed |
| Only Iris resolves the delivery exception (instruction.md "Delivery") resolve by eva -> 403 | passed | passed |
| Only Iris resolves the delivery exception (instruction.md "Delivery") resolve by tom -> 403 | passed | passed |
| Only Iris resolves the delivery exception (instruction.md "Delivery") resolve by sofia -> 403 | passed | passed |
| Only Iris resolves the delivery exception (instruction.md "Delivery") resolve signed out -> 401 | passed | passed |
| Only Iris resolves the delivery exception (instruction.md "Delivery") an agreed quantity above the discharged total (25,000 > 24,500) -> 422 | passed | passed |
| Only Iris resolves the delivery exception (instruction.md "Delivery") an agreed quantity of 0 -> 422 | passed | passed |
| Only Iris resolves the delivery exception (instruction.md "Delivery") a resolution without a reason -> 422 | passed | passed |
| Only Iris resolves the delivery exception (instruction.md "Delivery") Iris resolves with the agreed 24,500 t -> resolved; responsible back to Mara | passed | passed |
| Mara confirms the agreed quantity; the invoice uses it accepting 25,000 t (not the agreed quantity) -> 409 | passed | passed |
| Mara confirms the agreed quantity; the invoice uses it Mara confirms 24,500 t -> "Delivery confirmed", accepted 24,500 t kept apart from 25,000 t ordered | passed | passed |
| Mara confirms the agreed quantity; the invoice uses it Leon cannot add a discharge after acceptance -> 409 | passed | passed |
| Mara confirms the agreed quantity; the invoice uses it Omar invoices 24,500 x USD 710 = USD 17,395,000.00 (exact decimals) | passed | passed |
| Mara confirms the agreed quantity; the invoice uses it a second invoice -> 409 (one per case) | passed | passed |

### `m3-fullpath.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior") starts at "Offer under review" with Mara responsible | passed | passed |
| Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior") step 1: Mara requests the missing specification -> "Correction requested", responsible Leon | passed | passed |
| Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior") step 2: Leon submits v2 with the sample specification PDF -> "Revised offer under review", price unchanged | passed | passed |
| Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior") step 3: Mara selects v2 -> "Offer selected"; contract v1 drafted from v2 (25,000 t x USD 710 = USD 17,750,000); responsible Mara as buyer signatory | passed | passed |
| Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior") step 4: Mara signs for Delta Fuels -> "Buyer signature recorded", responsible Leon as seller signatory; simulated | passed | passed |
| Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior") step 5: Leon countersigns the same contract version -> "Contract signed", responsible Leon to record discharge | passed | passed |
| Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior") Leon records 25,000 t discharge with the evidence PDF: no status change, responsible becomes Mara with "Confirm 25,000 t received" | passed | passed |
| Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior") step 6: Mara accepts 25,000 t -> "Delivery confirmed", responsible Omar (seller finance) | passed | passed |
| Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior") step 7: Omar issues INV-DGT-2027-027-01 for USD 17,750,000.00 (25,000 x 710), North Quay to Delta Fuels -> "Invoice issued" | passed | passed |
| Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior") step 8: Omar matches a USD 17,750,000 receipt -> balance USD 0, "Payment confirmed", responsible Iris | passed | passed |
| Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior") step 9: Iris checks signatures, delivery, zero balance and exceptions and closes -> "Closed" | passed | passed |
| Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior") the closed dossier keeps ordered, discharged and accepted quantities and the receipt apart (CLAUDE.md "Relational model") | passed | passed |
| After "Closed" every write is refused (instruction.md "Closure") Mara replaces the contract -> 409, version unchanged | passed | passed |
| After "Closed" every write is refused (instruction.md "Closure") Mara signs again -> 409, version unchanged | passed | passed |
| After "Closed" every write is refused (instruction.md "Closure") Leon records a discharge -> 409, version unchanged | passed | passed |
| After "Closed" every write is refused (instruction.md "Closure") Mara reports a discrepancy -> 409, version unchanged | passed | passed |
| After "Closed" every write is refused (instruction.md "Closure") Mara accepts delivery again -> 409, version unchanged | passed | passed |
| After "Closed" every write is refused (instruction.md "Closure") Omar issues a second invoice -> 409, version unchanged | passed | passed |
| After "Closed" every write is refused (instruction.md "Closure") Omar records another receipt -> 409, version unchanged | passed | passed |
| After "Closed" every write is refused (instruction.md "Closure") Iris closes again -> 409, version unchanged | passed | passed |
| After "Closed" every write is refused (instruction.md "Closure") Mara still reads the closed dossier and the export names the invoice | passed | passed |

### `m3-immutability.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Immutable settlement records (contract "Records") each table has a row to protect | passed | passed |
| Immutable settlement records (contract "Records") UPDATE on contract_versions is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") DELETE on contract_versions is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") UPDATE on contract_signatures is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") DELETE on contract_signatures is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") UPDATE on discharges is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") DELETE on discharges is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") UPDATE on delivery_acceptances is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") DELETE on delivery_acceptances is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") UPDATE on invoices is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") DELETE on invoices is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") UPDATE on receipts is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") DELETE on receipts is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") UPDATE on payment_allocations is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") DELETE on payment_allocations is refused by the database | passed | passed |
| Immutable settlement records (contract "Records") the API still shows the same signed contract, invoice and receipt afterwards | passed | passed |

### `m3-pages.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Offer selected: buyer signature form at "Offer selected" the case page renders for mara (200, HTML, case id shown) | passed | passed |
| Offer selected: buyer signature form at "Offer selected" the case page renders for leon (200, HTML, case id shown) | passed | passed |
| Offer selected: buyer signature form at "Offer selected" the case page renders for omar (200, HTML, case id shown) | passed | passed |
| Offer selected: buyer signature form at "Offer selected" the case page renders for iris (200, HTML, case id shown) | passed | passed |
| Offer selected: buyer signature form at "Offer selected" the case page renders for ines (200, HTML, case id shown) | passed | passed |
| Offer selected: buyer signature form at "Offer selected" the broker page renders the introduction only (200) | passed | passed |
| Offer selected: buyer signature form Mara's page shows "Record buyer signature" and the simulated-signature label | passed | passed |
| Offer selected: buyer signature form a validation error (wrong typed name) re-shows the page with the message, nothing saved | passed | passed |
| Offer selected: buyer signature form Mara signs through the page form -> 303 back to the case; "Buyer signature recorded" | passed | passed |
| Offer selected: buyer signature form a page form without _csrf is refused (403) | passed | passed |
| Offer selected: buyer signature form Leon's page shows "Record seller signature"; he signs through the form -> 303, "Contract signed" | passed | passed |
| Offer selected: buyer signature form Omar posting the signature page form is refused (403) | passed | passed |
| Contract signed: discharge (multipart) and acceptance forms at "Contract signed" the case page renders for mara (200, HTML, case id shown) | passed | passed |
| Contract signed: discharge (multipart) and acceptance forms at "Contract signed" the case page renders for leon (200, HTML, case id shown) | passed | passed |
| Contract signed: discharge (multipart) and acceptance forms at "Contract signed" the case page renders for omar (200, HTML, case id shown) | passed | passed |
| Contract signed: discharge (multipart) and acceptance forms at "Contract signed" the case page renders for iris (200, HTML, case id shown) | passed | passed |
| Contract signed: discharge (multipart) and acceptance forms at "Contract signed" the case page renders for ines (200, HTML, case id shown) | passed | passed |
| Contract signed: discharge (multipart) and acceptance forms at "Contract signed" the broker page renders the introduction only (200) | passed | passed |
| Contract signed: discharge (multipart) and acceptance forms Leon's page shows "Record discharge"; multipart form with the discharge PDF -> 303, discharge stored | passed | passed |
| Contract signed: discharge (multipart) and acceptance forms Mara's page shows "Confirm 25,000 t received"; she confirms through the form -> 303, "Delivery confirmed" | passed | passed |
| Delivery confirmed and Invoice issued: invoice and receipt forms Omar's page shows "Issue cargo invoice"; a due date before the issue date re-shows the page, nothing saved | passed | passed |
| Delivery confirmed and Invoice issued: invoice and receipt forms Omar issues the invoice through the form -> 303, "Invoice issued", USD 17,750,000 | passed | passed |
| Delivery confirmed and Invoice issued: invoice and receipt forms at "Invoice issued" the case page renders for mara (200, HTML, case id shown) | passed | passed |
| Delivery confirmed and Invoice issued: invoice and receipt forms at "Invoice issued" the case page renders for leon (200, HTML, case id shown) | passed | passed |
| Delivery confirmed and Invoice issued: invoice and receipt forms at "Invoice issued" the case page renders for omar (200, HTML, case id shown) | passed | passed |
| Delivery confirmed and Invoice issued: invoice and receipt forms at "Invoice issued" the case page renders for iris (200, HTML, case id shown) | passed | passed |
| Delivery confirmed and Invoice issued: invoice and receipt forms at "Invoice issued" the case page renders for ines (200, HTML, case id shown) | passed | passed |
| Delivery confirmed and Invoice issued: invoice and receipt forms at "Invoice issued" the broker page renders the introduction only (200) | passed | passed |
| Delivery confirmed and Invoice issued: invoice and receipt forms Mara's page shows the invoice number and the balance with currency | passed | passed |
| Delivery confirmed and Invoice issued: invoice and receipt forms Omar's page shows "Confirm matched payment"; multipart receipt form with the bank statement PDF -> 303, "Payment confirmed" | passed | passed |
| Payment confirmed and Closed: close form Iris's page shows "Close cargo case"; she closes through the form -> 303, "Closed" | passed | passed |
| Payment confirmed and Closed: close form at "Closed" the case page renders for mara (200, HTML, case id shown) | passed | passed |
| Payment confirmed and Closed: close form at "Closed" the case page renders for leon (200, HTML, case id shown) | passed | passed |
| Payment confirmed and Closed: close form at "Closed" the case page renders for omar (200, HTML, case id shown) | passed | passed |
| Payment confirmed and Closed: close form at "Closed" the case page renders for iris (200, HTML, case id shown) | passed | passed |
| Payment confirmed and Closed: close form at "Closed" the case page renders for ines (200, HTML, case id shown) | passed | passed |
| Payment confirmed and Closed: close form at "Closed" the broker page renders the introduction only (200) | passed | passed |
| Payment confirmed and Closed: close form after closing, a page form write is refused and the status stays "Closed" | passed | passed |
| Payment confirmed and Closed: close form Tom (revoked) and Sofia (unrelated) get 403 on the case page; signed out is redirected to /signin | passed | passed |

### `m3-partial-payment.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Partial payment blocks closure (CLAUDE.md "MVP build order" step 3) a USD 10,000,000 receipt leaves USD 7,750,000 open; status stays "Invoice issued" | passed | passed |
| Partial payment blocks closure (CLAUDE.md "MVP build order" step 3) a payment_shortfall exception is open and assigned to Iris Chen | passed | passed |
| Partial payment blocks closure (CLAUDE.md "MVP build order" step 3) closing is refused with 409 closure_blocked naming the open balance and the open exception | passed | passed |
| Partial payment blocks closure (CLAUDE.md "MVP build order" step 3) the closure checks show balance and exceptions failing | passed | passed |
| Partial payment blocks closure (CLAUDE.md "MVP build order" step 3) Iris cannot resolve the payment shortfall by hand -> 409; it stays open | passed | passed |
| A replayed receipt cannot count twice (CLAUDE.md "MVP build order" step 3) the same bank reference again -> 409 duplicate_receipt, balance unchanged, no new receipt or allocation | passed | passed |
| Receipts the invoice cannot take are refused (instruction.md "Payment matching") a receipt larger than the open balance (USD 8,000,000 > 7,750,000) -> 422, nothing recorded | passed | passed |
| Receipts the invoice cannot take are refused (instruction.md "Payment matching") a receipt in another currency (EUR) -> 422, nothing recorded | passed | passed |
| Receipts the invoice cannot take are refused (instruction.md "Payment matching") the refused receipts stored nothing: only NQ-BANK-2027-0409-002 is on record | passed | passed |
| The rest settles the invoice and unblocks closure USD 7,750,000 more (reference NQ-BANK-2027-0410-010, refused before) -> balance 0, "Payment confirmed" | passed | passed |
| The rest settles the invoice and unblocks closure the shortfall exception resolved automatically with a note | passed | passed |
| The rest settles the invoice and unblocks closure Iris now closes -> "Closed" | passed | passed |

### `m3-permissions.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Buyer signature: Omar (seller finance) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Buyer signature: Iris (operator) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Buyer signature: Ines (rival supplier, Saltmarsh) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Buyer signature: Eva (broker) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Buyer signature: Tom (revoked member) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Buyer signature: Sofia (unrelated company) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Buyer signature: signed out -> 401, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Replace the draft contract: Leon (winning supplier) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Replace the draft contract: Omar (seller finance) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Replace the draft contract: Iris (operator) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Replace the draft contract: Ines (rival supplier, Saltmarsh) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Replace the draft contract: Eva (broker) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Replace the draft contract: Tom (revoked member) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Replace the draft contract: Sofia (unrelated company) -> 403, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Replace the draft contract: signed out -> 401, nothing changes | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Dossier read: Mara (buyer) -> 200 | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Dossier read: Leon (winning supplier) -> 200 | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Dossier read: Omar (seller finance) -> 200 | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Dossier read: Iris (operator) -> 200 | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Dossier read: Ines (rival supplier, Saltmarsh) -> 403 | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Dossier read: Eva (broker) -> 403 | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Dossier read: Tom (revoked member) -> 403 | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Dossier read: Sofia (unrelated company) -> 403 | passed | passed |
| At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft Dossier read: signed out -> 401 | passed | passed |
| At "Buyer signature recorded": only Leon (winning supplier) signs for the seller Seller signature: Omar (seller finance) -> 403, nothing changes | passed | passed |
| At "Buyer signature recorded": only Leon (winning supplier) signs for the seller Seller signature: Iris (operator) -> 403, nothing changes | passed | passed |
| At "Buyer signature recorded": only Leon (winning supplier) signs for the seller Seller signature: Ines (rival supplier, Saltmarsh) -> 403, nothing changes | passed | passed |
| At "Buyer signature recorded": only Leon (winning supplier) signs for the seller Seller signature: Eva (broker) -> 403, nothing changes | passed | passed |
| At "Buyer signature recorded": only Leon (winning supplier) signs for the seller Seller signature: Tom (revoked member) -> 403, nothing changes | passed | passed |
| At "Buyer signature recorded": only Leon (winning supplier) signs for the seller Seller signature: Sofia (unrelated company) -> 403, nothing changes | passed | passed |
| At "Buyer signature recorded": only Leon (winning supplier) signs for the seller Seller signature: signed out -> 401, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy Record discharge: Mara (buyer) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy Record discharge: Omar (seller finance) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy Record discharge: Iris (operator) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy Record discharge: Ines (rival supplier, Saltmarsh) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy Record discharge: Eva (broker) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy Record discharge: Tom (revoked member) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy Record discharge: Sofia (unrelated company) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy Record discharge: signed out -> 401, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Accept delivery: Leon (winning supplier) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Accept delivery: Omar (seller finance) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Accept delivery: Iris (operator) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Accept delivery: Ines (rival supplier, Saltmarsh) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Accept delivery: Eva (broker) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Accept delivery: Tom (revoked member) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Accept delivery: Sofia (unrelated company) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Accept delivery: signed out -> 401, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Report a discrepancy: Leon (winning supplier) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Report a discrepancy: Omar (seller finance) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Report a discrepancy: Iris (operator) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Report a discrepancy: Ines (rival supplier, Saltmarsh) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Report a discrepancy: Eva (broker) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Report a discrepancy: Tom (revoked member) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Report a discrepancy: Sofia (unrelated company) -> 403, nothing changes | passed | passed |
| At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy after Leon records 25,000 t Report a discrepancy: signed out -> 401, nothing changes | passed | passed |
| At "Delivery confirmed": only Omar (winning seller finance) issues the invoice Issue cargo invoice: Leon (winning supplier) -> 403, nothing changes | passed | passed |
| At "Delivery confirmed": only Omar (winning seller finance) issues the invoice Issue cargo invoice: Mara (buyer) -> 403, nothing changes | passed | passed |
| At "Delivery confirmed": only Omar (winning seller finance) issues the invoice Issue cargo invoice: Iris (operator) -> 403, nothing changes | passed | passed |
| At "Delivery confirmed": only Omar (winning seller finance) issues the invoice Issue cargo invoice: Ines (rival supplier, Saltmarsh) -> 403, nothing changes | passed | passed |
| At "Delivery confirmed": only Omar (winning seller finance) issues the invoice Issue cargo invoice: Eva (broker) -> 403, nothing changes | passed | passed |
| At "Delivery confirmed": only Omar (winning seller finance) issues the invoice Issue cargo invoice: Tom (revoked member) -> 403, nothing changes | passed | passed |
| At "Delivery confirmed": only Omar (winning seller finance) issues the invoice Issue cargo invoice: Sofia (unrelated company) -> 403, nothing changes | passed | passed |
| At "Delivery confirmed": only Omar (winning seller finance) issues the invoice Issue cargo invoice: signed out -> 401, nothing changes | passed | passed |
| At "Invoice issued": only Omar records receipts; only Iris closes Record receipt: Mara (buyer) -> 403, nothing changes | passed | passed |
| At "Invoice issued": only Omar records receipts; only Iris closes Record receipt: Leon (winning supplier) -> 403, nothing changes | passed | passed |
| At "Invoice issued": only Omar records receipts; only Iris closes Record receipt: Iris (operator) -> 403, nothing changes | passed | passed |
| At "Invoice issued": only Omar records receipts; only Iris closes Record receipt: Ines (rival supplier, Saltmarsh) -> 403, nothing changes | passed | passed |
| At "Invoice issued": only Omar records receipts; only Iris closes Record receipt: Eva (broker) -> 403, nothing changes | passed | passed |
| At "Invoice issued": only Omar records receipts; only Iris closes Record receipt: Tom (revoked member) -> 403, nothing changes | passed | passed |
| At "Invoice issued": only Omar records receipts; only Iris closes Record receipt: Sofia (unrelated company) -> 403, nothing changes | passed | passed |
| At "Invoice issued": only Omar records receipts; only Iris closes Record receipt: signed out -> 401, nothing changes | passed | passed |
| At "Invoice issued": only Omar records receipts; only Iris closes the refused receipts stored nothing: no receipt, balance still USD 17,750,000 | passed | passed |
| At "Payment confirmed": only Iris (operator) closes Close cargo case: Mara (buyer) -> 403, nothing changes | passed | passed |
| At "Payment confirmed": only Iris (operator) closes Close cargo case: Leon (winning supplier) -> 403, nothing changes | passed | passed |
| At "Payment confirmed": only Iris (operator) closes Close cargo case: Omar (seller finance) -> 403, nothing changes | passed | passed |
| At "Payment confirmed": only Iris (operator) closes Close cargo case: Ines (rival supplier, Saltmarsh) -> 403, nothing changes | passed | passed |
| At "Payment confirmed": only Iris (operator) closes Close cargo case: Eva (broker) -> 403, nothing changes | passed | passed |
| At "Payment confirmed": only Iris (operator) closes Close cargo case: Tom (revoked member) -> 403, nothing changes | passed | passed |
| At "Payment confirmed": only Iris (operator) closes Close cargo case: Sofia (unrelated company) -> 403, nothing changes | passed | passed |
| At "Payment confirmed": only Iris (operator) closes Close cargo case: signed out -> 401, nothing changes | passed | passed |
| At "Payment confirmed": only Iris (operator) closes Iris closes -> 200 "Closed" | passed | passed |
| A write without the CSRF token is refused (contract "Conventions") Mara accepting delivery with a wrong x-csrf-token -> 403 | passed | passed |

### `m3-persistence.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Reload after each settlement step (a new server on the same database) server 1: steps 1-3 (correction, v2, award of v2) | passed | passed |
| Reload after each settlement step (a new server on the same database) after restart: "Offer selected" with contract v1 (USD 17,750,000); then Mara signs | passed | passed |
| Reload after each settlement step (a new server on the same database) after restart: "Buyer signature recorded", responsible Leon; then Leon countersigns | passed | passed |
| Reload after each settlement step (a new server on the same database) after restart: "Contract signed", both signatures on one version; then Leon records the discharge | passed | passed |
| Reload after each settlement step (a new server on the same database) after restart: discharge of 25,000 t and its evidence PDF are kept; then Mara confirms delivery | passed | passed |
| Reload after each settlement step (a new server on the same database) after restart: "Delivery confirmed"; then Omar issues the invoice | passed | passed |
| Reload after each settlement step (a new server on the same database) after restart: "Invoice issued", USD 17,750,000 open; then a part payment of USD 10,000,000 | passed | passed |
| Reload after each settlement step (a new server on the same database) after restart: USD 7,750,000 open with the shortfall exception; the replayed reference is still refused; then the rest is paid | passed | passed |
| Reload after each settlement step (a new server on the same database) after restart: "Payment confirmed", balance 0; then Iris closes | passed | passed |
| Reload after each settlement step (a new server on the same database) after restart: "Closed" and still read only (a write -> 409) | passed | passed |

### `m3-replay-concurrency.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Concurrent replay of one receipt (Promise.all) two simultaneous USD 10,000,000 receipts with reference NQ-BANK-2027-0409-005 -> exactly one 201 and one 409 duplicate_receipt | passed | passed |
| Concurrent replay of one receipt (Promise.all) exactly one receipt row and one allocation row exist; balance USD 7,750,000 | passed | passed |
| Concurrent replay of one receipt (Promise.all) exactly one payment_shortfall exception is open | passed | passed |
| Concurrent replay of one receipt (Promise.all) a third, sequential replay of the same reference -> 409 duplicate_receipt, balance unchanged | passed | passed |

### `m3-rival-privacy.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" the four dossier documents exist and Mara can download each | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" GET /cases/:id: status "Not selected", dossier null, no contract, invoice, balance or receipt values | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" GET /cases/:id/dossier -> 403 | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" direct link to the contract document (API) -> 403 | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" direct link to the contract document (page path) -> 403 | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" direct link to the discharge document (API) -> 403 | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" direct link to the discharge document (page path) -> 403 | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" direct link to the invoice document (API) -> 403 | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" direct link to the invoice document (page path) -> 403 | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" direct link to the receipt document (API) -> 403 | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" direct link to the receipt document (page path) -> 403 | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" her documents list names none of the dossier documents | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" her history has no milestone 3 entries (nothing after the award version) | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" her CSV export has no contract, signature, invoice, receipt, balance or exception rows | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" GET /cases: no balance, no open exceptions, no action for her | passed | passed |
| Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected" the case page shows none of the invoice, balance or receipt values | passed | passed |
| Eva (broker) still sees only the introduction GET /cases/:id -> introduction scope, no dossier or amounts | passed | passed |
| Eva (broker) still sees only the introduction GET /cases/:id/dossier -> 403 | passed | passed |
| Eva (broker) still sees only the introduction export -> 403 | passed | passed |
| Eva (broker) still sees only the introduction invoice document by direct link -> 403 | passed | passed |
| Eva (broker) still sees only the introduction receipt document by direct link -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing tom: GET /cases/:id -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing tom: GET /cases/:id/dossier -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing tom: export -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing tom: contract document by direct link -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing tom: discharge document by direct link -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing tom: invoice document by direct link -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing tom: receipt document by direct link -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing tom: case page -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing sofia: GET /cases/:id -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing sofia: GET /cases/:id/dossier -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing sofia: export -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing sofia: contract document by direct link -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing sofia: discharge document by direct link -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing sofia: invoice document by direct link -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing sofia: receipt document by direct link -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing sofia: case page -> 403 | passed | passed |
| Tom (revoked) and Sofia (unrelated) see nothing signed out: dossier -> 401, invoice document -> 401 | passed | passed |
| The winning side and the operator do see the dossier documents leon: invoice and receipt documents -> 200 PDF | passed | passed |
| The winning side and the operator do see the dossier documents omar: invoice and receipt documents -> 200 PDF | passed | passed |
| The winning side and the operator do see the dossier documents iris: invoice and receipt documents -> 200 PDF | passed | passed |

### `m3-smoke.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| smoke runs the nine steps | passed | passed |

### `m3-transitions-audit.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Replacing the draft contract is audited and announced (contract "Messages": contract.replaced) stale expected_version on replace -> 409, nothing changes | passed | passed |
| Replacing the draft contract is audited and announced (contract "Messages": contract.replaced) replace with the current expected_version -> 201; version +1, audit entry with the reason, contract.replaced in the preview | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together buyer signature with a typed name that is not the signer -> 422 and nothing changes | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together buyer signature: stale expected_version -> 409 and nothing changes | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together buyer signature by Mara Vale: -> "Buyer signature recorded", responsible "Seller signatory · Leon Hart · North Quay", audit entry and contract.buyer_signed message (preview_only) | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together seller signature with no confirmation ticked -> 422 and nothing changes | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together seller signature: stale expected_version -> 409 and nothing changes | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together seller signature by Leon Hart: -> "Contract signed", responsible "Supplier · Leon Hart · North Quay", audit entry and contract.signed message (preview_only) | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together discharge record (no status change) with an evidence file that is not a PDF -> 422 and nothing changes | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together discharge record (no status change): stale expected_version -> 409 and nothing changes | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together discharge record (no status change) by Leon Hart: -> "Contract signed", responsible "Buyer · Mara Vale · Delta Fuels", audit entry and delivery.discharge_recorded message (preview_only) | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together delivery acceptance: stale expected_version -> 409 and nothing changes | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together delivery acceptance by Mara Vale: -> "Delivery confirmed", responsible "Seller finance · Omar Reed · North Quay", audit entry and delivery.confirmed message (preview_only) | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together invoice with a due date before the issue date -> 422 and nothing changes | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together invoice: stale expected_version -> 409 and nothing changes | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together invoice by Omar Reed: -> "Invoice issued", responsible "Seller finance · Omar Reed · North Quay", audit entry and invoice.issued message (preview_only) | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together matched receipt with an amount of 0 -> 422 and nothing changes | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together matched receipt: stale expected_version -> 409 and nothing changes | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together matched receipt by Omar Reed: -> "Payment confirmed", responsible "Platform operator · Iris Chen · DGT", audit entry and payment.confirmed message (preview_only) | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together closure: stale expected_version -> 409 and nothing changes | passed | passed |
| Each step: status, responsible, next action, audit and outbox move together closure by Iris Chen: -> "Closed", responsible "Platform operator · Iris Chen · DGT", audit entry and case.closed message (preview_only) | passed | passed |
| Messages stay local (instruction.md "Not allowed yet") every outbox message of the case is preview_only and /health reports live messaging and payments off | passed | passed |
