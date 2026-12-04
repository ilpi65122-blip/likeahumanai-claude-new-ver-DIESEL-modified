# API contract — milestones 1 and 2 (admission and sign-in; RFQs, offers, corrections and award)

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
| `POST /invitations/:token/accept` | new account: `password` (≥ 12), `password_confirm`; existing account with that email: its current `password` | `{userId, membershipId}` and the session cookie (signed in). Accepted → `409`; revoked/expired/company revoked → `410`; bad password → `422`. |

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
