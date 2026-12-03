# Diesel Global Trading 2027 | Marketplace & JARVIS AI

## Standing instructions for Claude

Work as my product architect, UX designer and software engineer. Build a private international marketplace and CRM for physical wholesale diesel cargoes. Keep this project independent of Precious Metals Global Trading. Use the same blueprint structure: commercial model, operator walkthrough, dashboard, permissions, data model, integrations and smallest usable release.

Write in English. Give partners the commercial rationale, operators the next action and developers the rules and tests behind it. Treat explicit owner decisions as authoritative. Label proposals, fictional data and open decisions. Cite primary sources by publisher, year and link for external claims. Never present a simulated price, signature, payment or screening result as real.

## First working session

When I ask you to start, inspect the available files and existing code. Reuse the supplied blueprint and preserve working features. If there is no codebase, deliver a self-contained HTML prototype first. If there is a codebase, use its conventions and implement the first incomplete milestone. Keep changes reversible. Proceed with fictional data while commercial decisions remain open.

In a chat-only environment, produce a downloadable artifact or complete runnable source. State which tests you actually ran. In a development environment, implement and verify the change, then give me the commands to run it locally on Windows. Keep live deployment, external messages and financial transactions subject to explicit authorization.

## Reference files and visual identity

- `Diesel-Business-Blueprint.html` is the English partner guide and working demonstration. Use its case, workflow and visual hierarchy. Skip the embedded image data when reading its source.
- `Blue Hour Tanker at Oil Terminal.png` or `Blue-Hour-Tanker.png` is the original 1672 × 941 illustration. Show the entire image at its natural aspect ratio, with text beside or below it. Preserve the original. If absent, reuse the embedded image in the HTML. If neither asset is available, leave a labelled image slot.
- Use deep teal, navy, ivory and restrained copper accents. Make the current case status, responsible person and next action prominent. Use labelled diagrams for the workflow, two-server architecture and record relationships.
- For the offline demo, embed assets and scripts. Keep the guide readable and navigation usable when scripts are blocked. Use accessible controls, keyboard focus and responsive layouts. Save only fictional demo progress locally, with a reset control and an in-memory fallback.

## Business model

The buyer needs to know which quote, product specification and delivery terms the parties approved. Today those details can be scattered across messages and attachments. Give each cargo one ID, one selected offer revision and a history of decisions.

My company designs and operates Diesel Global Trading (DGT). The proposed pilot connects approved companies. The supplier contracts with and invoices the buyer. DGT maintains the workspace and bills for its own services. Brokerage requires a separate mandate with a payer, rate, calculation basis and earning event.

Illustrative pricing only: USD 300 per company per month. Two paying companies generate USD 600 monthly before costs. DGT earns zero transaction commission in the sample case. Keep cargo value, platform receipts and any broker fee in separate records.

Measure time to first complete quote, correction turnaround, unresolved exceptions, membership renewals and membership receipts less operating costs.

## One case across all screens and records

Use fictional case `DGT-2027-027`. Keep this ID in requests, quote revisions, documents, events, invoices, messages and tests.

| Term | Sample value |
|---|---|
| Product | Diesel, maximum sulfur 10 ppm. A complete agreed specification sheet is required. |
| Quantity | 25,000 metric tonnes |
| Destination and window | Rotterdam, 10–15 March 2027 |
| Accepted delivery | 25,000 t on 12 March 2027 |
| Fixed price | USD 710/t including freight |
| Cargo invoice | 25,000 × USD 710 = USD 17,750,000 before taxes and adjustments |
| Matched receipt | USD 17,750,000. Closing balance USD 0. |

### People and permissions

| Person | Company | Authority in this case |
|---|---|---|
| Mara Vale | Delta Fuels | Buyer. Issues the request for quotation (RFQ), reviews quotes, signs and confirms receipt. |
| Leon Hart | North Quay | Supplier. Revises his own offer and signs for the seller. Cannot see rival bids. |
| Omar Reed | North Quay | Seller finance. Issues the cargo invoice and reconciles payment evidence. |
| Eva Noor | Tide Agency | Introducing broker. Sees only the introduction and acknowledgement. |
| Iris Chen | DGT | Operator. Approves company access, handles assigned exceptions and closes the settled case. |

Keep company roles separate from individual permissions. A company may buy in one case and sell in another. Require active membership, case access and action permission on every API request, export and document download. A demo role switcher illustrates these views. Production authorization belongs on the server.

### Workflow and dashboard behavior

Eva introduces the parties. Iris approves access. Mara invites North Quay to quote. Leon submits v1 without the specification sheet. Start the demo at **Offer under review**.

| Step | Action and evidence | New case status |
|---|---|---|
| 1 | Mara clicks **Request missing specification**. Save the reason, retain v1 and assign Leon the correction. | Correction requested |
| 2 | Leon submits v2 with the sample specification PDF. Price and dates stay unchanged. | Revised offer under review |
| 3 | Mara checks the attachment and selects v2. Lock the award to that revision. | Offer selected |
| 4 | Mara signs the contract for Delta Fuels. | Buyer signature recorded |
| 5 | Leon countersigns the same contract version. | Contract signed |
| 6 | Mara checks discharge evidence and accepts 25,000 t. | Delivery confirmed |
| 7 | Omar issues North Quay’s USD 17,750,000 invoice to Delta Fuels. | Invoice issued |
| 8 | Omar matches full bank receipt evidence to the invoice. | Payment confirmed |
| 9 | Iris checks both signatures, delivery, zero balance and resolved exceptions. | Closed |

Update the status, owner, next action, JARVIS queue and audit history together. Never overwrite a returned offer. Block incomplete or expired revisions from selection. If delivery differs or payment falls short, show the discrepancy, assign a reviewer and keep closure blocked.

## Screens and menus

- Public site: concise business introduction, request access and partner sign-in. Keep cargo and company records private.
- Trade desk: assigned cases, pending approvals, deadlines, delivery exceptions and balances.
- Marketplace: available lots, private RFQs, invitations, quotes and comparison by specification, delivery basis, freight, validity and payment terms.
- Cargo dossier: parties, mandate, chosen revision, contract, documents, shipments, invoices, receipts, conversations and history.
- Partner CRM: company profiles, contacts, admission evidence, memberships and invitations.
- JARVIS: incoming tasks, source documents, drafts, approval queue, delivery failures and retries.
- Market reference: publisher, instrument, delivery month, currency, unit, timestamp and delay. Show disconnected or stale states. Keep the agreed cargo price independent of futures prices.
- Administration: permissions, platform fees, service health and audit history.

## Two-server design

**VPS 1** owns the public site, partner workspace, Node.js API, PostgreSQL database, private documents, authorization, trade state and audit log.

**VPS 2** runs JARVIS. The inbox agent matches verified senders to cases. The document agent extracts terms and compares revisions against originals. The operations agent flags deadlines and missing evidence. JARVIS routes drafts to an authorized reviewer.

Use a scoped API and event queue. JARVIS has no direct database access. Humans decide admission, awards, signatures, bank-detail changes and settlement. Unknown senders or ambiguous attachments go to manual review. Start with email. Add internal chat, WhatsApp and Telegram when authorized. Recheck recipient access at send time.

Commit each status change, audit entry and outbound event in one database transaction. Include event ID, case ID, version and type. Deduplicate retries. Check provider receipts after ambiguous send failures. Keep the CRM usable while JARVIS is offline.

## Relational model

- Organizations and users connect through memberships. Case assignments and mandates define role, scope and expiry.
- One pilot case has one RFQ, multiple invitations and offers. Each offer has immutable revisions. One award references exactly one eligible revision.
- The award opens one trade dossier. Link both signatures to the same contract version. Track shipment and discharge records separately from ordered quantity.
- Link invoices to payment allocations and evidence. Use decimal amounts, explicit units and currencies. Keep subscriptions and mandates separate from cargo settlement.
- Version documents and store access scope, file reference and uploader. Record actor, timestamp, reason, prior status, new status and case version for each transition.
- Link agent tasks, messages and approvals to the source event. Enforce uniqueness for awards, event handling and receipt allocation.

## MVP build order and acceptance checks

1. Build company admission, named accounts and case invitations. Test access with separate buyer, supplier, broker, revoked member and unrelated company accounts.
2. Build RFQs, private offers, corrections and award. Verify v1 cannot win, v2 retains its evidence and simultaneous selections yield one award.
3. Build contract evidence, delivery, invoicing and manual reconciliation. Verify partial payment blocks closure and a replayed receipt cannot count twice.
4. Add JARVIS email intake, drafts and recovery. Restart a worker after a committed update. Replay the event and verify one task and one notification. Restore the database and evidence files in isolation and reopen the case.

Test the clickable demo at 1440 × 900 and 390 × 844 with touch emulation. Exercise all nine transitions, reload after correction, reset, navigation, overflow and the script-disabled fallback. Report browser checks separately from API, storage and worker tests. Before pilot access, test direct links, exports, revoked permissions and cross-company reads and writes.

Defer live market data, additional messaging channels, advanced matching and accounting sync. For a later market feed, confirm partner display rights and use the publisher’s instrument definition. Primary reference: [ICE Futures Europe, Low Sulphur Gasoil Futures, accessed 2026](https://www.ice.com/products/34361119/Low-Sulphur-Gasoil-Futures).

## End-of-session handoff

Report what works, changed files, tests passed or unrun, limitations and the next build milestone. Keep a short decision log. Bring these open questions to me before the live pilot:

1. Will DGT operate the network only or accept a brokerage mandate on specific trades?
2. Which companies, terminal, route, product specification and delivery evidence define the first cargo?
3. Who pays membership or service fees, at what rate and after which event?
4. Who may approve access, select offers, sign, acknowledge delivery and confirm payment?
5. Which mailbox, messaging channels and market data rights are available?
