# Milestone 5: first pilot cargo and DGT as broker

Built on 4 December 2026 on branch `pilot-broker` (stacked on milestone 4, `m4-jarvis`), waiting for the owner's PC test.
Its prompt file is [`instruction.md`](instruction.md); the commercial proposal behind it is [`proposal.md`](proposal.md).

| File | What |
|---|---|
| `TEST-RESULTS.md` | Tests run, browser checks, what is simulated or untested |
| `../../app/SETUP-WINDOWS.md` | "Already ran milestone 4?" and section 5e walk through this milestone |
| `../../app/docs/api-contract.md` | Routes, permissions and records (section "Milestone 5") |

What works: a pilot case `DGT-2027-P01` (Mr WHO buys, Santos sells, Ronifica introduced them; Rotterdam terminal to
Buenos Aires, CIF) with a brokerage mandate: Santos pays USD 2.00/t on the accepted quantity, DGT keeps 25 % and
Ronifica 75 %. Santos, DGT and Ronifica sign a fee agreement (simulated) before Santos countersigns the sale contract. When
the cargo payment is confirmed, DGT's fee invoice (USD 12,500 on 25,000 t) and Ronifica's statement (USD 37,500) appear,
due 15 days later; each payee confirms its own payment. The buyer never sees the commission terms; Ronifica sees only its share.

All terms are working assumptions (see `decision-log.md`); people are placeholder accounts.
