# API contract — milestones 1 to 4 (admission and sign-in; RFQs, offers, corrections and award; contract, delivery, invoice and payment matching; JARVIS email intake, drafts, review and safe retries)

Platform server (VPS 1). JSON over HTTP. All data is fictional (case `DGT-2027-027`).
Business rules: `Diesel-Global-Trading-2027/CLAUDE.md`. Job: `instruction.md`.

## Conventions

- Base path `/api`. Request bodies are JSON (`content-type: application/json`) or HTML form posts.
- Sign-in sets an `httpOnly`, `SameSite=Lax` cookie `dgt_session` (12 hours).
- **CSRF:** every signed-in write (POST/PATCH) must send header `x-csrf-token` (or form field `_csrf`) equal to `csrfToken`
  from `POST /api/auth/signin` or `GET /api/me`. Missing or wrong token → `403 {code:"csrf"}`.
  A request whose `Origin` header names another host → `403 {code:"csrf"}`. Public writes (apply, resubmit, sign-in, accept invitation) need no token.
- **Errors:** `{ "error": { "code", "message", "fields"? } }`.
  `401 unauthenticated` (no or expired session) · `403 forbidden` (signed in, but no active membership, case access or permission) ·
  `404 not_found` · `409 conflict` (wrong state or stale version) · `410 revoked|expired` (invitation) · `422 validation` (with `fields`) ·
  `429 locked` (5 failed sign-ins → 15 minutes).
- Permission is checked on the server on **every** request, export and document download, from the database, at request time.
  A revocation therefore takes effect immediately, also for sessions that are already signed in.

## Authorization model

Access to a case needs all three:

1. **Active membership**: the user's membership in the company is `active` and the company is `approved`.
2. **Case access**: an `active`, unexpired case assignment for this user, in that company, on that case.
3. **Action permission**: the permission is listed on that assignment.

Company roles (membership) are separate from case roles (assignment). Defaults per case role:

| Case role | Permissions |
|---|---|
| buyer, supplier, seller_finance | `case.view`, `case.terms.view`, `case.history.view`, `case.documents.download`, `case.export`, `introduction.view` |
| buyer (milestone 2 adds) | `offer.view`, `rfq.invite`, `offer.request_correction`, `offer.select` |
| supplier (milestone 2 adds) | `offer.view`, `offer.submit`, `offer.withdraw` |
| seller_finance (milestone 2 adds) | `offer.view` (its own company's offer only; no submit, withdraw or select) |
| broker (introduction only) | `introduction.view` |
| operator (DGT, via platform permission `case.view_all`) | the view permissions above plus `offer.view`; no buyer or supplier decision |

Membership permissions: `company.view`, `company.members.view`, and `company.edit` and `rfq.create` (company admins only).
Operator platform permissions (need an active DGT membership too): `admission.review`, `invitation.manage`,
`membership.revoke`, `organization.revoke`, `case.view_all`, `audit.view`.

Document access scope: each document lists the case roles that may download it. Both seeded documents allow
`buyer`, `supplier`, `seller_finance` (and the operator), never `broker`.

**Rival bids stay private** (CLAUDE.md: Leon "cannot see rival bids"; PDF p.5: "Each invited company sees the RFQ and its own
submissions"). A document can belong to one company's submission (`doc_offer_v1` belongs to North Quay). A supplier-side user
(`supplier` or `seller_finance`) from **another** company than the offer's: cannot download that document (`403`), and in
`GET /cases/:id`, `GET /cases` and the export sees `terms.quotedPrice`, `terms.pricingBasis`, `terms.offerRevision` and
`terms.attachment` as `null`, `nextAction.title` "Waiting for the buyer", no other supplier-side parties, and no history
entries made by the offering company, and `introduction: null` (the introduction names the offering supplier, and that
company was not part of it). The buyer and the operator see all offers.

## Seed accounts (all fictional, test password `Test-Only-2027!`, set by `SEED_PASSWORD`)

| Person | Email | Company | Membership | Case role on DGT-2027-027 | Source |
|---|---|---|---|---|---|
| Iris Chen | iris.chen@dgt.example | DGT (`org_dgt`, operator) | active | operator | CLAUDE.md |
| Mara Vale | mara.vale@deltafuels.example | Delta Fuels (`org_delta`) | active, company admin | buyer | CLAUDE.md |
| Leon Hart | leon.hart@northquay.example | North Quay (`org_northquay`) | active, company admin | supplier | CLAUDE.md |
| Omar Reed | omar.reed@northquay.example | North Quay | active, member (no `company.edit`) | seller_finance | CLAUDE.md |
| Eva Noor | eva.noor@tideagency.example | Tide Agency (`org_tide`) | active, company admin | broker (introduction only) | CLAUDE.md |
| Tom Ash | tom.ash@deltafuels.example | Delta Fuels | **revoked** (assignment revoked too) | buyer (revoked) | fictional test data |
| Sofia Park | sofia.park@granitebay.example | Granite Bay Petroleum (`org_granite`) | active, company admin | none (unrelated company) | fictional test data |
| Ines Duarte | ines.duarte@saltmarsh.example | Saltmarsh Energy (`org_saltmarsh`) | active, company admin | supplier (rival to North Quay, invited to quote) | fictional test data, milestone 2 |

Seeded case: `DGT-2027-027`, status **Offer under review**, responsible `Buyer · Mara Vale · Delta Fuels`,
next action `Review North Quay's offer` (button `Request missing specification`, built in milestone 2).
Documents: `doc_rfq` (Request for quotation), `doc_offer_v1` (North Quay offer v1, no specification sheet).
Pending application `APP-2027-0001` Kestrel Bunker Supply (fictional test data).

## Applications (public)

| Method and path | Who | Body | Answer |
|---|---|---|---|
| `POST /applications` | anyone | `company_name`, `country`, `registration_no`, `website?`, `commercial_roles[]` (`buyer`/`supplier`/`broker`), `contact_name`, `contact_email`, `contact_title`, `summary` (≥ 20 chars), `confirm_fictional: true` | `201 {id, reference, status:"pending", version:1, statusToken, statusPath}`; `422` with `fields` |
| `GET /applications/status/:token` | holder of the private status link | — | `{application, revisions[], history[]}`; unknown token `404`. The applicant sees its own application only. |
| `POST /applications/status/:token/resubmit` | holder of the link | same fields as apply, plus `expected_version?` | `{status:"pending", version:n+1}`. Only when `rejected` (else `409`). Stale `expected_version` → `409`. |

Application states: `pending` → `approved` | `rejected` (with reason); `rejected` → `pending` (resubmitted, version + 1).
Every submission is kept unchanged in `revisions[]`. `history[]` lists each change with actor, time, prior and new state and reason.

## Operator: admission

| Method and path | Permission | Body | Answer |
|---|---|---|---|
| `GET /admin/applications?status=` | `admission.review` | — | `{applications[]}` |
| `GET /admin/applications/:id` | `admission.review` | — | `{application, revisions[], history[]}` |
| `POST /admin/applications/:id/approve` | `admission.review` | `expected_version?` | `{status:"approved", organizationId}`; creates the company (`approved`). Not pending → `409`. A company with the same name (case-insensitive) already exists → `409`: reject with a reason instead. |
| `POST /admin/applications/:id/reject` | `admission.review` | `reason` (10–1000 chars), `expected_version?` | `{status:"rejected", reason}`; no reason → `422`; not pending → `409`. |

## Operator: partner CRM and invitations

| Method and path | Permission | Body | Answer |
|---|---|---|---|
| `GET /admin/organizations` | `admission.review` | — | `{organizations[]}` with `status` `approved`/`revoked` |
| `POST /admin/organizations/:id/revoke` | `organization.revoke` | `reason` (≥ 5) | `{status:"revoked"}`; all its members lose company and case access |
| `POST /admin/memberships/:id/revoke` | `membership.revoke` | `reason` (≥ 5) | `{status:"revoked", caseAssignmentsRevoked}` |
| `GET /admin/invitations` | `invitation.manage` | — | `{invitations[]}` (`pending`/`accepted`/`revoked`, `expired` flag) |
| `POST /admin/invitations` | `invitation.manage` | `organization_id`, `full_name`, `email`, `job_title?`, `company_admin?`, `case_id?`, `case_role?` (`buyer`/`supplier`/`seller_finance`/`broker`) | `201 {id, status:"pending", invitePath:"/invite/<token>"}`. Company not approved → `409`; open invitation or active membership exists → `409`. |
| `POST /admin/invitations/:id/revoke` | `invitation.manage` | `reason` (≥ 5) | `{status:"revoked"}` |
| `GET /admin/audit` | `audit.view` | — | `{entries[]}` newest first: `actor_label`, `entity_type`, `entity_id`, `action`, `prior_status`, `new_status`, `reason`, `case_id`, `case_version`, `at` |

`invitePath` is returned because live email is disabled; the same link is in the local message preview.

## Invitations (public link)

| Method and path | Body | Answer |
|---|---|---|
| `GET /invitations/:token` | — | `{invitation:{full_name, email, organization_name, case_id, case_role, status, expired, ...}, existingAccount}` |
| `POST /invitations/:token/accept` | new account: `password` (≥ 12), `password_confirm`; existing account with that email: its current `password` | `{userId, membershipId}` and the session cookie (signed in). Accepted → `409`; revoked/expired/company revoked → `410`; bad password → `422`; wrong passwords count toward the sign-in lockout (5 → `429` for 15 minutes). |

## Session

| Method and path | Answer |
|---|---|
| `POST /auth/signin` `{email, password}` | `200 {user, memberships[], csrfToken}` + cookie; wrong → `401 invalid_credentials`; locked → `429`. A revoked member can still sign in, but sees `memberships[].status:"revoked"` and every company or case request is refused (`403`). |
| `POST /auth/signout` | `{ok:true}`, session deleted |
| `GET /me` | `{user, memberships[], csrfToken}`; `401` without a session |

## Partner: company and cases

| Method and path | Permission | Answer |
|---|---|---|
| `GET /organizations/:id` | active membership in that company with `company.view` (or operator) | `{organization, members|null, canEdit}`; other company → `403` |
| `PATCH /organizations/:id` `{website?, phone?, address?}` | `company.edit` in that company | updated fields; other company or no `company.edit` → `403` |
| `GET /cases` | signed in | `{cases[]}`: only cases the user may open; `scope:"case"` with status, responsible, next action; broker gets `scope:"introduction"` without status or terms |
| `GET /cases/:id` | `case.view` or `introduction.view` | full view (status, responsible, next action, terms, parties, introduction, documents for the role, history) — or for the broker only `{scope:"introduction", introduction}`; no access → `403` |
| `GET /cases/:id/export.csv` | `case.export` | CSV summary; broker, revoked, unrelated → `403` |
| `GET /cases/:id/documents/:docId` | `case.documents.download` and the role in the document's scope | the file; otherwise `403` |

The HTML pages (`/`, `/apply`, `/apply/status/:token`, `/signin`, `/invite/:token`, `/desk`, `/cases/:id`,
`/cases/:id/export.csv`, `/cases/:id/documents/:docId`, `/company/:id`, `/admin/...`) call the same services and checks.
Signed-out page requests to private pages redirect to `/signin` (303).

## Local only

| Path | Answer |
|---|---|
| `GET /api/dev/outbox`, `/dev/outbox` | API answer `{delivery:"preview_only", events:[{id, type, case_id, entity_type, entity_id, recipient_name, recipient_email, subject, body, link_path, delivery, created_at}]}`, newest first. Messages that would be sent (`delivery:"preview_only"`), only when `DEV_PREVIEW=true` and the request comes from this computer. Never sent. |

"This computer" (security review 2026-12-07) means: the connection is from loopback, carries no proxy header
(`X-Forwarded-For`, `X-Forwarded-Host`, `X-Real-IP`, `Forwarded`) and its `Host` is `localhost`, `127.0.0.1` or `[::1]`.
Otherwise `404`. The same rule guards `/dev/simulate-as`, `/dev/reset` and `/jarvis/v1/admin/backup`. `DEV_PREVIEW` is off
when `HOST` is not a loopback address; `DEV_PREVIEW=true` with such a `HOST` refuses to start.
Downloads send `Content-Disposition: attachment; filename="<ASCII>"; filename*=UTF-8''<encoded>`. CSV cells that start with
`=`, `+`, `-`, `@`, tab or carriage return (and are not plain numbers) are prefixed with `'`. With `COOKIE_SECURE=true` every answer
carries `Strict-Transport-Security`. After sign-in, `next` must be a path on this site (`//host` and `/\host` go to `/desk`).
| `GET /health` | `{ok, database, liveMessaging:false, payments:false, deployment:false}` |

## Milestone 2: RFQs, private offers, corrections and award

Rules: `Diesel-Global-Trading-2027/CLAUDE.md`, "Workflow and dashboard behavior" steps 1–3, "Relational model", "MVP build order" step 2.
Decisions the sources leave open: `instruction.md`, "Rules decided for this milestone".

### Seeded records on `DGT-2027-027` (all fictional)

| Record | Value |
|---|---|
| RFQ `rfq_027` | buyer Delta Fuels (Mara), 25,000 t Rotterdam 10–15 March 2027, replies due **2027-01-15**, `open`, document `doc_rfq` |
| Invitations | North Quay (Leon Hart), Saltmarsh Energy (Ines Duarte) |
| Offer `off_027_northquay` | `under_review`, v1: USD 710/t, Delivered Rotterdam, freight included, valid until **2027-01-31**, payment 30 days after delivery, **no specification sheet** (`spec_document_id` null), offer document `doc_offer_v1` |
| Offer `off_027_saltmarsh` | `under_review`, v1: USD 724/t, Delivered Rotterdam, freight included, valid until **2027-01-20**, sheet `doc_saltmarsh_spec_v1` (PDF), offer document `doc_saltmarsh_offer_v1` |
| Case | status `Offer under review`, version 4, responsible `Buyer · Mara Vale · Delta Fuels` |

Sample PDF for v2: `app/samples/DGT-2027-027-specification-sheet-FICTIONAL.pdf` (also `sampleSpecificationPdf()` in `platform/src/samplePdf.ts`).

### Clock

Offer validity and deadlines are whole UTC days compared with "today". Tests set today with `DGT_TODAY=YYYY-MM-DD`
(config `fixedToday`); `startTestApp({ today })` passes it. Without it, the real date.

### Routes

All writes need the CSRF token, as in milestone 1. Each takes an optional `expected_version` (the case version from
`GET /cases/:id`); a different version → `409` and nothing changes.

| Method and path | Permission | Body | Answer |
|---|---|---|---|
| `POST /rfqs` | active membership with `rfq.create` (company admin, not DGT) | `product` (5–300), `quantity_t` (> 0), `destination`, `window_from`, `window_to`, `reply_deadline` (dates `YYYY-MM-DD`; deadline not in the past and not after `window_from`), `title?`, `notes?`, `organization_id?` | `201 {caseId:"DGT-2027-0NN", rfqId, status:"Request issued", version:1}`. Opens a new case with the next number; the creator is its buyer. Others `403`; bad fields `422`. |
| `GET /cases/:id/rfq/directory` | `rfq.invite` | — | `{companies:[{id, name, country, invited, members:[{userId, name, jobTitle}]}]}`: approved partner companies other than the buyer's, active members only, no emails |
| `POST /cases/:id/rfq/invitations` | `rfq.invite` | `organization_id`, `user_id` (an active member of that approved company) | `201 {invited, version}`. Gives the person a `supplier` assignment. Already invited, RFQ closed or deadline passed → `409`; own company, operator or inactive member → `422`. |
| `GET /cases/:id/offers/:offerId` | `offer.view` | — | `{caseId, role, offer, rfq, award}`. A supplier-side user and another company's offer → `403`. |
| `POST /cases/:id/offers` | `offer.submit` and the company is invited | revision fields (below) | `201 {offerId, revisionId, revision:1, status:"under_review", caseVersion}`. Not invited → `403`; already has an offer, RFQ closed or deadline passed → `409`. |
| `POST /cases/:id/offers/:offerId/revisions` | `offer.submit`, own company's offer | revision fields, `expected_revision?` | `201 {offerId, revisionId, revision:n+1, status:"under_review", caseVersion}`. Only when the offer is `correction_requested` (else `409`). Another company's offer → `403`. |
| `POST /cases/:id/offers/:offerId/correction` | `offer.request_correction` (buyer) | `reason` (10–1000), `revision?` | `{offerId, status:"correction_requested", revision, caseStatus:"Correction requested", caseVersion}`. Offer not `under_review`, wrong `revision`, RFQ closed → `409`; no reason `422`. |
| `POST /cases/:id/offers/:offerId/withdraw` | `offer.withdraw`, own company's offer | `reason` (5–1000) | `{offerId, status:"withdrawn", caseVersion}`. Another company's offer → `403`; after the award → `409`. |
| `POST /cases/:id/award` | `offer.select` (buyer) | `offer_id`, `revision` (number) or `revision_id` | `{awardedOfferId, revision, revisionId, caseStatus:"Offer selected", caseVersion, total}`. Not eligible → `409` with the reason. A second selection, also at the same moment → `409`; exactly one award exists. |

Revision fields: `price` (decimal > 0, up to 2 places), `currency` (`USD`/`EUR`, default USD), `delivery_basis` (3–200),
`freight` (`included`/`excluded`), `valid_until` (date, not in the past), `payment_terms` (3–300), `specification`
(summary, 3–1000), `note?`, `specification_file?`. In JSON: `specification_file: {filename, content_base64}`; on the
page form: a multipart file field. It must be a PDF (starts with `%PDF-`), at most 5 MB, else `422`.

### Offer states and selection

Offer: `under_review` → `correction_requested` (buyer) → `under_review` (supplier's next revision) … → `selected` | `not_selected`;
`under_review`/`correction_requested` → `withdrawn` (supplier, before the award).
A revision **can be selected** only if all hold: no award yet; it is not returned for correction; it is the offer's current revision;
the offer is `under_review`; it has a specification sheet; `valid_until` ≥ today. Otherwise `blockedReason` says why:
`Returned for correction`, `Replaced by vN`, `Withdrawn by the supplier`, `Specification sheet missing`,
`Offer validity ended on …`, `Another revision is already selected`, `Selected`.

Revisions, correction requests, awards and documents are **immutable**: the database refuses `UPDATE` and `DELETE` on them
(trigger). The award is unique per RFQ and per case.

### Case status (buyer and operator)

Each action sets the case status from the workflow table: v1 submitted → `Offer under review`; correction → `Correction requested`
(responsible: the supplier who submitted the returned revision); revision v2+ → `Revised offer under review`; selection →
`Offer selected` (next action `Sign the contract`, milestone 3); a withdrawal leaves the status, or `Request issued` when no offer is open.
Each action writes the case update, the audit entry (actor, time, reason, prior and new status, case version) and the outbox
message in one transaction.

### What each role sees in `GET /cases/:id`

New fields: `rfq`, `offers[]`, `award`, `version`.

- **Buyer and operator:** every offer with every revision; each revision has `selectable` and `blockedReason`; `rfq.invitations[]`.
- **Supplier and seller finance:** only their own company's offer (`offers` has 0 or 1 item, no `selectable`), `rfq.invitedToQuote`,
  no `rfq.invitations`. `status`, `responsible` and `nextAction` come from their own offer: `Invited to quote` (next `Submit your offer`),
  `Offer under review` / `Revised offer under review` (next `Waiting for the buyer`), `Correction requested` (responsible: themselves,
  next `Submit revised offer` with the reason), `Offer withdrawn`, `Offer selected`, `Not selected`. A company not invited sees
  `Request issued` / `Waiting for the buyer`. `terms.quotedPrice`, `offerRevision`, `attachment` are their own offer's.
  `award` is shown only to the winner. Parties: never another supplier-side company. History: general entries, entries about
  their own offer and entries by their own people only. Documents: never another company's offer or sheet. The export follows the same view.
- **Broker:** unchanged (introduction only).

### Messages (local preview only)

`rfq.invitation` (to the invited person), `offer.submitted` and `offer.revised` and `offer.withdrawn` (to the buyer),
`offer.correction_requested` (to the supplier), `offer.selected` (to the winner), `offer.not_selected` (to each other
supplier, no price or winner named). All `preview_only`.

### Pages

`/rfqs/new` (form), `POST /rfqs`; the case page `/cases/:id` adds the RFQ box, the invitation form, the offer comparison
(buyer, operator) or "Your company's offer" (supplier side) with the offer form (multipart) and withdraw form;
`/cases/:id/offers/:offerId`. Page forms post to the same paths without `/api` and redirect back to the case.

## Milestone 3: contract, delivery, invoice, payment matching and closure

Rules: `Diesel-Global-Trading-2027/CLAUDE.md`, "Workflow and dashboard behavior" steps 4–9, "Relational model", "MVP build order" step 3.
Decisions the sources leave open: `instruction.md`, "Rules decided for this milestone".

### Who may do what (new case permissions)

| Case role | Adds |
|---|---|
| buyer | `contract.view`, `contract.sign` (buyer side), `contract.replace`, `delivery.view`, `delivery.accept` (accept or report a discrepancy), `invoice.view`, `payment.view` |
| supplier | `contract.view`, `contract.sign` (seller side), `delivery.view`, `delivery.record`, `invoice.view`, `payment.view` |
| seller_finance | `contract.view`, `delivery.view`, `invoice.view`, `invoice.issue`, `payment.view`, `payment.record` |
| operator | the view permissions above plus `exception.resolve` and `case.close`; no signature, delivery or payment decision |
| broker | unchanged: introduction only |

The **dossier** (contract, signatures, discharges, exceptions, invoice, receipts, balance, closure checks) is visible only to the buyer,
the operator and the **winning** company's supplier and seller finance. A supplier-side user of a company that did not win gets
`dossier: null` in `GET /cases/:id`, `403` on `GET /cases/:id/dossier` and on every milestone 3 write, `403` on every dossier document,
and no milestone 3 history entries (each is tagged with the winning company). The broker, revoked and unrelated users get `403` as before.

### Records

- `contracts` (one per case, opened by the award) with immutable `contract_versions` drafted from the selected revision
  (terms, quantity, price, currency, payment terms, `total_amount` = quantity × price, generated PDF). The buyer may add a new version
  (only the additional clauses change) before the first signature; after that the database refuses a new version.
- `contract_signatures`: one `buyer` and one `seller` row per contract, each with signer, company, typed name, evidence text, time and
  contract version. A database trigger refuses a signature on a version other than the current one, or on a different version than
  the other signature. **Simulated signatures, not legally binding** (`simulated: true`).
- `discharges` (vessel, location, date, quantity in t, evidence PDF), kept apart from the ordered quantity (contract) and the accepted
  quantity (`delivery_acceptances`, one per case).
- `case_exceptions`: `delivery` (reported by the buyer) or `payment_shortfall` (opened by a short receipt), each with a reviewer (the
  DGT operator). At most one open exception per kind per case (unique index).
- `invoices`: one `cargo` invoice per case, seller → buyer; amount = accepted quantity × contract price, computed in SQL `numeric`.
- `receipts`: bank reference, value date, payer, amount, currency, statement PDF; **unique per receiving company and bank reference**.
  `payment_allocations`: one per receipt (unique), never more than the open balance, same currency (trigger).
- Contract versions, signatures, discharges, acceptances, invoices, receipts and allocations are **immutable** (trigger refuses
  `UPDATE` and `DELETE`). Amounts are decimals with explicit currency; quantities in metric tonnes (`t`).

### Routes

All writes need the CSRF token and take an optional `expected_version` (the case version); a different version → `409`, nothing
changes. After the case is **Closed** every write → `409`.

| Method and path | Permission (role) | Body | Answer |
|---|---|---|---|
| `GET /cases/:id/dossier` | `contract.view` + dossier visibility | — | `{caseId, role, dossier}`; no award yet → `404`; not a party of the selected offer → `403` |
| `POST /cases/:id/contract/versions` | `contract.replace` (buyer) | `reason` (10–1000), `additional_clauses?` (≤ 2000) | `201 {contractVersion, caseStatus, caseVersion}`. After a signature → `409`. |
| `POST /cases/:id/contract/signatures` | `contract.sign` (buyer, then winning supplier) | `typed_name` (= the signer's full name, any case), `confirm: true`, `contract_version?` | `201 {side, contractVersion, caseStatus, caseVersion, simulated:true}`. Wrong order or already signed → `409`; other than the current version → `409`; wrong name / no confirmation → `422`; seller finance, operator, broker → `403`. |
| `POST /cases/:id/discharges` | `delivery.record` (winning supplier) | `vessel`, `location?` (default the destination), `discharge_date` (`YYYY-MM-DD`), `quantity_t` (> 0, ≤ 3 decimals), `evidence_file` (PDF, ≤ 5 MB; JSON `{filename, content_base64}` or multipart) | `201 {dischargeId, dischargedTotal, caseStatus, caseVersion}`. Only at "Contract signed" before acceptance, else `409`. No status change. |
| `POST /cases/:id/delivery/discrepancy` | `delivery.accept` (buyer) | `reason` (10–1000) | `201 {exceptionId, kind:"delivery", reviewer, caseStatus, caseVersion}`. Needs a discharge record; one already open → `409`. Responsible becomes the operator. |
| `POST /cases/:id/exceptions/:excId/resolve` | `exception.resolve` (operator) | `resolution` (10–1000), `agreed_quantity_t` (> 0, ≤ discharged total) | `{exceptionId, status:"resolved", agreedQuantity, caseVersion}`. A `payment_shortfall` → `409` (it resolves only at zero balance). |
| `POST /cases/:id/delivery/acceptance` | `delivery.accept` (buyer) | `quantity_t?` (must equal the acceptable quantity if sent) | `201 {acceptedQuantity, caseStatus:"Delivery confirmed", caseVersion}`. Acceptable quantity: the contract quantity when the discharged total equals it, or the agreed quantity of the last resolved delivery exception. Otherwise, or with an open delivery exception, → `409` with the reason. |
| `POST /cases/:id/invoice` | `invoice.issue` (winning seller finance) | `issue_date`, `due_date` (≥ issue date) | `201 {invoiceId, number:"INV-<case>-01", amount, currency, quantity, unitPrice, caseStatus:"Invoice issued", caseVersion}`. Only at "Delivery confirmed", once → else `409`. |
| `POST /cases/:id/receipts` | `payment.record` (winning seller finance) | `bank_reference` (3–60), `value_date`, `payer_name`, `amount` (> 0, ≤ 2 decimals, commas allowed), `currency` (default USD), `statement_file` (PDF) | `201 {receiptId, allocated, balance, currency, caseStatus, exceptionId, caseVersion}`. Records the receipt and allocates it to the invoice. Same bank reference again (also at the same moment) → `409 {code:"duplicate_receipt"}`, balance unchanged. More than the open balance or another currency → `422`. Balance > 0 → a `payment_shortfall` exception opens (status stays "Invoice issued"); balance 0 → "Payment confirmed" and an open shortfall is resolved automatically. |
| `POST /cases/:id/close` | `case.close` (operator) | — | `{caseStatus:"Closed", caseVersion, checks}`. Any check failing or not at "Payment confirmed" → `409 {code:"closure_blocked"}` with each failing check. |

### Status, responsible person and next action

| Status | Responsible | Next action (button, shown only to the person who may press it) |
|---|---|---|
| Offer selected | Buyer signatory · Mara Vale · Delta Fuels | Record the buyer's signature (**Record buyer signature**) |
| Buyer signature recorded | Seller signatory · Leon Hart · North Quay | Countersign the agreed terms (**Record seller signature**) |
| Contract signed, no discharge | Supplier · Leon Hart · North Quay | Record the discharge evidence (**Record discharge**) |
| Contract signed, discharge recorded | Buyer · Mara Vale · Delta Fuels | Confirm receipt in Rotterdam (**Confirm 25,000 t received**, or **Report a discrepancy** when the quantities differ) |
| Contract signed, delivery exception open | Platform operator · Iris Chen · DGT | Resolve the delivery exception (**Resolve exception**) |
| Delivery confirmed | Seller finance · Omar Reed · North Quay | Issue the cargo invoice (**Issue cargo invoice**) |
| Invoice issued | Seller finance · Omar Reed · North Quay | Reconcile the receipt / the remaining balance (**Confirm matched payment**) |
| Payment confirmed | Platform operator · Iris Chen · DGT | Close the case (**Close cargo case**) |
| Closed | Platform operator · Iris Chen · DGT | Cargo case closed (no button) |

`terms.contract` and `terms.settlement` follow the prototype: "Awaiting signatures" → "Buyer signed · seller pending" → "Signed by buyer and
seller"; "Awaiting delivery" → "25,000 t received · ready to invoice" → "$17,750,000 outstanding" → "Paid · $0 outstanding".
Each change writes the case update, the audit entry (actor, time, reason, prior and new status, case version) and the outbox message in one transaction.

### `dossier` in `GET /cases/:id`

`{status, version, closedAt, steps[9]{step, status, state:"done"|"current"|"todo", blocked}, mandate, chosenRevision, contract{currentVersion,
state, current, versions[], signatures[], sameVersion}, delivery{ordered, discharged, accepted, discharges[], acceptance, acceptableQuantity,
acceptBlocked, discrepancy}, exceptions[], invoice, receipts[], allocated, balance, currency, closure[{key, label, ok, detail}], next, can{...}, defaults}`.
`GET /cases` adds `balance`, `currency`, `openExceptions[]` and `actionForMe` per case (null / empty for a company that did not win).
The CSV export adds contract, signature, quantity, discharge, exception, invoice, receipt, balance and mandate rows for the same people.

### Messages (local preview only)

`contract.replaced`, `contract.buyer_signed` (to the seller signatory), `contract.signed` (to the buyer), `delivery.discharge_recorded`
(to the buyer), `exception.opened` and `exception.resolved`, `delivery.confirmed` (to seller finance), `invoice.issued` (to the buyer),
`payment.receipt_matched` (to the buyer), `payment.confirmed` (to the operator), `case.closed` (to buyer, seller signatory, seller finance).
All `preview_only`.

### Pages

The case page `/cases/:id` shows the cargo dossier for the same people: the nine-step line, contract with signature form, delivery with
discharge form (multipart), acceptance and discrepancy forms, exceptions with the resolve form, invoice form, receipts and balance with the
receipt form (multipart), closure checks with the close button. Page forms post to the same paths without `/api` and redirect back.
Sample files: `app/samples/DGT-2027-027-discharge-record-FICTIONAL.pdf`, `...-bank-statement-full-FICTIONAL.pdf`,
`...-bank-statement-part-FICTIONAL.pdf` (USD 10,000,000), `...-bank-statement-rest-FICTIONAL.pdf` (USD 7,750,000).

## Milestone 4: JARVIS email intake, attachment checks, source-linked drafts, human review and safe retries

JARVIS (VPS 2) is a separate program (`npm run jarvis`, `app/jarvis/`). It has **no database access**: it uses only the
scoped JARVIS API below with a service token. All email is **simulated** (local folders, nothing received or sent).

### Service token
- `Authorization: Bearer TOKEN` on `/jarvis/v1/*`. Token from `JARVIS_SERVICE_TOKEN`, or generated once by the platform into
  `app/.jarvis/service-token` (ignored by Git). Only the SHA-256 hash is stored (`service_tokens`). At start-up the current
  token replaces every other JARVIS token, so changing `JARVIS_SERVICE_TOKEN` stops the old one at once.
- No or wrong token on `/jarvis/v1/*`: 401. Any `Authorization` header on another route (pages, `/api/*`): 403
  `forbidden` ("The JARVIS service token is valid only on the JARVIS API").
- The service account is the user `usr_jarvis` ("JARVIS · service account"): no password, no membership, no sign-in.

### Scoped JARVIS API (`/jarvis/v1`, service token only)
| Route | Purpose |
|---|---|
| `GET /events?after=SEQ&limit=N` | Committed events in order: `{cursor, events:[{id, seq, type, caseId, caseVersion, entityType, entityId, entityVersion, internal, createdAt}]}`. Without `after`: from the platform-kept cursor. Never recipients or bodies. |
| `POST /events/:id/ack` `{result}` | Marks the event handled once (`jarvis_event_acks`), writes one audit entry `event_handled`, moves the cursor. Again: 200 `{duplicate:true}`, nothing new. |
| `POST /heartbeat` `{version, provider, failureMode, mailMode}` | Last heartbeat; after 60 s without one the JARVIS screen shows "offline". `mailMode`: `simulated` (default) \| `gmail-receive` \| `gmail-test` \| `gmail-live`; the JARVIS pages show "Live email" for the Gmail modes. |
| `GET /cases/:id/context` | Status, version, responsible person, next action, request terms, offers and revisions (no invoices, receipts or bank details), people on the case. |
| `GET /documents/:id` | Offer specification sheets only (base64 + SHA-256). Any other document: 403. |
| `POST /inbound` | One email `{providerMessageId, from, to, subject, body, receivedAt, attachments:[{filename, mimeType, contentBase64, check}], simulated}` (`simulated: false` only for mail read from the real Gmail mailbox; recorded in the audit). 201 new, 200 `{duplicate:true}` for a known provider message ID. Answer `{emailId, status: matched|manual_review, caseId, reason}`. |
| `GET /inbound/:id` | The stored email and its original attachments. |
| `POST /tasks` | A task and at most one draft (see below). 201 new, 200 `{duplicate:true}` with the existing task. |
| `GET /notifications/:id` | An approved notification to deliver. Rechecks the recipient's access: lost access marks it failed. |
| `POST /notifications/:id/attempts` `{attemptKey, result, providerMessageId, detail, simulated}` | One delivery attempt per key. `delivered`/`receipt_found` → delivered (once); `timeout`/`refused`/`receipt_missing` recorded; `gave_up` → failed. |
| `GET /admin/backup` | Every table (consistent snapshot) for `npm run backup`. This computer (127.0.0.1) only. |

### Event queue
- `outbox_events` gains `seq` (order), `case_version` (filled by trigger from the case in the same transaction) and `internal`.
  Internal events (`case.seeded`, `inbound.matched`, `jarvis.notification_retry`) have no recipient and never appear in `/dev/outbox`.
- Seed and reset write `case.seeded`; an upgraded milestone 3 database starts the cursor at its newest event.

### Email intake (inbox agent)
- Verified sender = an active user (active membership, approved company) with an active buyer, supplier or seller finance
  assignment on the **one** case ID (`DGT-YYYY-NNN`) named in the subject or text.
- Manual review (operator) when: unknown address; no case ID; more than one case ID; the sender has no assignment on that
  case (same wording whether or not the case exists); an attachment is empty, over 10 MB, not a PDF, or an unreadable PDF.
- Attachments are stored unchanged with SHA-256 (`inbound_attachments`). Nothing from an email changes an offer, revision,
  status, signature, delivery, invoice or payment.
- `POST /api/jarvis/emails/:id/link` `{case_id, sender_user_id, note, expected_version}` (operator): the email continues like a
  verified one (`inbound.matched`). `POST /api/jarvis/emails/:id/dismiss` `{reason, expected_version}` (operator).

### Tasks and drafts (document and operations agents)
| Task kind | Source key (unique with kind) | Seen by | Draft | Reviewer → audience |
|---|---|---|---|---|
| `attachment_check` | `rev:REVISION` | operator, buyer, that offer's company | `correction_request` | buyer → the revision's submitter |
| `revision_comparison` | `rev:REVISION` | operator, buyer, that offer's company | `revision_comparison` | buyer → buyer ("Mark as read") |
| `evidence_received` | `email:EMAIL` | operator, the sender's company (buyer only if the buyer sent it) | `evidence_received` | sender → sender ("Mark as read"; link to submit the next revision with the attachment) |
| `case_handoff` | `CASE@vVERSION` | operator | `case_handoff` | operator → the responsible person |
| `queue_clear` | `CASE:closed` | operator, buyer | none | — |
- The platform decides the source key, visibility and reviewer; JARVIS proposes only text and findings. Broker, revoked and
  unrelated accounts see no JARVIS items; a rival supplier never sees another company's tasks, drafts or emails.
- Each task and draft carries its sources (event, email, attachment, revision, document) and findings
  (`matches` / `differs` / `not_found` / `ok` / `problem`).

### Human review (`/api/jarvis`, signed-in people; same rules on the `/jarvis` page)
- `GET /api/jarvis` the items the signed-in person may see. `?case=ID` for one case.
- `POST /api/jarvis/drafts/:id/approve` `{expected_version, subject?, body?}`: only the assigned reviewer with current case access
  (403 otherwise); stale version 409; already decided 409. Results: `approved` (one `jarvis_notifications` row + one
  `jarvis.notification` outbox message, preview only, in one transaction), `noted` (drafts where reviewer = audience), `superseded`
  (correction no longer needed: the offer is no longer under review on that revision). When the buyer requests the correction
  on the case page, pending correction drafts for that revision become `superseded` in the same transaction; approving one
  afterwards is 409 (already decided). Recipient without access: 409 `recipient_no_access`, draft marked `blocked`, nothing sent.
- `POST /api/jarvis/drafts/:id/reject` `{reason (5–1,000), expected_version}`.
- `POST /api/jarvis/notifications/:id/retry` `{expected_version}` (operator, failed only): queued again with an internal retry event.
- `GET /api/jarvis/attachments/:id`: the sender's company and the operator.
- Offers: `POST /cases/:id/offers` and `.../revisions` accept `specification_document_id` (an emailed attachment of the
  submitting company on this case, not used before) instead of a file. 422 otherwise.

### Delivery and retries (JARVIS)
- Before every send JARVIS asks the simulated provider for a receipt with the notification ID as idempotency key; found →
  `receipt_found`, not sent again. Timeouts and refusals are retried with a doubling wait (`JARVIS_RETRY_BASE_MS`, default
  1 s) up to `JARVIS_MAX_TRIES` (5), then `gave_up` → "Delivery failures and retries" for the operator.
- `SIMULATE_SEND_FAILURE=none|timeout_after_send|refuse` (or the switch on http://localhost:3100).
- An event is acknowledged only after it was handled. `JARVIS_CRASH_AFTER=task_saved` stops JARVIS after a saved task and
  before the ack (restart test); the replay on restart creates nothing new.

### Backup and isolated restore
- `npm run backup` (platform running): `app/backups/backup-DATE/` with `tables/*.json`, `files/...` (every stored document and
  emailed attachment) and `manifest.json` with SHA-256 of each file.
- `npm run restore -- FOLDER`: checks every checksum (any difference: refused), loads into a NEW PGlite folder
  `app/restored/restore-DATE/` (or `RESTORE_DATABASE_URL`, never the working database) and starts that copy on port 3200
  (`RESTORE_PORT`). Sign-ins are not restored.

### Pages
`/jarvis` (all signed-in members with an active membership): JARVIS status, Drafts / approval queue, Incoming tasks, Source
documents; operator also Manual review and Delivery failures and retries. Case page: JARVIS panel. Trade desk: JARVIS counts.
Simulated mailbox: http://localhost:3100 (JARVIS program).

## Milestone 5: first pilot cargo and DGT as broker

Rules: `milestones/m5-pilot-broker/instruction.md`; terms are working assumptions (`decision-log.md`, 4 December 2026).

### Pilot seed `DGT-2027-P01` (added on start-up to an older database; same test password)
| Account | Company | Case role |
|---|---|---|
| Mr WHO · who@mrwho.example | Mr WHO | buyer (company admin) |
| Santos Signatory · signatory@santos.example | Santos | supplier, authorized signatory (company admin) |
| Santos Finance · finance@santos.example | Santos | seller_finance |
| Ronifica Desk · desk@ronifica.example | Ronifica | broker (introducing intermediary) |

Case at "Offer under review": RFQ by Mr WHO (25,000 t, Buenos Aires, 20–30 April 2027, CIF, load Rotterdam terminal), Santos v1 at
USD 745/t with the specification sheet. Mandate `mdt_p01`: Santos pays USD 2.00/t on the accepted quantity; DGT 25 %, Ronifica
75 %; earned at "Payment confirmed"; due 15 days after the value date of the receipt that cleared the balance. The ID does not
match `DGT-2027-NNN`, so new requests keep their numbering (`DGT-2027-028`, ...). JARVIS recognises `DGT-YYYY-PNN` in emails.

### Who sees the brokerage record
- operator, and the payer company's `supplier` / `seller_finance`: everything (`scope: "all"`), including the brokerage history;
- each payee company (here Ronifica, `broker`): its own share and fee only (`scope: "own_share"`);
- everyone else, including the buyer: 403. The buyer's dossier line says only that a seller-paid mandate exists.

### Routes
| Route | Who | Body | Result |
|---|---|---|---|
| `GET /cases/:id/brokerage` | see above | — | mandate, shares, signers, example, accrual, fees, `can.sign`; 404 if no mandate (403 if no case access) |
| `POST /cases/:id/brokerage` | operator | `payer_organization_id`, `rate`, `currency`, `due_days`, `shares[{organization_id, share_pct, label}]` (sum 100, one share DGT, payer not a payee), `terms_note?` | `201 {mandateId, status:"awaiting_signatures"}`; 409 if one exists |
| `POST /cases/:id/brokerage/signatures` | payer's `supplier`, DGT operator, payee's `broker`; once per company | `typed_name`, `confirm` | `201 {mandateStatus, signed, of, simulated:true}`; all signed → `active`; 422 wrong name; 409 twice |
| `POST /cases/:id/brokerage/fees/:feeId/payment` | the payee (operator for DGT, broker for the intermediary) | `bank_reference`, `value_date`, `amount` (= full fee) | `201 {status:"paid", mandateStatus}`; all paid → `settled`; 422 other amount; 409 twice / duplicate reference |

### Rules in other services
- `POST /cases/:id/contract/signatures` by the seller: 409 while the fee agreement is not signed by every party.
- `POST /cases/:id/receipts` that confirms the payment also creates, in the same transaction, one `fee_invoices` row per payee
  (`dgt_invoice` `DGT-FEE-<case>` for DGT, `commission_statement` `COMM-<case>-<PAYEE>` for others) and one preview message
  `brokerage.commission_earned` to the payer's finance. Without an active mandate or with another seller: `not_earned`, no fee.
- Part payments: the record shows the commission accruing pro rata; nothing is due until the payment is confirmed.
- Closure does not wait for the commission. The cargo invoice never includes it.

### Pages
`/cases/:id/brokerage` (terms, fee agreement with signature form, commission and fee payments, history). Case page: brokerage
card for the same people; dossier "Mandate" line for everyone with the dossier.
