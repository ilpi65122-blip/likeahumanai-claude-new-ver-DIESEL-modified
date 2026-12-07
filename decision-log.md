# Decision log

Short record of decisions and open questions, kept by Claude at the end of each milestone
(CLAUDE.md, "5 Responsibility", "Living documents"). I make the decisions; Claude writes them down.
Details of each milestone are in its prompt file, `milestones/<milestone>/instruction.md`, "What was decided".

## Decisions

| Date | Milestone | Decision | Who |
|---|---|---|---|
| 2026-12-03 | Harness | The course harness is used for this project, changed for an app built in milestones. | Me |
| 2026-12-03 | Harness | Source files live unchanged in `Diesel-Global-Trading-2027/`; the app goes in `app/`. | Me |
| 2026-12-03 | Harness | Live messaging, payments, deployment and real market data stay off until I authorize them. | Me |
| 2026-12-04 | M1 | Milestone 1 (company admission and partner sign-in) approved after the run on my Windows PC. | Me |
| 2026-12-03 | M1 | Local database is PGlite (PostgreSQL in WebAssembly) by default; real PostgreSQL through `DATABASE_URL`. Tests run on both. | Claude |
| 2026-12-03 | M1 | Stack: Node.js + TypeScript (tsx), Fastify, server-rendered pages without JavaScript, plain SQL migrations, Vitest. | Claude |
| 2026-12-03 | M1 | Applicants use a private status link instead of an account; partners join only through named invitations. | Claude |
| 2026-12-03 | M1 | A revoked member can sign in but is refused every company and case record, from the next request on. | Claude |
| 2026-12-03 | M1 | Rival supplier-side companies never see another company's quote, offer document, history entries or introduction. | Claude |
| 2026-12-03 | M1 | Two companies cannot share a name; such an application is rejected with a reason. | Claude |
| 2026-12-04 | M2 | Milestone 2 (private RFQs, offers, corrections and award) approved after the run on my Windows PC. | Me |
| 2026-12-04 | M2 | One RFQ per case; a new request opens a new case. Only invited companies quote, one offer each, with revisions that are never changed. | Claude |
| 2026-12-04 | M2 | A returned, replaced, withdrawn, expired or sheet-less revision cannot be selected; one award per request, enforced by the database. | Claude |
| 2026-12-04 | M2 | Each supplier sees only its own offer and history; the not-selected message names no winner and no price. | Claude |
| 2026-12-04 | M2 | The operator sees all offers but takes no buying or selling decision; seller finance sees its own company's offer, read only. | Claude |
| 2026-12-04 | M3 | Milestone 3 (contract, delivery, invoice, payment matching and closure) approved after the run on my Windows PC. | Me |
| 2026-12-04 | M3 | The award drafts one contract version; both simulated signatures point to that version, one per side, enforced by the database. | Claude |
| 2026-12-04 | M3 | Discharge records add up; a quantity that differs from the contract can only be reported as a discrepancy, which the operator resolves with an agreed quantity. | Claude |
| 2026-12-04 | M3 | Invoice amount = accepted quantity × contract price, computed by the server. A bank reference counts once; a short payment opens an exception. | Claude |
| 2026-12-04 | M3 | Only the operator closes, and only with both signatures, confirmed delivery, balance 0 and no open exception. | Claude |
| 2026-12-04 | Design | Cinematic restyle approved and merged: dark blue-hour field on every page, CSS 3D motion (route flyover, opened-up offer, revision sheets, partner globe), looping animations, cursor spotlight and card tilt. Styling and markup only; no business rule changed. | Me |
| 2026-12-04 | Design | The Content-Security-Policy now allows scripts from the app itself only (`script-src 'self'`, was `'none'`), for `public/spotlight.js`, which only moves the light. Inline and outside scripts stay blocked; every page works without it. | Claude |
| 2026-12-04 | M4 | Milestone 4 (JARVIS email intake, drafts, review, safe retries, backup and restore) merged on my instruction to continue without approvals; not run on my PC. | Me |
| 2026-12-04 | M4 | JARVIS is a separate program with no database access: a service token opens only `/jarvis/v1`; events are acknowledged after handling and unique keys make replays harmless. | Claude |
| 2026-12-04 | M4 | Email stays simulated (a mailbox folder). Unknown or ambiguous senders, case IDs and attachments go to the operator's manual review; emails never change an offer or status. | Claude |
| 2026-12-04 | M4 | Each draft has one named reviewer; approval rechecks the recipient's access and creates exactly one notification; a receipt check comes before every send. | Claude |
| 2026-12-04 | M4 | Backup is a folder with SHA-256 checksums; restore goes only into a separate copy on port 3200. | Claude |
| 2026-12-04 | Pilot | DGT runs the network and also acts as broker on the first pilot cargo, under a separate brokerage mandate. | Me |
| 2026-12-04 | Pilot | First cargo: Ronifica (intermediary), Santos (seller), Mr WHO (buyer); terminal Rotterdam; route Buenos Aires; product diesel; usual delivery documents. | Me |
| 2026-12-04 | Pilot | Santos pays the fee; 25 %; due 15 days after the trigger event. Claude to propose the details. | Me |
| 2026-12-04 | Pilot | JARVIS uses my "ilpi" mailbox (address to confirm). WhatsApp, Telegram and live market prices wanted later; I hold the rights. Still off until I authorize them. | Me |
| 2026-12-04 | Pilot | I asked Claude to continue without asking for approvals; Claude's proposals below are working assumptions I can change. | Me |
| 2026-12-04 | Pilot | Fee: Santos pays a USD 2.00/t commission on the accepted quantity, from the cargo proceeds; DGT 25 % (USD 0.50/t), Ronifica 75 %. Earned when the cargo payment is confirmed; due 15 days later; pro rata on part payment; none if not delivered. Membership not charged on the first cargo. | Claude |
| 2026-12-04 | Pilot | Authority: DGT operator approves companies; only the buyer selects offers; named signatories of buyer and seller sign the sale contract; Santos, DGT and Ronifica sign the fee agreement; the buyer confirms delivery on the discharge report and terminal receipt; seller finance confirms cargo payment; DGT confirms its fee payment; only the operator closes. Full matrix in `milestones/m5-pilot-broker/proposal.md`. | Claude |
| 2026-12-04 | Pilot | Route assumed Rotterdam (load) → Buenos Aires (discharge), CIF Buenos Aires, diesel EN 590 10 ppm, 25,000 t ± 5 %, fictional price USD 745/t, April 2027. | Claude |
| 2026-12-04 | Pilot | JARVIS mailbox for live email: ilpi65122@gmail.com. Recorded in `app/.env.example` (`JARVIS_LIVE_MAILBOX`); email stays simulated, nothing connects to or sends from it until I authorize live email. | Me |
| 2026-12-04 | M5 | Pilot built on branch `pilot-broker` (on top of milestone 4): case `DGT-2027-P01`, brokerage mandate, fee agreement before the seller's countersignature, fee invoice and commission statement when the cargo payment is confirmed, payee-only views. Waiting for my PC test. | Claude |
| 2026-12-04 | M5 | Pilot people are placeholder accounts named after their role; countries and registration numbers "To confirm". Four-eyes admission and bank-detail changes are not built yet. | Claude |
| 2026-12-04 | Pilot | Delivery documents: commercial invoice, bill of lading, quality and quantity certificates, certificate of origin, manifest, notice of readiness, discharge report, terminal receipt. | Claude |
| 2026-12-07 | JARVIS email | Go-ahead to connect JARVIS to the real Gmail mailbox ilpi65122@gmail.com ("go" in the project chat). | Me |
| 2026-12-07 | JARVIS email | Gmail through IMAP/SMTP with a Google app password kept only in my `.env`. Simulated mailbox stays the default (`JARVIS_MAIL_MODE=simulated`). | Claude |
| 2026-12-07 | JARVIS email | JARVIS reads only inbox mail with "DGT" in the subject from the day it is switched on, and only labels it (`JARVIS-processed`); it deletes, moves and marks nothing. | Claude |
| 2026-12-07 | JARVIS email | Sending has three steps: `off` (default, still simulated), `test` (only to the JARVIS mailbox), `live` (only to an allowlist). Every message still needs a person's approval on the platform. | Claude |
| 2026-12-07 | Security | Pre-pilot security review. Fixed: the local demo controls ("Simulate as", Reset, message preview with private links) now answer only to a request from this computer that did not pass through a proxy and uses a local host name, and are off when `HOST` is a network address (`DEV_PREVIEW=true` with such a `HOST` refuses to start). | Claude |
| 2026-12-07 | Security | Fixed: sign-in redirect accepts only paths on this site (`/\host` refused); downloads use a safe `Content-Disposition` (quotes, line breaks, accents); CSV export neutralises spreadsheet formulas; unknown emails take as long as wrong passwords; the invitation form for an existing account counts wrong passwords under the sign-in lockout; a changed JARVIS service token replaces the old one at start-up; HSTS when `COOKIE_SECURE=true`; the JARVIS mailbox page answers on localhost only. Tests: `app/tests/acceptance/security-review.test.ts`. | Claude |

## Open questions for me (before the live pilot)

Questions 1–5 from `Diesel-Global-Trading-2027/CLAUDE.md` were answered on 2026-12-04 (see the Pilot rows above).
Claude's assumptions I can still change:

1. 25 % read as DGT's share of the commission, not 25 % of the cargo value (about USD 4.4 million).
2. Route direction Rotterdam → Buenos Aires.
3. Live email for JARVIS from ilpi65122@gmail.com: needs my go-ahead and a way to connect (for example a Gmail app password or Google sign-in) in the channels milestone.
4. Real names, countries and registration numbers for Ronifica, Santos and Mr WHO, and who signs for each.
5. Channels milestone (real mailbox, WhatsApp, Telegram, live prices): needs provider accounts (WhatsApp Business Platform,
   a Telegram bot, a licensed price feed) and my go-ahead before anything is sent or shown live.

## Open questions from milestone 1

6. Rival-bid privacy was added from "Leon cannot see rival bids". Is hiding the introduction from rival suppliers what you want too?
7. Which admission evidence must an application carry for the real pilot? The sources name none, so milestone 1 asks for company, country, registration number, website, commercial role, contact and a trading summary.
8. Milestone 1 was checked on Linux only. Please confirm it runs on your Windows PC, or tell me what failed.

## Open questions from milestone 2

9. When a buyer invites a company to quote, the list offers any active person at any approved company, including broker or finance staff. Should it list only people with a supplier role?
10. The sample offers expire on 31 January 2027 and the request deadline is 15 January 2027. After those dates the demo offers cannot be selected unless `DGT_TODAY` is set. Keep these dates?

## Open questions from milestone 3

11. Should a small delivery difference (for example ±0.5 %) be accepted without an exception? Today any difference needs a reported discrepancy.
12. Signatures are typed names. When should a real electronic signature service be considered, and which one?
13. Uploaded bank statements are stored but not read. Should a person or JARVIS later compare the amount in the PDF with the typed amount?

## Open questions from milestone 4

14. Which real mailbox and mail provider should JARVIS use for the pilot, and which address do partners write to? (Also open question 5.)
    Partly answered 7 December 2026: Gmail ilpi65122@gmail.com, built behind `JARVIS_MAIL_MODE=gmail`. Still open: a
    separate address for partners (a personal mailbox mixes private mail), and which addresses go on the live allowlist.
20. The Gmail connection was tested against a fake Gmail only. Please run `npm run jarvis:check-gmail` and section 5f of
    `app/SETUP-WINDOWS.md` on your PC and tell me what fails.
15. May JARVIS later use an outside AI service to read documents and draft messages? Today its checks are plain rules.
16. After the award, Leon can get both the platform's step message and a JARVIS reminder that Iris approves. Keep both, or let JARVIS reminders replace step messages?
17. Milestone 4 was not run on your Windows PC. Please try section 5d of `app/SETUP-WINDOWS.md` and tell me what fails.

## Open questions from the security review (2026-12-07)

18. Before partners reach the app from the internet: it needs HTTPS in front (then `COOKIE_SECURE=true`, `DEV_PREVIEW=false`), a rate limit per address on sign-in and "Request access", and a way for a person to reset a forgotten password. None of this is built; deployment stays off until you say so.
19. Sessions last 12 hours and end only on sign-out or expiry. Should revoking a membership also sign the person out everywhere (today their pages are refused at once, but the session stays)?
