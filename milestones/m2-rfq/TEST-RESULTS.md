# Test results: milestone 2, private RFQs, offers, corrections and award

Date: 4 December 2026. Branch `m2-rfq`. All people, companies, prices and dates are fictional.

## Summary

| Check ("Done when") | Result |
|---|---|
| Every acceptance check of this milestone written as a test and passing | **Yes: 154 new tests, 154 passed, 0 failed, 0 not run** |
| The 97 milestone 1 tests still pass (none changed) | **Yes: 97 passed** |
| All 251 tests on PGlite (default `npm test`) | **251 passed, 0 failed** |
| All 251 tests on real PostgreSQL 16 (`TEST_DATABASE_URL`) | **251 passed, 0 failed** |
| `npm run typecheck` | Clean |
| Setup from a fresh GitHub clone of `m2-rfq` | **Yes, on Linux**: clone, `npm install` (lock file unchanged), copy `.env.example`, `npm start`; Mara signs in and sees both offers |
| Upgrade of an existing milestone 1 database | **Yes**, in the build container and **on the owner's Windows PC** (the start adds the milestone 2 sample records) |
| Full path in a browser at 1440 × 900 and 390 × 844 (touch) | **Yes** (checker, two runs; the second found no problems) |
| Full path in the built-in browser on the owner's Windows PC | **Yes**, see below |
| Owner's yes | **Yes, 4 December 2026** |

## Which database each run used

| Run | Database |
|---|---|
| `npm test` (default) | **PGlite**, a fresh in-memory database per test file |
| `TEST_DATABASE_URL=... npm test` | **PostgreSQL 16** server in the build container |
| Checker browser runs | App on **PGlite** in the build container |
| Owner's PC run | App on **PGlite** (`app\.pglite`), upgraded from the milestone 1 demo data |

## Browser checks (separate from the API and database tests)

**Checker** (Playwright Chromium in the build container, 1440 × 900 and 390 × 844 with touch):
- Path: Mara compares North Quay v1 ($710/t, sheet missing, cannot be selected) with Saltmarsh v1 ($724/t) → requests the
  missing specification (Correction requested, Leon responsible) → Leon submits v2 with the sample PDF (Revised offer under
  review, v1 kept) → Mara selects v2 (Offer selected, $17,750,000) → Ines sees only "Not selected".
- New request: Mara opens DGT-2027-028 from the trade desk, invites Sofia Park, Sofia submits v1, Mara sees it; a withdrawal
  as Ines is shown to Mara as withdrawn.
- Every account opened: Omar (read only), Eva (introduction only), Tom (revoked) and Sofia (unrelated) get 403 on the case,
  Iris sees offers but no decision buttons. Leon gets 403 on Saltmarsh's offer, Ines on North Quay's.
- No sideways scrolling, no server errors and no broken images on any page at either size, signed out and signed in.
- Problem found in run 1 and fixed: the offer form overflowed a phone screen by 9 px (dates and file field). Run 2: none.

**Owner's Windows PC** (built-in browser pane, `http://localhost:3000`, 4 December 2026):
- Mara requested the missing specification → **Correction requested**, Leon responsible.
- Leon saw only North Quay's offer and the reason, no Saltmarsh name or price; his direct links to Saltmarsh's offer and
  specification sheet answered **403**. He submitted v2 with the sample PDF → **Revised offer under review**, v1 kept.
- Mara selected North Quay v2 → **Offer selected**, award locked to v2, $710/t, $17,750,000; Saltmarsh "Not selected";
  history shows each step with actor and time.
- Ines saw "Not selected" and nothing about North Quay; North Quay's offer by direct link answered **403**.
- Phone size (375 × 812): the case page fits with no sideways scrolling.
- The built-in browser cannot choose a local file, so the PDF was attached to the real file field by script and the real
  submit button was clicked. Choosing the file by hand was not tried on the PC.

## Backed by the database, simulated, untested

**Backed by the database (and tested):** RFQs, supplier invitations, offers and every revision (never changed or deleted:
a database trigger refuses it), correction requests with reason, withdrawals, the one award per request (unique in the
database, so two selections at the same moment give one award and one 409), uploaded specification sheets and offer
documents, case status, responsible person, next action, version and history, and the outbox of messages that would be sent.

**Simulated (labelled in the app):**
- Email: never sent. Messages appear only in the local message preview `/dev/outbox`.
- All prices, companies and documents, including the sample specification sheet PDF: labelled "Fictional".
- "Sign the contract": the next action after the award, labelled as milestone 3.

**Untested:**
- The automated tests on Windows (they ran on Linux with Node 22).
- A real email client; real PDFs from a supplier (only the generated sample PDF).

## Fictional test data added for these tests (not in the sources)

- Saltmarsh Energy (Ines Duarte, `ines.duarte@saltmarsh.example`), a rival supplier invited to DGT-2027-027 with v1 at USD
  724/t, valid until 20 January 2027, with a specification sheet.
- Request deadline 15 January 2027; North Quay v1 valid until 31 January 2027.
- Offers created by the tests, such as Sofia Park's offer on DGT-2027-028.

## Every milestone 2 test

The 97 milestone 1 tests are listed in `milestones/m1-admission/TEST-RESULTS.md`; all passed again on both databases.

### `m2-correction-revision.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1) a correction request without a reason is refused (422) | passed | passed |
| Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1) a correction request with a too short reason is refused (422) | passed | passed |
| Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1) Leon Hart (supplier) cannot request a correction (403) | passed | passed |
| Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1) Iris Chen (operator) cannot request a correction (403) | passed | passed |
| Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1) Omar Reed (seller finance) cannot request a correction (403) | passed | passed |
| Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1) Ines Duarte (rival supplier) cannot request a correction on North Quay's offer (403) | passed | passed |
| Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1) the refused attempts changed nothing: case still "Offer under review", offer under_review | passed | passed |
| Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1) Mara requests the missing specification on v1: case "Correction requested", responsible Leon Hart | passed | passed |
| Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1) v1 is kept unchanged and carries the correction reason | passed | passed |
| Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1) Leon sees "Correction requested", himself responsible, next action "Submit revised offer" with the reason | passed | passed |
| Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1) a second correction request on the returned v1 is refused (409) | passed | passed |
| Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1) Ines (rival) does not see the correction, its reason or Leon as responsible | passed | passed |
| Step 2: Leon submits v2 with the sample specification PDF (CLAUDE.md step 2) a non-PDF specification file is refused (422) and no revision is added | passed | passed |
| Step 2: Leon submits v2 with the sample specification PDF (CLAUDE.md step 2) a revision with price 0 is refused (422) | passed | passed |
| Step 2: Leon submits v2 with the sample specification PDF (CLAUDE.md step 2) a revision whose validity is already in the past is refused (422) | passed | passed |
| Step 2: Leon submits v2 with the sample specification PDF (CLAUDE.md step 2) Leon submits v2 with the sample PDF, price and dates unchanged: 201, revision 2, under_review | passed | passed |
| Step 2: Leon submits v2 with the sample specification PDF (CLAUDE.md step 2) the case is now "Revised offer under review" for Mara | passed | passed |
| Step 2: Leon submits v2 with the sample specification PDF (CLAUDE.md step 2) v1 is still there unchanged and v2 is a separate revision with the same price, validity and delivery basis | passed | passed |
| Step 2: Leon submits v2 with the sample specification PDF (CLAUDE.md step 2) v2 keeps its own specification document, downloadable by Mara and Leon as a PDF | passed | passed |
| Step 2: Leon submits v2 with the sample specification PDF (CLAUDE.md step 2) Ines (rival) cannot download v2's specification document (403) | passed | passed |
| Step 2: Leon submits v2 with the sample specification PDF (CLAUDE.md step 2) a further revision while v2 is under review is refused (409) | passed | passed |
| Step 2: Leon submits v2 with the sample specification PDF (CLAUDE.md step 2) Leon now sees "Revised offer under review", waiting for the buyer | passed | passed |

### `m2-immutability.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| The database refuses UPDATE and DELETE (Relational model: immutable revisions) offer_revisions holds v1 and v2 of North Quay as separate rows | passed | passed |
| The database refuses UPDATE and DELETE (Relational model: immutable revisions) UPDATE on offer_revisions is refused by the database | passed | passed |
| The database refuses UPDATE and DELETE (Relational model: immutable revisions) DELETE on offer_revisions is refused by the database | passed | passed |
| The database refuses UPDATE and DELETE (Relational model: immutable revisions) UPDATE on correction_requests is refused by the database | passed | passed |
| The database refuses UPDATE and DELETE (Relational model: immutable revisions) DELETE on correction_requests is refused by the database | passed | passed |
| The database refuses UPDATE and DELETE (Relational model: immutable revisions) UPDATE on awards is refused by the database | passed | passed |
| The database refuses UPDATE and DELETE (Relational model: immutable revisions) DELETE on awards is refused by the database | passed | passed |
| The database refuses UPDATE and DELETE (Relational model: immutable revisions) UPDATE on documents is refused by the database | passed | passed |
| The database refuses UPDATE and DELETE (Relational model: immutable revisions) DELETE on documents is refused by the database | passed | passed |
| The database refuses UPDATE and DELETE (Relational model: immutable revisions) UPDATE of the returned v1 price is refused (the returned offer is never overwritten) | passed | passed |
| The database refuses UPDATE and DELETE (Relational model: immutable revisions) DELETE of the seeded offer document doc_offer_v1 is refused | passed | passed |
| The database refuses UPDATE and DELETE (Relational model: immutable revisions) a second award row for the same case is refused by the database (uniqueness) | passed | passed |

### `m2-pages.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| HTML case page (instruction.md "Design") for Mara the case page shows "Request missing specification" and the comparison of both offers | passed | passed |
| HTML case page (instruction.md "Design") for Ines (rival supplier) the case page does not contain "North Quay" or "710" | passed | passed |
| HTML case page (instruction.md "Design") Ines opening North Quay's offer page by direct link is refused (403) | passed | passed |
| Multipart page form: Submit revised offer (contract "Pages", "Revision fields") Leon posts v2 through the multipart page form with _csrf and the sample PDF: redirect back to the case, v2 stored with its sheet | passed | passed |
| Multipart page form: Submit revised offer (contract "Pages", "Revision fields") the same multipart page form without _csrf is refused (403) and adds no revision | passed | passed |
| Multipart page form: Submit revised offer (contract "Pages", "Revision fields") signed out, the case page redirects to /signin (303) | passed | passed |

### `m2-persistence.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Data survives a restart (reload after correction) a correction on v1 is read back by a new server: status, responsible Leon, v1 with its reason, audit entry; then v2 and the award survive a second restart | passed | passed |

### `m2-rfq-invitations.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Creating a private RFQ opens a new case (instruction.md "A new RFQ opens a new case") Mara creates an RFQ: new case DGT-2027-028, status "Request issued", version 1, Mara as buyer | passed | passed |
| Creating a private RFQ opens a new case (instruction.md "A new RFQ opens a new case") Omar Reed (member without rfq.create) cannot create an RFQ (403) | passed | passed |
| Creating a private RFQ opens a new case (instruction.md "A new RFQ opens a new case") Tom Ash (revoked member) cannot create an RFQ (403) | passed | passed |
| Creating a private RFQ opens a new case (instruction.md "A new RFQ opens a new case") Iris Chen (operator) cannot create an RFQ (403) | passed | passed |
| Creating a private RFQ opens a new case (instruction.md "A new RFQ opens a new case") a signed-out request cannot create an RFQ (401) | passed | passed |
| Creating a private RFQ opens a new case (instruction.md "A new RFQ opens a new case") an RFQ with quantity 0 is refused (422) | passed | passed |
| Creating a private RFQ opens a new case (instruction.md "A new RFQ opens a new case") an RFQ with a too short product is refused (422) | passed | passed |
| Creating a private RFQ opens a new case (instruction.md "A new RFQ opens a new case") an RFQ whose reply deadline is after the delivery window start is refused (422) | passed | passed |
| Creating a private RFQ opens a new case (instruction.md "A new RFQ opens a new case") an RFQ whose reply deadline is in the past is refused (422) | passed | passed |
| Creating a private RFQ opens a new case (instruction.md "A new RFQ opens a new case") an RFQ with a malformed date is refused (422) | passed | passed |
| Creating a private RFQ opens a new case (instruction.md "A new RFQ opens a new case") refused RFQs open no case: the next valid RFQ gets DGT-2027-029 | passed | passed |
| Only invited companies may quote (instruction.md "Inviting a supplier"; PDF p.5) before an invitation Leon Hart (North Quay) cannot open the new case (403) | passed | passed |
| Only invited companies may quote (instruction.md "Inviting a supplier"; PDF p.5) the invitation directory lists approved companies other than Delta Fuels, without emails | passed | passed |
| Only invited companies may quote (instruction.md "Inviting a supplier"; PDF p.5) Mara invites North Quay by naming Leon Hart (201); Leon then sees the RFQ | passed | passed |
| Only invited companies may quote (instruction.md "Inviting a supplier"; PDF p.5) inviting North Quay a second time is refused (409) | passed | passed |
| Only invited companies may quote (instruction.md "Inviting a supplier"; PDF p.5) Mara cannot invite her own company Delta Fuels (422) | passed | passed |
| Only invited companies may quote (instruction.md "Inviting a supplier"; PDF p.5) Leon Hart (supplier) cannot invite another company (403) | passed | passed |
| Only invited companies may quote (instruction.md "Inviting a supplier"; PDF p.5) Ines Duarte (Saltmarsh Energy, not invited) cannot submit an offer on the new case (403) | passed | passed |
| Only invited companies may quote (instruction.md "Inviting a supplier"; PDF p.5) Leon Hart (invited) submits North Quay's offer: 201, revision 1, under_review | passed | passed |
| Only invited companies may quote (instruction.md "Inviting a supplier"; PDF p.5) North Quay cannot open a second offer on the same RFQ (409) | passed | passed |
| Only invited companies may quote (instruction.md "Inviting a supplier"; PDF p.5) Omar Reed (seller finance) cannot submit an offer on the new case (403) | passed | passed |

### `m2-rival-privacy.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay GET /cases/:id for Ines shows only Saltmarsh's offer and nothing of North Quay (no company, 710, offer, revisions, documents, history, parties) | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay GET /cases/:id for Leon shows only North Quay's offer and nothing of Saltmarsh (no company, 724, offer, documents, history, parties) | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay a supplier does not get the RFQ invitation list (Ines sees no other invited company) | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay GET /cases for Ines does not show North Quay or 710 | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay GET /cases for Leon does not show Saltmarsh or 724 | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay export.csv for Ines does not show North Quay or 710 | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay export.csv for Leon does not show Saltmarsh or 724 | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay Ines opening North Quay's offer by direct link is refused (403) | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay Leon opening Saltmarsh's offer by direct link is refused (403) | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay each supplier can open its own offer by direct link (200) | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay Ines downloading North Quay's offer v1 document is refused (403) | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay Ines downloading North Quay's v2 specification sheet is refused (403) | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay Leon downloading Saltmarsh's specification sheet is refused (403) | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay Leon downloading Saltmarsh's offer document is refused (403) | passed | passed |
| Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay both invited suppliers may still download the RFQ document (200) | passed | passed |
| Cross-company writes are refused (CLAUDE.md "MVP build order": cross-company reads and writes) Ines cannot withdraw North Quay's offer (403) | passed | passed |
| Cross-company writes are refused (CLAUDE.md "MVP build order": cross-company reads and writes) Leon cannot withdraw Saltmarsh's offer (403) | passed | passed |
| Cross-company writes are refused (CLAUDE.md "MVP build order": cross-company reads and writes) Ines cannot submit a revision of North Quay's offer (403) | passed | passed |
| Cross-company writes are refused (CLAUDE.md "MVP build order": cross-company reads and writes) Leon cannot submit a revision of Saltmarsh's offer (403) | passed | passed |
| Cross-company writes are refused (CLAUDE.md "MVP build order": cross-company reads and writes) both offers are unchanged after the refused cross-company writes | passed | passed |
| Omar Reed (North Quay seller finance): views his company's offer only (instruction.md "Working means") Omar sees North Quay's offer by direct link (200) and in the case | passed | passed |
| Omar Reed (North Quay seller finance): views his company's offer only (instruction.md "Working means") Omar cannot see Saltmarsh's offer by direct link (403) | passed | passed |
| Omar Reed (North Quay seller finance): views his company's offer only (instruction.md "Working means") Omar cannot submit a revision of North Quay's offer (403) | passed | passed |
| Omar Reed (North Quay seller finance): views his company's offer only (instruction.md "Working means") Omar cannot submit a new offer (403) | passed | passed |
| Omar Reed (North Quay seller finance): views his company's offer only (instruction.md "Working means") Omar cannot withdraw North Quay's offer (403) | passed | passed |
| Omar Reed (North Quay seller finance): views his company's offer only (instruction.md "Working means") Omar cannot select an offer (403) | passed | passed |
| Eva Noor (broker, introduction only) sees no offers GET /cases/:id for Eva contains no offer, price or revision | passed | passed |
| Eva Noor (broker, introduction only) sees no offers Eva opening North Quay's offer by direct link is refused (403) | passed | passed |
| Eva Noor (broker, introduction only) sees no offers Eva downloading North Quay's v2 specification sheet is refused (403) | passed | passed |
| Eva Noor (broker, introduction only) sees no offers Eva cannot select an offer (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Tom Ash (revoked) reading the case is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Tom Ash (revoked) reading North Quay's offer is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Tom Ash (revoked) reading Saltmarsh's offer is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Tom Ash (revoked) reading the v2 specification sheet is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Tom Ash (revoked) reading the export is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Tom Ash (revoked) reading the RFQ directory is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Tom Ash (revoked) requesting a correction is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Tom Ash (revoked) selecting an offer is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Tom Ash (revoked) submitting an offer is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Tom Ash (revoked) withdrawing an offer is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Sofia Park (unrelated) reading the case is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Sofia Park (unrelated) reading North Quay's offer is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Sofia Park (unrelated) reading Saltmarsh's offer is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Sofia Park (unrelated) reading the v2 specification sheet is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Sofia Park (unrelated) reading the export is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Sofia Park (unrelated) reading the RFQ directory is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Sofia Park (unrelated) requesting a correction is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Sofia Park (unrelated) selecting an offer is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Sofia Park (unrelated) submitting an offer is refused (403) | passed | passed |
| Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions") Sofia Park (unrelated) withdrawing an offer is refused (403) | passed | passed |
| Signed out requests get 401 (contract "Conventions") signed out: GET an offer -> 401 | passed | passed |
| Signed out requests get 401 (contract "Conventions") signed out: GET the case -> 401 | passed | passed |
| Signed out requests get 401 (contract "Conventions") signed out: GET the v2 specification sheet -> 401 | passed | passed |
| Signed out requests get 401 (contract "Conventions") signed out: POST an award -> 401 | passed | passed |
| Signed out requests get 401 (contract "Conventions") signed out: POST a correction -> 401 | passed | passed |
| Signed out requests get 401 (contract "Conventions") signed out: POST a withdrawal -> 401 | passed | passed |
| Operator view (contract "What each role sees") Iris (operator) sees both offers | passed | passed |

### `m2-selection.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2) an incomplete revision (North Quay v1, no specification sheet) cannot be selected (409, "Specification sheet missing") | passed | passed |
| Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2) after the correction and v2, v1 cannot win (409, "Returned for correction") | passed | passed |
| Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2) Leon (supplier) cannot select his own v2 (403) | passed | passed |
| Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2) Iris (operator) cannot select (403) | passed | passed |
| Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2) Ines (rival supplier) cannot select (403) | passed | passed |
| Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2) Mara selects v2: "Offer selected", award locked to v2, total 17,750,000 | passed | passed |
| Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2) the winner (Leon) sees "Offer selected" and the award | passed | passed |
| Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2) the other supplier (Ines) sees only "Not selected": no award, no winner, no price | passed | passed |
| Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2) the not-selected message to Ines names no winner and no price (outbox) | passed | passed |
| Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2) a second selection (Saltmarsh v1) is refused (409) and there is still exactly one award | passed | passed |
| Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2) selecting the same v2 again is refused (409) | passed | passed |
| Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2) no correction request after the award (409) | passed | passed |
| An incomplete revision v2 (no sheet) cannot be selected (CLAUDE.md "Block incomplete ... revisions") Leon submits v2 without a specification sheet; selecting it is refused (409, "Specification sheet missing") | passed | passed |
| An expired revision cannot be selected (CLAUDE.md "Block ... expired revisions"; contract "Clock") with today 2027-02-15, Saltmarsh v1 (valid until 2027-01-20) cannot be selected (409, validity ended) | passed | passed |
| Two simultaneous selections yield exactly one award (MVP build order step 2; Relational model uniqueness) two selections at the same moment (North Quay v2 and Saltmarsh v1): one 200, one 409, one row in awards | passed | passed |
| Two simultaneous selections of the same revision yield exactly one award two selections of Saltmarsh v1 at the same moment: one 200, one 409, one row in awards | passed | passed |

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
| Each state change writes status, audit entry with case version and outbox message (CLAUDE.md "Two-server design") selection: case version 7, "Offer selected", next action "Sign the contract", audit entry version 7, offer.selected and offer.not_selected messages | passed | passed |
| Each state change writes status, audit entry with case version and outbox message (CLAUDE.md "Two-server design") every message from these changes is preview only (contract "Messages") | passed | passed |

### `m2-withdraw.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Withdrawal (instruction.md "Rules decided" > "Withdrawal") Leon cannot withdraw Saltmarsh's offer (403) | passed | passed |
| Withdrawal (instruction.md "Rules decided" > "Withdrawal") Mara (buyer) cannot withdraw a supplier's offer (403) | passed | passed |
| Withdrawal (instruction.md "Rules decided" > "Withdrawal") a withdrawal without a reason is refused (422) | passed | passed |
| Withdrawal (instruction.md "Rules decided" > "Withdrawal") Ines withdraws Saltmarsh's own offer before the award: status withdrawn | passed | passed |
| Withdrawal (instruction.md "Rules decided" > "Withdrawal") the withdrawn offer is kept with its revision (not deleted) and cannot be selected | passed | passed |
| Withdrawal (instruction.md "Rules decided" > "Withdrawal") withdrawing the same offer twice is refused (409) | passed | passed |
| Withdrawal (instruction.md "Rules decided" > "Withdrawal") after the award nobody can withdraw: Leon withdrawing the selected offer is refused (409) | passed | passed |
| No withdrawal after the award for any offer after Mara selects Saltmarsh v1, Leon cannot withdraw North Quay's (not selected) offer (409) | passed | passed |
| No withdrawal after the award for any offer after the award Ines cannot withdraw Saltmarsh's selected offer (409) | passed | passed |

