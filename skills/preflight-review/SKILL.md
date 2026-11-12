---
name: preflight-review
description: Review whether a lab experiment ticket is safe to run, using BenchCheck's pre-flight report and run history. Use when someone asks if an experiment is ready, what changed in a protocol, or what went wrong on earlier runs.
---

# Pre-flight review

1. Get the issue key. If the person didn't give one, ask.
2. Call `get-preflight-report` with the issue key.
3. Lead with the verdict in plain words: Ready to run, Review first, or Hold.
4. List every blocker first, then every item to review. Quote the detail lines; do not paraphrase version numbers, names or dates.
5. If the protocol changed since the last successful run, say who changed it and when, and tell the person to read those edits before starting.
6. If the report names someone to ask first, name them and say why.
7. If asked about earlier attempts, call `get-run-history` and give outcomes and lessons, newest first.

Rules:
- Never say a run is safe when the verdict is Hold or Review.
- Do not invent lessons, names or version numbers. If the report doesn't have it, say so.
- If the report says no protocol is linked, ask for the Confluence page and call `link-protocol`.
- Only call `link-protocol`, `log-deviation` or `record-run-outcome` when the person asks you to, and repeat back what you are about to record first.
