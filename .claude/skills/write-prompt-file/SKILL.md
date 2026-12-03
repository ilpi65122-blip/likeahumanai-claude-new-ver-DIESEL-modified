---
name: write-prompt-file
description: Phase 2 of my Diesel pipeline. Write the prompt file instruction.md for the next milestone with me, from .claude/skills/write-prompt-file/formats/instruction-template.md, then push it to main after my yes. Use when I start a new milestone, such as private RFQs and offers after company admission.
---

# Write the prompt file

Purpose, starting conditions, intended result, steps and decisions are set.

## Purpose
Turn my choice of milestone and my wishes for it into one complete prompt file,
so a fresh session can build it without stopping to ask
(CLAUDE.md, "2 Current pipeline" and "4 Simplify").

## Starting conditions
Check all of these before starting. If one is missing, say which and stop.
- No job is open: there is no `instruction.md` at the top of the repo.
  If there is one, a job is already open: stop and tell me.
  Exception: if `instruction.md` exists only in this worktree and is not on GitHub `main`,
  it is my unfinished draft. Continue from it (see "Failure and recovery").
- I have named the milestone. I choose it (CLAUDE.md, "5 Responsibility"); the order is in
  `Diesel-Global-Trading-2027/CLAUDE-PROJECT-INSTRUCTIONS.txt`.
- I have said my design wishes and what my key word means (for example "working").
- The template `.claude/skills/write-prompt-file/formats/instruction-template.md` exists.
- The source folder `Diesel-Global-Trading-2027/` exists with `CLAUDE.md` and `CLAUDE-PROJECT-INSTRUCTIONS.txt`.

## Intended result
- One new file: `instruction.md` at the top of the repo, copied from the template,
  with every `<hint>` filled in.
- "Result" and "What was decided" stay empty. Claude fills them in at the end of the job.
- Nothing else in the repo changes.

## Artifacts and templates
Open each template from its one home. Do not copy its text into this file.

| Artifact this phase makes | Template (its one home) | Where the finished artifact is saved |
|---|---|---|
| The prompt file | `.claude/skills/write-prompt-file/formats/instruction-template.md` | `instruction.md` at the top of the repo; after my yes, also on GitHub `main` |
| The record of my yes on the prompt file | No template (a git commit) | The commit on GitHub `main` |

## Must still be true at the end
- The template, finished prompt files (in `milestones/*/instruction.md`), the source folder
  `Diesel-Global-Trading-2027/` and history files (`harness-notes.md`) are unchanged.
- Every decision is in the file, not only in the chat.
- The milestone is not started. That is the next phase.

## Steps
Each step says what it reads, what it does, what it leaves behind, and what decides the next action.
**Stop and ask me** marks the points where Claude waits for me.

### 1. Check the start
- **Reads:** "Starting conditions" above; GitHub `main`.
- **Does:** `git fetch origin`, then `git ls-tree --name-only origin/main instruction.md`.
  If this branch is behind, `git merge --ff-only origin/main`.
- **Leaves:** the branch up to date with `main`. No files changed.
- **Next:**
  - `instruction.md` is on `main`: a job is open. **Stop and ask me.** Tell me its title (first line).
    Claude does not start a second job ("Task lifecycle"); I decide whether to finish that job first.
  - `instruction.md` is only in this worktree: it is my draft. Go to step 4 and continue it.
  - Neither: go to step 2.

### 2. Ask me for what is missing
- **Reads:** the headings and `<hints>` in `.claude/skills/write-prompt-file/formats/instruction-template.md`;
  what I already said in this chat; `decision-log.md` (open questions that may block this milestone).
- **Does:** for each heading I have not answered, **stop and ask me** one question.
  Show me the heading, its hint, and the answer the last finished milestone gave
  (the newest `milestones/*/instruction.md`) if it has that heading.
  Headings under "Claude decides" are not asked; Claude decides them.
  "Where to work" and the commit line of "After my yes" are not asked either: Claude fills them
  by pointing to CLAUDE.md, "6 Repo", as the template's hints say. I see them in step 6.
  "Not allowed yet" is not asked: it repeats CLAUDE.md, "5 Responsibility", unless I authorized
  something in this chat.
- **Leaves:** my answers, in the chat.
- **Next:** all headings answered or left to Claude: step 3.

### 3. Check the sources
- **Reads:** the source files named in my step 2 answers (at least `Diesel-Global-Trading-2027/CLAUDE.md`,
  `CLAUDE-PROJECT-INSTRUCTIONS.txt`, the prototype HTML and the blueprint PDF).
- **Worker and prompt:** one `source-reader` subagent per source file (`.claude/agents/source-reader.md`).
  Write each one's prompt from `.claude/skills/write-prompt-file/prompts/source-reader-prompt.md`:
  keep "Fixed instructions" as they are, and fill "Dynamic context" from my step 2 answers
  (the milestone, what it includes, the file). `instruction.md` does not
  exist yet, so where a blank points to it, use my answer instead. A blank my answers do
  not cover: write "Not known", never a guess.
- **Before launch:** all of these are true, or **stop and ask me**:
  every file exists (`ls`); the subagent file and the prompt template exist.
  Claude runs `git status --short` and keeps the result to compare with after.
- **Runs in parallel:** the readers, one per file. Nothing else runs while they read.
- **Collects and checks:** each reader returns the three headings in the template's
  "What you return". For each report Claude checks: all three headings are there;
  the title the reader saw matches the file; the "Results" have at least one item
  for the milestone, or the reader says why not; "Blockers" is "None".
  Then Claude runs `git status --short` again.
- **Cleans up:** `git status --short` must be the same as before the step; readers change no files.
- **Leaves:** for each file: read, or what went wrong; the reports themselves, in the chat,
  for step 4 (for example the acceptance tests and where the sources disagree with my answers).
  Nothing in the repo changes.
- **Git:** none in this step. Only the main session does Git, in step 7.
- **Next:**
  - All read and all checks pass: step 4.
  - A report is missing a heading or does not match its file: start that reader again once,
    alone, with the same prompt. Still wrong: treat it as a file that could not be read.
  - A source disagrees with my answers, or with another source: **stop and ask me**
    which one counts. The answer goes into the file in step 4.
  - A file could not be read: **stop and tell me** which one and what the reader saw.
    I decide: give the file again, or go on without it ("Failure and recovery").

### 4. Fill in the file
- **Reads:** the template (path above); my answers; the reader reports from step 3.
- **Does:** copies the template to `instruction.md` at the top of the repo (or opens my draft)
  and replaces every `<hint>` and the `<!-- -->` note at the top.
  "Result" and "What was decided" keep their headings and stay empty.
- **Leaves:** `instruction.md`, not committed.
- **Next:** step 5.

### 5. Check the file
- **Reads:** `instruction.md`; `git status --short`.
- **Does:** the checks in "Checks and decisions":
  `grep -n "<" instruction.md` finds nothing, and `git status --short` shows only `instruction.md`.
  Then starts the test helper ("Agents") with `instruction.md` as its only starting file.
- **Leaves:** the check results and the helper's list of questions.
- **Next:**
  - A file check fails: fix it, run step 5 again.
  - The helper asks something my answers already cover: fix the file, run step 5 again.
  - The helper asks something only I can answer: **stop and ask me** that question, then step 4.
  - No problems: step 6.

### 6. Show me
- **Reads:** `instruction.md`; the step 5 results.
- **Does:** **stop and ask me** for yes or no. Show me: the link to `instruction.md`,
  what Claude chose itself (under "Claude decides"), and the check results with what
  each does not prove ("Checks and decisions").
- **Leaves:** my yes or no, in the chat.
- **Next:** no: change what I said, then step 5. Yes: step 7.

### 7. Save
- **Reads:** my yes; CLAUDE.md, "6 Repo".
- **Does:** commits only `instruction.md`, under the name and email from `git log -1 --format="%an %ae"`
  (`git -c user.name=... -c user.email=... commit`), then `git push origin HEAD:main`.
- **Leaves:** `instruction.md` on GitHub `main`; the job is open.
- **Next:**
  - Push failed: `git fetch origin`, `git merge --ff-only origin/main`, push once more.
    Fails again: **stop and tell me** why. The file stays in the worktree ("Failure and recovery").
  - Pushed: tell me to run `git pull` in my main folder, then to start a fresh session
    for "build the milestone" with `@instruction.md`. The skill ends here.

## Decisions for this phase

### Artifact lifecycle
- The draft is `instruction.md` itself, at the top of the repo in this session's worktree.
  Claude changes it there until my yes. No separate draft file.
- After my yes it is on `main` and the job is open. What happens to it at the end of the job:
  CLAUDE.md, "5 Responsibility", "Living documents".

### Branch and Git lifecycle
- Work on this session's worktree branch (CLAUDE.md, "6 Repo").
- Bring the branch up to date with GitHub `main` at the start (step 1).
- Commit and push as CLAUDE.md, "6 Repo", says.
- After the push, Claude does nothing with the worktree or branch; the desktop app archives them.
  The next phase gets its own new worktree.

### Task lifecycle
- One job at a time. A job is open from when `instruction.md` reaches `main`
  until it is moved into its milestone folder. Do not start a second one.
- Milestones go in the order of `CLAUDE-PROJECT-INSTRUCTIONS.txt`, unless I choose otherwise.

### Agents
- Source readers, in step 3: one `source-reader` subagent per file, started and checked
  as step 3 says. Each reads one file and changes no files.
- One test helper, in step 5, after the file checks and before I see the file.
- It starts with no memory, reads only `instruction.md` and the files it links to,
  and lists every question it would have to ask before building the milestone.
- It only reads files. It runs no commands and does not use a browser.
- It stops after its report. Claude fixes the gaps it found.

### Checks and decisions
| Check | What it proves | What it does not prove |
|---|---|---|
| No `<hint>` left in `instruction.md` | Every heading is filled in | That the answers are right |
| Only `instruction.md` changed (`git status`) | Nothing else in the repo was touched | — |
| Each source reader's report passes the step 3 checks | Every source file opens and holds what the milestone needs | That the reader copied every rule and test correctly |
| The test helper has no questions | A Claude with no memory can start the next phase without asking | That the design and scope are what I want |
| My yes | The file says what I want | — |

- I choose the milestone and give the yes. Claude decides the rest and lists its choices
  in its message (CLAUDE.md, "5 Responsibility").

### Failure and recovery
- **A source file is missing or unreadable:** tell me which one and ask me to add it again.
  Note the result under "Can Claude open them?" and go on.
- **The push to main fails:** bring the branch up to date with `main` and push once more.
  If it fails again, stop and say why. The file stays safe in the worktree.
- **The session ends before my yes:** the draft stays in that session's worktree.
  I reopen the same session and run `/write-prompt-file` again; it continues from the draft.
- **The session ends during step 3:** the readers stop too. They changed no files, so
  there is nothing to undo in the repo. Step 3 runs again from the start.
