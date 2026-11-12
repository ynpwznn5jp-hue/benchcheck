import Resolver from '@forge/resolver';
import * as service from './service.js';

// ---- Issue panel -----------------------------------------------------------------------------
const resolver = new Resolver();
const issueKeyOf = (req) => req.context?.extension?.issue?.key;
const safely = (fn) => async (req) => {
  try {
    return { ok: true, data: await fn(req) };
  } catch (e) {
    console.error(e);
    return { ok: false, error: e.message };
  }
};
const report = (req) => service.getReport(issueKeyOf(req), { cloudId: req.context?.cloudId });

resolver.define('getReport', safely(report));
resolver.define('linkProtocol', safely(async (req) => {
  await service.linkProtocol(issueKeyOf(req), req.payload.pageRef);
  return report(req);
}));
resolver.define('recordOutcome', safely(async (req) => {
  await service.recordOutcome(issueKeyOf(req), req.payload.outcome, req.payload.lessons, req.context?.accountId);
  return report(req);
}));
resolver.define('logDeviation', safely(async (req) => {
  await service.logDeviation(issueKeyOf(req), req.payload.text);
  return report(req);
}));
resolver.define('resolveDeviation', safely(async (req) => {
  await service.resolveDeviation(req.payload.issueKey || issueKeyOf(req), req.payload.id);
  return report(req);
}));

export const handler = resolver.getDefinitions();

// ---- Rovo actions (also exposed as MCP tools) --------------------------------------------------
const keyFrom = (payload) => payload.issueKey || payload.context?.jira?.issueKey;
const action = (fn) => async (payload, context) => {
  try {
    return await fn(payload, context);
  } catch (e) {
    console.error(e);
    return { error: e.message };
  }
};

export const getPreflightReport = action(async (payload, context) => {
  const r = await service.getReport(keyFrom(payload), { cloudId: payload.context?.cloudId || context?.cloudId });
  return { verdict: r.verdict, summary: r.summary, checks: r.checks, askFirst: r.askFirst };
});

export const getRunHistory = action(async (payload, context) => {
  const r = await service.getReport(keyFrom(payload), { cloudId: payload.context?.cloudId || context?.cloudId });
  return { protocol: r.protocol?.title || null, history: r.history };
});

export const logDeviation = action(async (payload) => {
  await service.logDeviation(keyFrom(payload), payload.text);
  return { logged: true };
});

export const recordRunOutcome = action(async (payload, context) => {
  await service.recordOutcome(keyFrom(payload), payload.outcome, payload.lessons,
    payload.context?.accountId || context?.accountId);
  return { recorded: true };
});

export const linkProtocol = action(async (payload) => {
  await service.linkProtocol(keyFrom(payload), payload.pageRef);
  return { linked: true };
});
