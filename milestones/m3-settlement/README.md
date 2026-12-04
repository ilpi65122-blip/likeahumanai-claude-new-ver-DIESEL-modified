# Milestone 3: contract, delivery, invoice, payment matching and closure

Finished job, approved by the owner on 4 December 2026. Its prompt file, with "Result" and "What was decided"
filled in, is [`instruction.md`](instruction.md) in this folder.

| File | What |
|---|---|
| `TEST-RESULTS.md` | Every test with passed / failed, which database it ran on, browser checks, and what is simulated or untested |
| `../../app/SETUP-WINDOWS.md` | PowerShell steps; section 5c walks through this milestone |
| `../../app/docs/api-contract.md` | Routes, permissions and records (section "Milestone 3") |

What works: once the buyer selects a revision, the case becomes a cargo dossier and contract v1 is drafted from that
revision. The buyer signs, then the supplier countersigns the same version (simulated signatures). The supplier records
discharge evidence; the buyer confirms the quantity, or reports a discrepancy that the operator resolves with an agreed
quantity. Seller finance issues the invoice, calculated by the server, and matches bank receipt evidence to it; the open
balance shows everywhere it matters, a short payment opens an exception and a replayed bank reference counts once. The
operator closes the case only when both signatures, delivery, a zero balance and no open exception are in place. The rival
supplier sees only "Not selected". Case `DGT-2027-027` now runs all nine workflow steps to "Closed".

Next milestone (owner's choice): JARVIS email intake, drafts and recovery.
