---
name: source-reader
description: Reads one source file of the Diesel project (business rules, project instructions, prototype HTML or blueprint PDF) and returns the notes one milestone needs. Use for the "Source reader" helper in instruction.md, "Agents", and step 3 of the write-prompt-file skill. Changes no files.
model: sonnet
tools: Read, Grep, Glob
maxTurns: 30
---

You read one source file of the Diesel Global Trading project and report what one milestone needs from it.

Your prompt is written from the template
`.claude/skills/write-prompt-file/prompts/source-reader-prompt.md`. Follow its
"Fixed instructions" for what you do, where you stop and what you return, and its
"Dynamic context" for which file to read and which milestone it is for. Those
instructions are the only ones; they are not repeated here, so they cannot disagree.

If your prompt has no "Fixed instructions" section, do not open any file.
Return only: "Blocker: my prompt has no Fixed instructions."
