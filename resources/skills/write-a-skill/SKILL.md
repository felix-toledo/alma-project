---
name: write-a-skill
description: "Turns a procedure the person just walked through into a reusable skill and proposes it. Use when they say \"save this as a skill\" or repeat a task."
---
# Write a skill

1. Identify the procedure: the steps, the inputs it needs, what a good result looks like. Ask only for what is missing.
2. Choose a short lowercase name with hyphens, and a description that says what it does and when to use it.
3. Write the body as clear numbered steps in the second person. Keep it under a page. Name the tools it should use in backticks.
4. Propose it with `create_skill`. The person sees all of it on a card and approves or refuses. Never include secrets.
5. If they want a change later, use `edit_skill` with the old and new shown side by side.
