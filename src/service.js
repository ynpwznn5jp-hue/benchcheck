// The operations behind both the issue panel and the Rovo actions.

import * as atlassian from './atlassian.js';
import { buildReport, OUTCOMES, parsePageRef, startBlockers, summarize } from './core/report.js';
import * as store from './store.js';

async function ensureRun(issueKey) {
  const stored = await store.getRun(issueKey);
  if (stored) return stored;
  const issue = await atlassian.getIssue(issueKey);
  return { issueKey: issue.issueKey, summary: issue.summary, outcome: 'planned' };
}

// A run in the index can outlive its ticket, or sit in a project this user can't see.
async function assigneeOf(issueKey) {
  try {
    return (await atlassian.getIssue(issueKey)).assignee;
  } catch {
    return null;
  }
}

async function loadProtocolContext(protocolId, cloudId) {
  const [protocol, stored, contributors] = await Promise.all([
    atlassian.getProtocol(protocolId),
    store.runsForProtocol(protocolId),
    atlassian.getContributors(cloudId, protocolId),
  ]);
  // Who ran each experiment is read from the ticket's assignee on every load and never stored,
  // so the app keeps no personal data of its own.
  const runs = await Promise.all(stored.map(async (run) => ({ ...run, ranBy: await assigneeOf(run.issueKey) })));
  const lists = await Promise.all(runs.map((run) => store.getDeviations(run.issueKey)));
  const deviations = Object.fromEntries(runs.map((run, i) => [run.issueKey, lists[i]]));
  return { protocol, runs, deviations, contributors };
}

export async function getReport(issueKey, cloudId) {
  const run = await ensureRun(issueKey);
  const context = run.protocolId
    ? await loadProtocolContext(run.protocolId, cloudId)
    : { protocol: null, runs: [], deviations: {}, contributors: [] };
  const report = buildReport({ run, ...context });
  return {
    ...report,
    summary: summarize(report),
    run: context.runs.find((r) => r.issueKey === issueKey) ?? run,
    protocol: context.protocol,
    deviations: context.deviations[issueKey] ?? [],
  };
}

export async function linkProtocol(issueKey, pageRef) {
  const pageId = parsePageRef(pageRef);
  if (!pageId) throw new Error('That does not look like a Confluence page link or ID.');
  const protocol = await atlassian.getProtocol(pageId);
  if (!protocol) throw new Error('Could not read that page. Is Confluence connected, and can you view it?');
  const run = await ensureRun(issueKey);
  if (run.protocolId && run.protocolId !== pageId) await store.removeRunFromProtocol(run.protocolId, issueKey);
  await store.saveRun({ ...run, protocolId: pageId, protocolTitle: protocol.title });
  await store.addRunToProtocol(pageId, issueKey);
}

export async function recordOutcome(issueKey, outcome, lessons) {
  if (!OUTCOMES.includes(outcome)) throw new Error(`Outcome must be one of: ${OUTCOMES.join(', ')}.`);
  const run = await ensureRun(issueKey);
  if (!run.protocolId) throw new Error('Link a protocol before recording an outcome.');
  // Snapshot the protocol version this run followed. Later drift is measured from here.
  const protocol = await atlassian.getProtocol(run.protocolId);
  const now = outcome === 'planned' ? null : new Date().toISOString();
  await store.saveRun({
    ...run,
    outcome,
    lessons: (lessons ?? '').trim(),
    runDate: now?.slice(0, 10) ?? null,
    ranAt: now,
    protocolVersionAtRun: protocol?.currentVersion ?? run.protocolVersionAtRun ?? null,
  });
}

export async function logDeviation(issueKey, text) {
  const description = (text ?? '').trim();
  if (!description) throw new Error('Describe the deviation.');
  // Fails here, before anything is saved, if the ticket doesn't exist or the user can't see it.
  await ensureRun(issueKey);
  const deviations = await store.getDeviations(issueKey);
  deviations.push({
    id: crypto.randomUUID(),
    text: description,
    resolved: false,
    createdAt: new Date().toISOString(),
    resolvedAt: null,
  });
  await store.saveDeviations(issueKey, deviations);
  try {
    await atlassian.addComment(issueKey, `BenchCheck deviation logged: ${description}`);
  } catch (e) {
    console.warn('Deviation saved, but the comment failed:', e.message);
  }
}

export async function resolveDeviation(issueKey, id) {
  const deviations = await store.getDeviations(issueKey);
  const deviation = deviations.find((d) => d.id === id);
  if (!deviation) throw new Error('Deviation not found.');
  deviation.resolved = true;
  deviation.resolvedAt = new Date().toISOString();
  await store.saveDeviations(issueKey, deviations);
}

// For the workflow validator. Reads only app storage, because a validator has no user to act as.
export async function getStartBlockers(issueKey) {
  const run = (await store.getRun(issueKey)) ?? { issueKey };
  const runs = run.protocolId ? await store.runsForProtocol(run.protocolId) : [];
  const lists = await Promise.all(runs.map((r) => store.getDeviations(r.issueKey)));
  const deviations = Object.fromEntries(runs.map((r, i) => [r.issueKey, lists[i]]));
  return startBlockers({ run, runs, deviations });
}
