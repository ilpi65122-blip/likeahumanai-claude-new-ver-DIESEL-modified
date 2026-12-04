# Milestone 2: private RFQs, offers, corrections and award

Its prompt file is [`instruction.md`](../../instruction.md) at the top of the repo until the owner's yes; after that it
moves into this folder with "Result" and "What was decided" filled in.

| File | What |
|---|---|
| `TEST-RESULTS.md` | Every test with passed / failed, which database it ran on, browser checks, and what is simulated or untested |
| `../../app/SETUP-WINDOWS.md` | PowerShell steps, section 5b walks through this milestone |
| `../../app/docs/api-contract.md` | Routes, accounts and what each may do (section "Milestone 2") |

What works: a buyer company admin creates a private request for quotation and invites named people of approved companies;
each invited supplier sees only the request and its own offer; offers are submitted, revised and withdrawn, and every
revision is kept unchanged; the buyer compares current revisions by price, delivery basis, freight, validity, payment terms
and specification sheet; the buyer returns a revision with a reason, which assigns the supplier the correction; a revision
without a sheet, returned, replaced, withdrawn or past its validity cannot be selected; selecting a revision locks one award
to it, and the other suppliers see only "Not selected". Case `DGT-2027-027` follows workflow steps 1 to 3 and stops at
"Offer selected"; contract signatures are milestone 3.
