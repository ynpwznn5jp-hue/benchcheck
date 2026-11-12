// The operations behind both the issue panel and the Rovo actions.
import { buildReport, parsePageRef, summarize, OUTCOMES } from './core/report.js';
import * as store from './store.js';
import * as atlassian from './atlassian.js';

const today = () => new Date().toISOString().slice(0, 10);
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function ensureRun(issueKey) {
  const existing = await store.getRun(issueKey);
  if (existing) return existing;
  const issue = await atlassian.getIssue(issueKey);
  return { issueKey: issue.issueKey, summary: issue.summary, outcome: 'planned' };
}

async function assigneeOf(issueKey) {
  try {
    return (await atlassian.getIssue(issueKey)).assignee;
  } catch {
    return null;
  }
}

export async function getReport(issueKey, { cloudId } = {}) {
  const run = await ensureRun(issueKey);
  if (!run.protocolId) {
    const bare = buildReport({ run });
    return { ...bare, summary: summarize(bare), run, protocol: null, deviations: await store.getDeviations(issueKey) };
  }

  const [protocol, storedRuns, contributors] = await Promise.all([
    atlassian.getProtocol(run.protocolId),
    store.runsForProtocol(run.protocolId),
    atlassian.getContributors(cloudId, run.protocolId),
  ]);
  // Who ran each experiment is read live from the ticket's assignee, never stored,
  // so the app keeps no personal data of its own.
  const runs = await Promise.all(storedRuns.map(async (r) => ({ ...r, ranBy: await assigneeOf(r.issueKey) })));
  run.ranBy = runs.find((r) => r.issueKey === issueKey)?.ranBy ?? (await assigneeOf(issueKey));
  const deviations = {};
  await Promise.all(runs.map(async (r) => { deviations[r.issueKey] = await store.getDeviations(r.issueKey); }));
  const report = buildReport({ run, priorRuns: runs, deviations, protocol, contributors });
  return { ...report, summary: summarize(report), run, protocol, deviations: deviations[issueKey] || [] };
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

export async function recordOutcome(issueKey, outcome, lessons, accountId) {
  if (!OUTCOMES.includes(outcome)) throw new Error(`Outcome must be one of: ${OUTCOMES.join(', ')}.`);
  const run = await ensureRun(issueKey);
  if (!run.protocolId) throw new Error('Link a protocol before recording an outcome.');
  // Snapshot the protocol version this run actually followed. Later drift is measured from here.
  const protocol = await atlassian.getProtocol(run.protocolId);
  const { ranBy: _dropped, ...clean } = run;
  await store.saveRun({
    ...clean,
    outcome,
    lessons: (lessons || '').trim(),
    runDate: outcome === 'planned' ? null : today(),
    ranAt: outcome === 'planned' ? null : new Date().toISOString(),
    protocolVersionAtRun: protocol?.currentVersion ?? run.protocolVersionAtRun ?? null,
  });
}

export async function logDeviation(issueKey, text) {
  const clean = (text || '').trim();
  if (!clean) throw new Error('Describe the deviation.');
  await ensureRun(issueKey);
  const list = await store.getDeviations(issueKey);
  list.push({ id: newId(), text: clean, resolved: false, createdAt: new Date().toISOString(), resolvedAt: null });
  await store.saveDeviations(issueKey, list);
  try {
    await atlassian.addComment(issueKey, `BenchCheck deviation logged: ${clean}`);
  } catch (e) {
    console.warn('Deviation saved, but the comment failed:', e.message);
  }
}

export async function resolveDeviation(issueKey, id) {
  const list = await store.getDeviations(issueKey);
  const item = list.find((d) => d.id === id);
  if (!item) throw new Error('Deviation not found.');
  item.resolved = true;
  item.resolvedAt = new Date().toISOString();
  await store.saveDeviations(issueKey, list);
}
