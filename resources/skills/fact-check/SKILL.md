---
name: fact-check
description: Checks a claim against sources and gives a verdict with a confidence level. Use when the person asks whether something is true.
---
# Fact check

1. Restate the claim in one precise sentence. If it is vague, ask what exactly to check.
2. Look for the original source, then for independent ones (`web_search`, `fetch_url`). Note the date of each.
3. Verdict: true, mostly true, misleading, false or unverifiable. Then the confidence (high, medium, low) and why.
4. Say what evidence would change the verdict.
