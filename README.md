# BenchCheck

[![CI](https://github.com/ynpwznn5jp-hue/benchcheck/actions/workflows/ci.yml/badge.svg)](https://github.com/ynpwznn5jp-hue/benchcheck/actions/workflows/ci.yml)

A pre-flight check for lab experiments, for Jira and Confluence. Built on Atlassian Forge for Codegeist 2026.

A failed experiment can cost weeks, and many failures repeat an earlier one: someone edited the protocol since it last worked, or a problem from last time was never fixed. Labs that keep protocols in Confluence and track runs as Jira tickets already have the information that would have caught it. BenchCheck puts it on the ticket before the run starts and gives one verdict: Ready to run, Review first or Hold.

![An experiment ticket on Hold because an earlier run has an unresolved deviation](docs/hold.png)

[Two-minute demo video](https://youtu.be/U80HMGaIbaI)

## What it checks

| Check                                                 | Result                                                                |
| ----------------------------------------------------- | --------------------------------------------------------------------- |
| No protocol linked                                    | Hold                                                                  |
| An unresolved deviation on any run of this protocol   | Hold                                                                  |
| The protocol was edited since the last successful run | Review first, listing each edit with its author, date and change note |
| The most recent run failed                            | Review first, with its lesson                                         |
| The protocol has never worked                         | Review first                                                          |
| The protocol page can't be read                       | Review first                                                          |
| None of the above                                     | Ready to run                                                          |

Drift is measured from the last run that succeeded, not the last run. If the last run failed, the version it followed is a suspect, not a baseline.

A Jira workflow validator can enforce the Hold: add it to the transition that starts a run, and a ticket on Hold can't move until the protocol is linked and every deviation is resolved.

The panel also shows the lessons from earlier runs and who to ask first: the assignee of the last successful run, then the people who wrote the protocol (from Teamwork Graph).

A Rovo agent answers the same question in chat ("Is EXP-2 ready to run?") and can link a protocol, log a deviation or record an outcome when asked. The same five actions are declared as MCP tools.

## Install

Use the installation link in the Codegeist submission. Install on Jira, then connect Confluence on the same site when prompted.

## Try it

1. In Confluence, create a page to act as the protocol.
2. On a Jira issue, open the apps menu under the title and choose BenchCheck. Paste the page URL and click Link, then record the run as Succeeded with a lesson.
3. Edit the Confluence page and give the edit a version note.
4. On a second issue, link the same page. It says Review first and lists the edit. Log a deviation.
5. On a third issue, link the same page. It says Hold. Resolve the deviation on the second issue and the hold lifts.
6. In Rovo, pick the BenchCheck agent and ask "Is <issue key> ready to run?"
7. Optional: in your project's workflow, add the **BenchCheck pre-flight** validator to the transition that starts a run (for example To Do to In Progress). While a ticket is on Hold, Jira refuses the move and says why.

## How it's built

`src/core/report.js` is the verdict logic. It has no Forge imports and is unit-tested. `src/service.js` holds the operations shared by the issue panel (`src/frontend/index.jsx`) and the Rovo actions, `src/atlassian.js` makes the Jira, Confluence and Teamwork Graph calls, and `src/store.js` is Forge key-value storage. `manifest.yml` declares the panel, the agent, its skill (`skills/preflight-review/SKILL.md`), the MCP module and the five actions.

Every call runs as the signed-in user, so nobody sees a page or ticket through BenchCheck that they couldn't open themselves. There are no outside servers, and names are read live and never stored. See [PRIVACY.md](PRIVACY.md).

## Limits

- Drift looks at the 50 most recent versions of a protocol page.
- The MCP tools are declared and deploy cleanly, but have only been exercised through the Rovo agent so far, not from an outside MCP client.
- The workflow validator checks only the Hold reasons (no protocol, an open deviation), from app storage. A Jira workflow validator runs with no signed-in user, so protocol drift and a failed last run stay advice on the panel.

## Develop

Needs Node 22 or later and the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/).

```bash
npm install
npm run check    # lint, type check and unit tests
forge register   # once, to create your own app ID
forge deploy
forge install
```

[AGENTS.md](AGENTS.md) has the working rules for this code, including the one Forge bundler trap to avoid.

## License

MIT. Questions and bugs: open an issue.
