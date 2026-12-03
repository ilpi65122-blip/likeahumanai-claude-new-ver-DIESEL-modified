## Harness agreement — Diesel Global Trading 2027

This repo uses the harness from my course repo
(https://github.com/ilpi65122-blip/likeahumanai-claude-new-ver), changed a little for
the Diesel project. Course history and notes: see `harness-notes.md`. "I" means the project owner.

This file says **how** we work (who, when, files, Git). The **business rules** (roles,
permissions, cargo workflow, JARVIS, acceptance tests) are in the source folder and load here:

@Diesel-Global-Trading-2027/CLAUDE.md

On a business question the source folder wins. On a process question (who decides,
where to work, when to commit) this file wins.

### 1 Systems

- Claude Code: I do the work here.
- My Windows PC: the app runs here locally (Node.js, PostgreSQL). Nothing is deployed.
- GitHub: only stores the record of the work.

### 2 Current pipeline

- I choose the next milestone, in the order of `Diesel-Global-Trading-2027/CLAUDE-PROJECT-INSTRUCTIONS.txt`.
- The prompt file `instruction.md` in this folder says what the milestone includes, what "working" means, how the design should look, and which source files to read.
- Claude builds the milestone (the app in `app/`) from the prompt file while I do something else.
- I try the app once on my PC and say yes or no.
- The finished milestone is saved to GitHub.

### 3 Handoff artifacts

| Artifact | Source of truth | Updated by | Used next by |
|---|---|---|---|
| Source folder (business rules, project instructions, prototype, PDF, images) | `Diesel-Global-Trading-2027/` | Me (Claude may propose a change; I approve) | Every session |
| Prompt file | `instruction.md` at the top of the repo = the current job (open now: milestone 1). A finished job's prompt file is in its own folder, such as `milestones/m1-admission/instruction.md`. | Claude, I approve | The build session (a fresh session) |
| Prompt file template | `.claude/skills/write-prompt-file/formats/instruction-template.md` | Claude, I approve | Claude, to start the next milestone's prompt file with me |
| Source reader helper (reads one source file, changes no files) | `.claude/agents/source-reader.md` | Claude, I approve | The build session, when the prompt file's "Agents" names it |
| Helper prompt templates (source reader, test writer, checker) | `.claude/skills/write-prompt-file/prompts/` | Claude, I approve | The build session, to brief each helper |
| The app (code, migrations, seed data, tests, Windows setup) | `app/` on GitHub `main` | Claude | Me, to try it once and say yes or no; the next milestone |
| Milestone record (prompt file, README, test results) | `milestones/<milestone>/` on GitHub `main` | Claude | Me; the next milestone's session |
| Decision log and open questions | `decision-log.md` | Claude writes, I decide | Every session |
| My yes or no | The commit on `main` (I say it in the chat) | I give it, Claude records it | Claude, to merge into `main` |
| Prototype (kept, not changed) | `Diesel-Global-Trading-2027/Diesel-Business-Blueprint.html` | Nobody | A session that needs the design, case or workflow |

- Sources Claude can always open: all files are in this repo. The PDF and the big HTML are read by the source reader, so the build session does not fill up with them.
- Old chats cannot be read by a fresh session, so decisions go into files.
- `Diesel-Global-Trading-2027/Archive/` holds older designs. Do not build from them.
- The repo copy of `Diesel-Global-Trading-2027/` is the one to use. The folder it was copied from
  (`Documents\Codex\2026-11-29\new-chat-2\`) is an old copy: if I change a source file, I change it here.
- What has run and what is untested (December 2026): the prompt file `instruction.md` was handed to a
  fresh helper once; its questions were fixed in the file. Not run yet for Diesel: the `/write-prompt-file`
  skill, a reuse of the template for a second milestone, and the three helper prompt templates.
  The next skill to make, once milestone 1 shows which steps repeat: one for building a milestone.

### 4 Simplify

- Design wishes and acceptance tests go into the first prompt, so there is no second round.
- I do not watch Claude work; I come back when it is finished.
- The prompt is saved in a file, so I do not explain the same things again.
- The work ends by saving the finished milestone to GitHub, which also records my approval.
- The course pipeline with its loop and waits: `harness-notes.md`, "2 Current pipeline".
- Parked: does a small fix need the whole pipeline? Decide when the pipeline feels too heavy or too light.

### 5 Responsibility

- I choose the milestone.
- I tell Claude the design; Claude writes it into the prompt file and decides the rest.
- Claude builds the milestone on its own, without stopping to ask.
- Claude tests the finished milestone first, then I give the final yes or no.
- Claude saves the milestone to GitHub right after my yes.
- Off until I say so in the chat: live messaging (email, WhatsApp, Telegram), payments,
  deployment, real market data. Claude builds them only as clearly labelled simulations.
- No secrets in the repo: only `.env.example`. Never real passwords, keys, bank or card numbers.
  All people, companies and amounts are fictional (case `DGT-2027-027`).
- Every report says what is real (database-backed, tested) and what is simulated or untested.
- Browsers: Claude checks the app in the built-in browser pane on localhost. My Chrome only if I ask;
  then Claude and its helpers open pages only in new tabs and close only the tabs they opened.
  They never reuse or close my own tabs.

Living documents, who updates them and when:
- `instruction.md` (current job): Claude writes it with me before the milestone is built; Claude fills in "Result" and "What was decided" right after my yes; when the job is finished, Claude moves it into the milestone's folder with a "Finished job" line at the top.
- The app files in `app/`: Claude, while building, before my yes.
- The README and test results in the milestone's folder: Claude, when the milestone is saved.
- `decision-log.md`: Claude, at the end of each milestone (decisions made, open questions for me).
- `.claude/skills/write-prompt-file/formats/instruction-template.md`: Claude, when a handoff or a test finds a gap; I approve before it goes to main.
- `CLAUDE.md`: Claude, when a pipeline step or an artifact's home changes; I approve.
- Never rewritten (history): commits, `harness-notes.md`, finished prompt files.
- Never changed by Claude without my yes: `Diesel-Global-Trading-2027/`.

### 6 Repo

- I work alone, with more than one Claude session at the same time.
- Each session works in its own worktree (its own folder and branch), created by the Claude desktop app.
- I try the app on my PC first; a change goes into `main` only after my yes.
- After my yes, Claude commits under the same git name and email as the earlier commits (see `git log`; git on this computer has none set) and pushes the branch straight to `main`. I then run `git pull` in my main folder.
- One task and its own files per session; two sessions never get the same file.
- Never commit `.env`, `node_modules/`, database files or logs (see `.gitignore`).
