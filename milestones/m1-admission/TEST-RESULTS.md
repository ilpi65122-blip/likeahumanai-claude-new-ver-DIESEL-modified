# Test results: milestone 1, company admission and partner sign-in

Date: 3 December 2026. Branch `m1-admission`. All people, companies, prices and dates are fictional.
The checker counts below come from the checker helper (second check, fresh clone from GitHub), as `instruction.md` "Agents" asks.

## Summary

| Check ("Done when") | Result |
|---|---|
| Every acceptance check of this milestone written as a test and passing | **Yes: 97 tests, 97 passed, 0 failed, 0 not run** |
| Same 97 tests on real PostgreSQL 16 (`TEST_DATABASE_URL`) | **97 passed, 0 failed** |
| `npm run typecheck` | Clean |
| Setup from `app/SETUP-WINDOWS.md` from a fresh GitHub clone | **Yes, on Linux** (bash equivalents of the PowerShell steps), and **on the owner's Windows PC** on 3 December 2026 (PGlite, seed, `npm start`) |
| Full path in a browser at 1440 × 900 and 390 × 844 (touch) | **Yes**: no sideways scrolling, no server errors, no broken images |
| Tanker image shown whole | Yes: 1672 × 941 shown at 673 × 379 (desktop) and 359 × 202 (phone), ratio 1.7769, not cropped |
| Full path in the built-in browser on the owner's Windows PC | **Yes**, see "Run on the owner's Windows PC" below |
| Owner's yes | **Yes, 4 December 2026** |

## Which database each run used

| Run | Database |
|---|---|
| `npm test` (default) | **PGlite**, PostgreSQL 16 compiled to WebAssembly, a fresh in-memory database per test file. The restart test uses a PGlite data folder on disk. |
| `TEST_DATABASE_URL=... npm test` | **PostgreSQL 16** server in the build container (public schema dropped and rebuilt per test file) |
| Browser checks | App on **PGlite** (data folder). One extra start on **PostgreSQL 16** (`DATABASE_URL`): reset, start, Mara signs in and opens DGT-2027-027 |

## Browser checks (separate from the API and database tests)

Run by the checker with Playwright Chromium in the build container. The built-in browser pane on the owner's PC cannot
reach that container, so it was not used. Sizes 1440 × 900 and 390 × 844 with touch emulation.

- Path: apply → Iris rejects with reason → applicant sees "Rejected" and the reason → corrects and resubmits (Pending, version 2) → Iris approves → invites the contact with DGT-2027-027 access → invitee opens the link from the message preview, sets a password, is signed in and sees the case.
- One forbidden direct link per account, all refused: Mara `/admin/applications` 403, Leon `/admin/audit` 403, Omar `/admin/invitations` 403, Eva `/cases/DGT-2027-027/documents/doc_rfq` 403, Tom (revoked) `/cases/DGT-2027-027` 403, Sofia `/cases/DGT-2027-027/export.csv` 403, new invitee `/admin/applications` 403. Signed out: private pages redirect to sign-in.
- Membership revoked live by Iris (first check): the person's next click shows "Revoked" with the reason and company pages answer 403.
- Data survives a restart of the app (applications, audit log, new accounts, revocations).
- Problems found in check 1 and fixed: audit history order, no swipe hint on phone tables, two setup wording gaps, lock file changed by `npm install`. Found in check 2 and fixed after it (tests rerun, 97/97 on both databases; the case page re-checked at both sizes by the main session): no `h1` on the case page, alarming "Something went wrong" title on a 409, "1 open named invitations".
- Not driven in a browser: the full path with JavaScript turned off (the app has no scripts and uses plain forms; sign-in without JavaScript was checked), and the "Revoke membership" button in check 2 (it was clicked in check 1 and is covered by tests).

## Run on the owner's Windows PC (3 December 2026)

The owner set the app up from `app/SETUP-WINDOWS.md` (PGlite, seed) and started it at `http://localhost:3000`. Claude drove
it in the built-in browser pane on that PC at 1440 × 900 and 390 × 844.

- Path: Westport Marine Fuels applied → Iris rejected with a reason → the status page showed "Rejected" and the reason →
  corrected (FICT-NL-8008) and resubmitted as version 2, version 1 kept → Iris approved → invited Lena Voss to
  DGT-2027-027 as supplier → the invite appeared only in the message preview → Lena set a test password and was signed in.
  A second click on "Reject" after the rejection was refused with 409.
- Lena (rival supplier): case page shows no price, offer or offer revision ("Other companies' offers are private");
  `doc_offer_v1` 403; the CSV export and `/api/cases/DGT-2027-027` contain no price or North Quay details; admin pages 403.
- Seeded accounts: Mara, Leon, Omar and Iris open the case, both documents and the export; Eva opens the case (introduction
  only) but the documents and export are 403; Tom (revoked) and Sofia (unrelated) can sign in but get 403 on the case, documents
  and export; only Iris opens `/admin/applications` and `/admin/companies`.
- Iris revoked Lena's membership (a reason is required, 422 without one): Lena's case, document, export and API links
  answered 403 at once, and her trade desk shows "Revoked" with the reason.
- Phone size: the case page fits 390 px with no sideways scrolling.
- Noted, not changed: any signed-in person on the local machine can open the message preview (loopback and `DEV_PREVIEW`
  only); a rival supplier sees the history line that Eva introduced the parties, without other company names or prices.

## Backed by the database, simulated, untested

**Backed by the database (and tested):** applications and every submitted version, rejection reasons, approvals, companies,
memberships and revocations, named invitations and their acceptance, accounts and password hashes, sessions, case access,
case `DGT-2027-027` with its parties, terms, documents and history, the audit log (actor, time, prior and new state, reason),
and the outbox of messages that would be sent.

**Simulated (labelled in the app):**
- Email: never sent. Messages appear only in the local message preview `/dev/outbox` (labelled "Simulated", "Not sent").
- Case values ($710/t, 25,000 t, $17,750,000) and both documents: labelled "Fictional".
- "Request missing specification": a disabled button, labelled as milestone 2.
- Company screening: not automated; the operator page says so.
- Payments, deployment and market data: not built; `/health` reports them off and the app refuses to start if `LIVE_MESSAGING` or `PAYMENTS` is `true`.

**Untested:**
- The automated test suite (`npm test`) on Windows: the 97 tests ran on Linux with Node 22.
- A real email client.

## Fictional test data added for these tests (not in the sources)

- Tom Ash at Delta Fuels, membership revoked ("Left Delta Fuels (fictional test data).").
- Sofia Park at Granite Bay Petroleum, an approved company with no access to DGT-2027-027.
- Kestrel Bunker Supply (Noah Lind), a pending application in the operator queue.
- Applicants created by the tests, such as Harbor Line Energy (Nina Brandt), with `.example` email addresses.

## Every test

Rule sections are in a comment above each test in `app/tests/acceptance/`.

### `access.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Buyer Mara Vale (Delta Fuels) > sees DGT-2027-027 in her case list with status, responsible person and next action | passed | passed |
| Buyer Mara Vale (Delta Fuels) > opens the full case with terms | passed | passed |
| Buyer Mara Vale (Delta Fuels) > can download the case export | passed | passed |
| Buyer Mara Vale (Delta Fuels) > can download the RFQ document | passed | passed |
| Buyer Mara Vale (Delta Fuels) > as Delta Fuels company admin, can edit her own company | passed | passed |
| Buyer Mara Vale (Delta Fuels) > cannot read another company (North Quay) profile (403) | passed | passed |
| Buyer Mara Vale (Delta Fuels) > cannot edit another company (North Quay) profile (403) | passed | passed |
| Buyer Mara Vale (Delta Fuels) > cannot read the operator audit log (403) | passed | passed |
| Supplier Leon Hart (North Quay) > opens the full case | passed | passed |
| Supplier Leon Hart (North Quay) > can download his own offer v1 document | passed | passed |
| Supplier Leon Hart (North Quay) > can download the case export | passed | passed |
| Supplier Leon Hart (North Quay) > cannot read another company (Delta Fuels) profile (403) | passed | passed |
| Seller finance Omar Reed (North Quay) > opens the full case | passed | passed |
| Seller finance Omar Reed (North Quay) > can download the case export | passed | passed |
| Seller finance Omar Reed (North Quay) > can view his own company (North Quay) | passed | passed |
| Seller finance Omar Reed (North Quay) > as a plain member, cannot edit his own company (403) | passed | passed |
| Broker Eva Noor (Tide Agency) sees only the introduction and acknowledgement > her case list shows DGT-2027-027 as introduction only, without status or terms | passed | passed |
| Broker Eva Noor (Tide Agency) sees only the introduction and acknowledgement > opening the case returns only the introduction (no terms, documents, parties' offer) | passed | passed |
| Broker Eva Noor (Tide Agency) sees only the introduction and acknowledgement > cannot download the case export (403) | passed | passed |
| Broker Eva Noor (Tide Agency) sees only the introduction and acknowledgement > cannot download the RFQ document by direct link (403) | passed | passed |
| Broker Eva Noor (Tide Agency) sees only the introduction and acknowledgement > cannot download the offer v1 document by direct link (403) | passed | passed |
| Operator Iris Chen (DGT) > opens the full case, export and documents | passed | passed |
| Operator Iris Chen (DGT) > reads the audit log | passed | passed |
| Revoked member Tom Ash (Delta Fuels) > signs in but sees his membership as revoked and no cases | passed | passed |
| Revoked member Tom Ash (Delta Fuels) > cannot open the case by direct link (403) | passed | passed |
| Revoked member Tom Ash (Delta Fuels) > cannot download the case export (403) | passed | passed |
| Revoked member Tom Ash (Delta Fuels) > cannot download the RFQ document (403) | passed | passed |
| Revoked member Tom Ash (Delta Fuels) > cannot read his former company Delta Fuels (403) | passed | passed |
| Unrelated company Sofia Park (Granite Bay Petroleum) > sees no cases in her list | passed | passed |
| Unrelated company Sofia Park (Granite Bay Petroleum) > cannot open DGT-2027-027 by direct link (403) | passed | passed |
| Unrelated company Sofia Park (Granite Bay Petroleum) > cannot download the case export (403) | passed | passed |
| Unrelated company Sofia Park (Granite Bay Petroleum) > cannot download the RFQ document (403) | passed | passed |
| Unrelated company Sofia Park (Granite Bay Petroleum) > cannot download the offer v1 document (403) | passed | passed |
| Unrelated company Sofia Park (Granite Bay Petroleum) > cannot read another company (Delta Fuels) profile (403) | passed | passed |
| Unrelated company Sofia Park (Granite Bay Petroleum) > cannot edit another company (Delta Fuels) profile (403) | passed | passed |
| Unrelated company Sofia Park (Granite Bay Petroleum) > can view her own company (Granite Bay Petroleum) | passed | passed |
| Signed-out requests > GET /api/me signed out is refused (401) | passed | passed |
| Signed-out requests > GET /api/cases signed out is refused (401) | passed | passed |
| Signed-out requests > opening the case signed out is refused (401) | passed | passed |
| Signed-out requests > the case export signed out is refused (401) | passed | passed |
| Signed-out requests > a document download signed out is refused (401) | passed | passed |
| Signed-out requests > reading a company signed out is refused (401) | passed | passed |
| Signed-out requests > after sign-out, the same session is refused (401) | passed | passed |
| Signed-out requests > sign-in with a wrong password is refused (401) | passed | passed |
| Writes without the CSRF token > a company edit without the CSRF token is refused (403 csrf) | passed | passed |
| Writes without the CSRF token > a company edit with a wrong CSRF token is refused (403 csrf) | passed | passed |
| Writes without the CSRF token > an operator invitation without the CSRF token is refused (403 csrf) | passed | passed |
| Writes without the CSRF token > a company edit from another origin is refused (403 csrf) | passed | passed |
| Revocation while signed in > a member revoked while signed in (Omar Reed) loses case, export and document access on the next request | passed | passed |
| Revocation while signed in > when Iris revokes a company (Tide Agency), its signed-in member Eva loses access and the company shows revoked | passed | passed |

### `admission.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| A company applies on the public site > a valid application is saved as pending, version 1, with a private status link | passed | passed |
| A company applies on the public site > an invalid application is refused with 422 and the failing fields | passed | passed |
| Operator Iris Chen approves or rejects an application > Iris approves a pending application and the company becomes approved | passed | passed |
| Operator Iris Chen approves or rejects an application > Iris rejects a pending application with a reason, and the reason is saved | passed | passed |
| Operator Iris Chen approves or rejects an application > rejecting without a reason is refused (422) and the application stays pending | passed | passed |
| Operator Iris Chen approves or rejects an application > a partner (Mara Vale, buyer) cannot approve an application (403) | passed | passed |
| Operator Iris Chen approves or rejects an application > a partner (Leon Hart, supplier) cannot reject an application (403) | passed | passed |
| Operator Iris Chen approves or rejects an application > a partner (Sofia Park, unrelated company) cannot list applications (403) | passed | passed |
| Operator Iris Chen approves or rejects an application > a signed-out request cannot approve an application (401) | passed | passed |
| Operator Iris Chen approves or rejects an application > approving an already approved application is refused (409) | passed | passed |
| Operator Iris Chen approves or rejects an application > rejecting an already approved application is refused (409) | passed | passed |
| A rejected applicant corrects and resubmits through its private status link > resubmitting a rejected application makes it pending, version 2, and keeps v1 unchanged | passed | passed |
| A rejected applicant corrects and resubmits through its private status link > resubmitting while the application is still pending is refused (409) | passed | passed |
| A rejected applicant corrects and resubmits through its private status link > resubmitting with a stale expected_version is refused (409) | passed | passed |
| A rejected applicant corrects and resubmits through its private status link > an unknown status token is refused (404) | passed | passed |
| A rejected applicant corrects and resubmits through its private status link > an applicant sees only its own application through its status link | passed | passed |

### `fullpath.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Full path: apply -> reject with reason -> correct and resubmit -> approve -> invite -> accept -> sign in > works end to end and saves the reason and each state change with actor, time, prior and new state | passed | passed |
| States pending, approved, rejected and revoked are reachable and visible > application states pending, approved and rejected are visible to the operator | passed | passed |
| States pending, approved, rejected and revoked are reachable and visible > the seeded pending application (Kestrel Bunker Supply) is visible as pending | passed | passed |
| States pending, approved, rejected and revoked are reachable and visible > membership states active and revoked are visible in the company member list | passed | passed |
| States pending, approved, rejected and revoked are reachable and visible > company states approved and revoked are visible in the partner CRM | passed | passed |
| States pending, approved, rejected and revoked are reachable and visible > invitation states pending, accepted and revoked are visible in the invitation list | passed | passed |
| States pending, approved, rejected and revoked are reachable and visible > revoking a membership is saved in the audit log with actor, prior and new state and reason | passed | passed |

### `invitations.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Operator creates a named invitation; the invited person accepts and is signed in > Iris creates a named invitation (person, company, case access) for an approved company | passed | passed |
| Operator creates a named invitation; the invited person accepts and is signed in > the invited person accepts via the link, sets a password and is signed in with the case access | passed | passed |
| Operator creates a named invitation; the invited person accepts and is signed in > accepting the same invitation twice is refused (409) | passed | passed |
| Operator creates a named invitation; the invited person accepts and is signed in > a revoked invitation cannot be accepted (410) and shows as revoked | passed | passed |
| Operator creates a named invitation; the invited person accepts and is signed in > an invitation to a revoked company is refused (409) | passed | passed |
| Operator creates a named invitation; the invited person accepts and is signed in > an open invitation cannot be accepted after its company is revoked (410) | passed | passed |
| Operator creates a named invitation; the invited person accepts and is signed in > a partner company admin (Mara Vale) cannot create invitations (403) | passed | passed |
| Operator creates a named invitation; the invited person accepts and is signed in > accepting with a too-short or mismatched password is refused (422) | passed | passed |

### `persistence.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Data survives a restart > an application, its rejection reason and the audit entry written by one server are read back by a new server on the same database | passed | passed |

### `rival-bids.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Rival bids stay private > another company's supplier cannot download North Quay's offer v1 (403) | passed | passed |
| Rival bids stay private > another company's supplier may download the RFQ | passed | passed |
| Rival bids stay private > another company's supplier sees no quoted price and no North Quay party in the case | passed | passed |
| Rival bids stay private > another company's supplier sees no North Quay offer in the case list or the export | passed | passed |
| Rival bids stay private > Leon Hart (North Quay) still sees quoted price 710 and can download offer v1 | passed | passed |
| Rival bids stay private > another company's supplier gets introduction null; Leon Hart and Mara Vale still get the introduction | passed | passed |
| Rival bids stay private > Mara Vale (buyer) sees the North Quay quoted price | passed | passed |

### `seed-and-messaging.test.ts`

| Test | PGlite | PostgreSQL 16 |
|---|---|---|
| Case DGT-2027-027 is seeded with exactly the CLAUDE.md values > status is "Offer under review" and the responsible person is Mara Vale (Delta Fuels) | passed | passed |
| Case DGT-2027-027 is seeded with exactly the CLAUDE.md values > terms are 25,000 t, USD 710/t, Rotterdam 10–15 March 2027 | passed | passed |
| Case DGT-2027-027 is seeded with exactly the CLAUDE.md values > the parties are Mara Vale (Delta Fuels), Leon Hart and Omar Reed (North Quay), Eva Noor (Tide Agency), Iris Chen (DGT) | passed | passed |
| Case DGT-2027-027 is seeded with exactly the CLAUDE.md values > the next action is to review North Quay's offer | passed | passed |
| Case DGT-2027-027 is seeded with exactly the CLAUDE.md values > each seeded person signs in with the test password and belongs to the right company | passed | passed |
| Live messaging is disabled > /health reports liveMessaging false and payments false | passed | passed |
| Live messaging is disabled > an application message appears only in the local outbox with delivery "preview_only" | passed | passed |
| Live messaging is disabled > an invitation message appears only in the local outbox with delivery "preview_only" | passed | passed |
