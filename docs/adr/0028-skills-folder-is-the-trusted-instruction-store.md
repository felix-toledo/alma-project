---
status: proposed
---

# Skills live in a folder of Alma's own, which is a trusted-instruction store with few doors

Alma's skills (spec 056) are folders with a `SKILL.md` in the open Agent Skills format, kept in `%APPDATA%\Alma\skills\`. The model sees only each skill's name and description in the prompt and loads the body with `load_skill` (or the person forces it with `/name`). What a skill says is read as the person's own instruction, with no filter on its words. That is safe only because the folder can be written through four doors: the Skills tab, `create_skill` / `edit_skill` / `delete_skill` after an approval card, a reviewed import (saved off), and the copy of the starter skills shipped in the app. The coordinator reads the folder; only `main` writes it. No file tool and no shell command of an agent may write there (P-4 of the plan states what that means for a shell).

## Why

The owner asked on 2026-12-10 for skills "like Claude has", in the app and not in the repository, with Alma able to write them after the person approves (spec 056 D2, D3, D9, D14). A skill is a standing instruction, so the folder that holds it is the most privileged text in the product: anything that can write there can steer every later run. The decision is to make the doors few and visible instead of filtering words, which cannot work against a model.

## Considered options

- **Skills inside the vault.** Rejected: the vault is plain Markdown that agents write with `save_knowledge` and the nightly dream edits ([0006](0006-vault-as-plain-markdown.md), [0023](0023-nightly-dream-unreviewed-memory-consolidation.md)); a skill there would be writable by an agent without a card. A vault can also be per company.
- **A `.claude/skills`-style folder inside each working folder.** Rejected: it would be per project and inside the area the file tools may write.
- **Alma's own folder, written only by `main` (chosen).** One place, outside the working folders, with a single writer.
- **Filtering the text of a skill for injection.** Rejected: no filter can tell an instruction from a story; the defense is where text may come from.

## Consequences

- Text that arrives from outside (a web page, a mail, a channel message, a vault fragment, an attachment) cannot create or edit a skill on its own; creating always asks and never offers "Always allow".
- A shell can build a path at run time, so no check on a command's text can promise that a command cannot reach the folder. The defenses are the text check, the rule that such a command never gets "Always allow", and 004's rule that `exec` asks. This is a recorded residual risk (RISKS.md), not a claim of impossibility.
- A skill may carry scripts (owner's choice), but a script is never run by Alma on her own and a starter skill never carries one.
- The open format means a skill made for Claude or another tool imports unchanged; Alma-only facts (on or off, starter bookkeeping, the per-agent limit) live in settings, not in the file.
- The folder is a second place, besides the profile's instructions and the global instructions, where the person's text reaches the provider (disclosed in the privacy text).
