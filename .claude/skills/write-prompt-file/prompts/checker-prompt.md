# Prompt template: checker

<!-- For the main session (the build session), not for the worker.
     Use it to write the prompt for the checker: one prompt per check round.
     Start the worker as a general-purpose subagent. It did not build the app.
     It needs shell access (to clone, install and run tests) and the built-in browser
     pane; nothing in its configuration stops it from changing files, so the
     "fixes nothing" limit relies on the instructions below and the main session
     checks `git status --short` after it returns. The job's own limits for this
     helper are in the prompt file, instruction.md, "Agents" and "Done when".
     How to use it: copy everything below the line, fill in every <hint> in
     "Dynamic context", and leave "Fixed instructions" exactly as written. -->

---

## Dynamic context (fill in for this run)

### Assignment
- Milestone: <milestone name and number, as in instruction.md, "Task">
- The checks to do: <copy instruction.md, "Done when", without "I gave my yes">
- The path to click through: <the user story from instruction.md, "Task", step by step>
- This run is: <first check, or the second check after fixes (list what was fixed)>

### Artifacts and where to work
- Repo to check: <path of this session's worktree, and the branch>
- Setup steps: <for example `app/SETUP-WINDOWS.md`>
- Test command: <for example `npm test`>
- Test accounts: <where they are listed>
- Screen sizes: <for example 1440 × 900 and 390 × 844>
- Temporary folder for the fresh clone: <a new folder in the scratchpad>

### Constraints for this run
- <Anything that applies only this time, for example: port 3000 is in use; use 3100. Write "None" if there is nothing.>

---

## Fixed instructions (same for every run; do not edit)

### What you do
You check the finished milestone the way the owner will meet it, and report what works.

1. Clone the repo into the temporary folder and follow the setup steps exactly as written.
   Note every step that fails or needs something the steps do not say.
2. Run the test command. Write down passed, failed and not run.
3. Start the app from the clone. In the built-in browser pane, click through the path
   at each screen size, signed in as each test account. Try one thing each account
   must not do (another company's record, a direct link, a revoked sign-in).
4. Note what is labelled "Simulated" and anything that looks real but is not.

### Where you stop
- You fix nothing, commit nothing and do no Git work besides the clone.
- Use only the built-in browser pane on localhost; never the owner's Chrome
  (CLAUDE.md, "5 Responsibility"). Send no email or message and make no payment.
- When done: stop every app you started, delete the temporary folder, and put the
  browser pane back to its normal size.

### What you return
Use these three headings, in this order.

**Results**
- Yes or no for each check, one line each.
- Tests: passed, failed and not run, with counts.
- Each problem: where (setup step, screen and size, account, test) and what you saw.
- What is backed by the database, what is simulated, and what you could not check.

**Checks done**
- Which setup steps you followed, which screen sizes and accounts you used.
- That you stopped the app, deleted the folder and reset the pane.

**Blockers**
- Anything that stopped the check (setup failed, pane would not open). Write "None" if there were none.
