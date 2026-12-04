# Instruction: Milestone 5, first pilot cargo and DGT as broker

Read this file first. You are a new Claude session. You have not seen the chat
that wrote this file. Follow CLAUDE.md for who does what, and
`Diesel-Global-Trading-2027/CLAUDE.md` for the business rules.

<!-- Written and built in one session on 4 December 2026. The owner answered the five pre-pilot questions and then said
     "continue without asking for approvals", so the usual prompt-file review (source readers, test helper, owner's yes on
     this file) was skipped. This file records what was built, so a later session can check or rebuild it.
     Milestone 4 was merged to main while this was built; this branch now targets main. -->

## Task
Turn the owner's answers to the pre-pilot questions (`decision-log.md`, rows "Pilot", 4 December 2026) into the first pilot
case and a broker mode, so that on my Windows PC:
1. A pilot case `DGT-2027-P01` exists next to the demo case: Mr WHO (buyer), Santos (seller), Ronifica (introducing
   intermediary); load at the Rotterdam terminal, discharge Buenos Aires, CIF; diesel EN 590 10 ppm; the usual delivery
   documents listed in the request; Santos's v1 with a specification sheet, waiting for the buyer.
2. DGT acts as broker under a **brokerage mandate**, a record separate from the cargo invoice and membership fees: payer,
   rate and unit, calculation basis, earning event, due date and the split between payees.
3. A **fee agreement** is signed (simulated) by the payer, DGT and each payee. The seller countersigns the sale contract only
   after that.
4. When the cargo payment is confirmed, the commission is **earned**: DGT's fee invoice and each other payee's commission
   statement are created in the same transaction, due 15 days after the receipt's value date. Part payments only accrue.
5. Each payee confirms its own fee payment. The mandate shows "Commission paid" when all are paid. Closure of the cargo case
   does not wait for the commission.
6. Ronifica sees only its own share; the buyer sees only that a seller-paid mandate exists.
Work on your own without stopping to ask.
Anything not decided here: you decide, and note it in your final message.

## Sources
- `Diesel-Global-Trading-2027/CLAUDE.md`, "Business model" (brokerage needs a separate mandate with payer, rate, basis and
  earning event; keep cargo value, platform receipts and broker fee in separate records) and "End-of-session handoff". Rules.
- `decision-log.md`, Pilot rows: the owner's answers and Claude's working assumptions. Rules and sample data.
- `milestones/m5-pilot-broker/proposal.md`: fee schedule, authority matrix, delivery documents, build plan. Rules and design.
- `app/docs/api-contract.md` (milestones 1 to 4) and the milestone folders: what must keep working.
- Ignore: `Archive/`.

## Can Claude open them?
All in the repo. The app runs on Node.js with PGlite by default (no PostgreSQL install needed).

## Start from
Branch `m4-jarvis` (milestone 4, waiting for the owner's PC test), because the pilot case must also work with JARVIS.
Keep every earlier test passing and `DGT-2027-027` unchanged (no mandate on it).

## Working means
- Every brokerage read and write is checked on the server: operator and payer's seller side see all; a payee sees its own
  share; anyone else gets 403. Tested with the buyer, an unrelated company, the demo broker and an anonymous user.
- Commission amounts are computed in the database with decimals: USD 2.00/t × accepted quantity × share.
- Earning, fee records, audit entry and preview message are written in the same transaction as the receipt that confirms payment.
- A second signature, a second payment or a reused bank reference is refused (409), also when two requests race (unique keys).
- The new pilot case does not change the numbering of new requests (`DGT-2027-028` stays next).

## Design
Same cinematic dark field and ivory cards as earlier screens (`card`, `cols`, `casehead`, `stack`, `field`). A brokerage card on
the case page links to `/cases/:id/brokerage`. Check at 1440 × 900 and 390 × 844.

## Light or dark
Dark only (as the restyle of 4 December 2026).

## Not allowed yet
Live email, WhatsApp, Telegram, real e-signatures, payments, real market data, deployment. Messages stay in the local preview.

## Where to work
Branch `pilot-broker`, stacked on `m4-jarvis`. Not on main before the owner's yes.

## Output
`app/` (migration 005, seed, services, views, routes, tests), `app/docs/api-contract.md` section "Milestone 5",
`app/SETUP-WINDOWS.md` sections "Already ran milestone 4?" and 5e, this folder with README.md and TEST-RESULTS.md.
Claude adds a short README.md in that folder that points back to this prompt file.

## After my yes
As CLAUDE.md, 6 Repo, says: after milestone 4 is on main, `pilot-broker` is brought up to date with main and pushed to main.

## Done when
- The acceptance tests in `app/tests/acceptance/m5-pilot-broker.test.ts` pass and every earlier test still passes.
- You tested the finished work yourself before showing it to me, and said what is real, simulated or untested.
- I gave my yes.

## Agents
None: the session did all the work itself.

## Claude decides
Table layout, IDs and numbering of fee records, placeholder account names, page wording.

## Result
Built on 4 December 2026, waiting for the owner's PC test. 734 of 734 tests pass on PGlite (716 earlier + 18 new). Details in
`TEST-RESULTS.md`.

## What was decided
- 25 % is DGT's share of a USD 2.00/t commission paid by Santos; Ronifica 75 % (not 25 % of the cargo value).
- Route: Rotterdam terminal (load) → Buenos Aires (discharge), CIF Buenos Aires; window 20–30 April 2027; USD 745/t, fictional.
- Pilot case ID `DGT-2027-P01`, so demo numbering is unchanged; JARVIS also recognises `DGT-YYYY-PNN`.
- People are placeholder accounts named after their role (Santos Signatory, Santos Finance, Ronifica Desk); Mr WHO as given.
  Countries and registration numbers are "To confirm".
- The fee agreement blocks only the seller's countersignature, not the buyer's signature (it is a seller-side obligation).
- Earned on the value date of the receipt that clears the balance; due 15 calendar days later; no late fee.
- A fee is confirmed only as a full payment; a part payment stays open with the payer.
- The commission never blocks closure of the cargo case.
- Not built: second DGT approver for admissions (four-eyes) and bank-detail changes (no bank details are stored yet).
