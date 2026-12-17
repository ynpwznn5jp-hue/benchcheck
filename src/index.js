// Entry points named in manifest.yml: `handler` serves the issue panel, the other exports are
// the Rovo actions (also exposed as MCP tools).
import Resolver from '@forge/resolver';
import * as service from './service.js';

const panelIssue = (req) => req.context.extension.issue.key;
const panelReport = (req) => service.getReport(panelIssue(req), req.context.cloudId);

// The panel shows `error` in place; a thrown error would only reach it as a generic failure.
const forPanel = (fn) => async (req) => {
  try {
    await fn?.(req);
    return { ok: true, data: await panelReport(req) };
  } catch (e) {
    console.error(e);
    return { ok: false, error: e.message };
  }
};

const resolver = new Resolver();
resolver.define('getReport', forPanel());
resolver.define(
  'linkProtocol',
  forPanel((req) => service.linkProtocol(panelIssue(req), req.payload.pageRef)),
);
resolver.define(
  'recordOutcome',
  forPanel((req) => service.recordOutcome(panelIssue(req), req.payload.outcome, req.payload.lessons)),
);
resolver.define(
  'logDeviation',
  forPanel((req) => service.logDeviation(panelIssue(req), req.payload.text)),
);
resolver.define(
  'resolveDeviation',
  forPanel((req) => service.resolveDeviation(panelIssue(req), req.payload.id)),
);

export const handler = resolver.getDefinitions();

// The agent passes the issue key when the person names one; on an issue page it comes from context.
const actionIssue = (payload) => payload.issueKey || payload.context?.jira?.issueKey;
const actionReport = (payload, context) =>
  service.getReport(actionIssue(payload), payload.context?.cloudId || context?.cloudId);

// An agent can read a returned error and tell the person what went wrong.
const forAgent = (fn) => async (payload, context) => {
  try {
    return await fn(payload, context);
  } catch (e) {
    console.error(e);
    return { error: e.message };
  }
};

export const getPreflightReport = forAgent(async (payload, context) => {
  const { verdict, summary, checks, askFirst } = await actionReport(payload, context);
  return { verdict, summary, checks, askFirst };
});

export const getRunHistory = forAgent(async (payload, context) => {
  const { protocol, history } = await actionReport(payload, context);
  return { protocol: protocol?.title ?? null, history };
});

export const logDeviation = forAgent(async (payload) => {
  await service.logDeviation(actionIssue(payload), payload.text);
  return { logged: true };
});

export const recordRunOutcome = forAgent(async (payload) => {
  await service.recordOutcome(actionIssue(payload), payload.outcome, payload.lessons);
  return { recorded: true };
});

export const linkProtocol = forAgent(async (payload) => {
  await service.linkProtocol(actionIssue(payload), payload.pageRef);
  return { linked: true };
});

// Jira workflow validator: add it to the "Start run" transition and a Hold blocks the move.
// When the check itself fails it blocks too, because a false "Ready to run" is the worst answer.
export const validateStart = async (args) => {
  try {
    const blockers = await service.getStartBlockers(args.issue.key);
    if (blockers.length === 0) return { result: true };
    return { result: false, errorMessage: `BenchCheck says Hold. ${blockers.join(' ')}` };
  } catch (e) {
    console.error(e);
    return {
      result: false,
      errorMessage: 'BenchCheck could not check this run. Open its BenchCheck panel and try again.',
    };
  }
};
