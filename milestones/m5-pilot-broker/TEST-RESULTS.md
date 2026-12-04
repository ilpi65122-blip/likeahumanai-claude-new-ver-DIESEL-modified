# Milestone 5 test results (4 December 2026)

## Automated tests (Vitest + Fastify inject, PGlite in memory)
`npm test` in `app/`: **38 files, 734 tests, all passed** (716 from milestones 1–4, 18 new in
`tests/acceptance/m5-pilot-broker.test.ts`). Not run on a real PostgreSQL server (`TEST_DATABASE_URL`) in this session.
`npm run typecheck`: no errors.

New tests cover: pilot seed (parties, route, v1 with sheet); demo case has no mandate; new request still `DGT-2027-028`;
who sees the record (operator, Santos signatory and finance: all; Ronifica: own share; buyer, other company, demo broker: 403;
anonymous: 401); operator-only mandate creation and validation (shares 100 %, DGT included, once); fee agreement signers
(buyer and seller finance refused, wrong name 422, twice 409); seller countersign blocked until all signed; part payment
accrues 50 % with no fee; full payment creates DGT USD 12,500 and Ronifica USD 37,500 due 2027-05-25 and one preview
message to Santos Finance; cargo invoice unchanged (USD 18,625,000, balance 0); closure not blocked; fee payments only by
the payee, full amount, once; brokerage page for Ronifica and refused for the buyer; signature by plain form post.

## Browser checks (Playwright, Chrome, against `npm start` with a fresh PGlite folder, DGT_TODAY=2026-12-10)
Desktop 1440 × 900 and phone 390 × 844 (touch). Screens in the project files, `milestone-5/screens/`:
01 Santos case page with the brokerage card · 02 brokerage record before signing · 03 after Santos signs ·
04 seller countersign refused with the reason · 05 Ronifica's own-share view on the phone · 06 Iris sees DGT's fee invoice
and Ronifica's statement after payment · 07 buyer's dossier line · 08 Ronifica's statement on the phone.
Lower cards fade in as you scroll (the existing restyle), so full-page captures can show them blank; they appear on scroll.

## Simulated or untested
- Fee agreement and contract signatures are typed names, not legally binding. No money moves; payments are recorded evidence.
- No live email: messages are in the local preview only.
- Not tested on the owner's Windows PC yet; not tested with JARVIS running against the pilot case.
- Not built: four-eyes admission, bank-detail changes, membership fee billing (not charged on the first cargo).
