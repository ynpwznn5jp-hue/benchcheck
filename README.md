# BenchCheck

A pre-flight check for lab experiments, built on Atlassian Forge for Jira and Confluence. Entry for Codegeist 2026.

Before a run starts, BenchCheck puts the context that prevents repeat failures on the experiment's Jira ticket and gives one verdict: **Ready to run**, **Review first** or **Hold**.

- **Protocol drift.** Each recorded run snapshots the version of its Confluence protocol. BenchCheck lists every edit since the last *successful* run, with who made it, when, and their change note.
- **Open deviations block.** A deviation logged on any run puts every later run of that protocol on Hold until someone resolves it.
- **The last run failed.** Flagged, with its lesson.
- **Lessons and history.** Every earlier run's outcome and lesson, newest first.
- **Ask first.** The assignee of the last successful run, then the protocol's authors from Teamwork Graph.

The same checks are available to a **Rovo agent** (ask "Is EXP-2 ready to run?") and as **MCP tools**.

## Install

Use the installation link from the Codegeist submission. Install on Jira, then connect Confluence on the same site when prompted.

## Try it

1. In Confluence, create a page to act as a protocol.
2. On a Jira issue, open the app menu (hexagon icon under the title) and add **BenchCheck**. Paste the page URL or ID and click **Link**. Record the run as Succeeded with a lesson.
3. Edit the Confluence page and add a version note.
4. On a second issue, add BenchCheck and link the same page: **Review first**, with the edit listed. Log a deviation.
5. On a third issue, link the same page: **Hold**. Resolve the deviation on the second issue and the hold lifts.
6. In Rovo, switch to the BenchCheck agent and ask "Is <issue key> ready to run?"

## How it's built

- `manifest.yml`: `jira:issuePanel` (UI Kit), `rovo:agent`, `rovo:skill`, `rovo:mcp`, five actions. Jira required, Confluence optional.
- `src/core/report.js`: the verdict logic, pure and unit-tested (`npm test`).
- `src/service.js`: operations shared by the panel and the agent actions.
- `src/atlassian.js`: Jira, Confluence (page versions) and Teamwork Graph calls, all made as the current user.
- `src/store.js`: Forge key-value storage for runs and deviations.
- `src/frontend/index.jsx`: the issue panel.
- `skills/preflight-review/SKILL.md`: the agent's playbook.

Runs on Atlassian: no external servers, no data leaves the platform, no personal data stored. See [PRIVACY.md](PRIVACY.md).

## Develop

Requires Node 22.23.4+ or 24.22.1+ and the Forge CLI.

```bash
npm install
npm test
forge register
forge deploy
forge install
```

Don't add `"type": "module"` to `package.json`: Forge's bundler then mis-imports `@forge/resolver` and functions fail with "out_namespaceObject is not a constructor".

## Support

Open an issue on this repository.

## License

MIT
