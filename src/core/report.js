// Pure pre-flight logic. No Forge imports here, so it runs under plain `node --test`.

export const OUTCOMES = ['planned', 'success', 'failed'];

/** Accepts a Confluence page URL or a bare numeric ID. Returns the page ID, or null. */
export function parsePageRef(ref) {
  if (ref === null || ref === undefined) return null;
  const text = String(ref).trim();
  if (/^\d+$/.test(text)) return text;
  const fromPath = text.match(/\/pages\/(?:viewpage\.action\?pageId=)?(\d+)/);
  if (fromPath) return fromPath[1];
  const fromQuery = text.match(/[?&]pageId=(\d+)/);
  return fromQuery ? fromQuery[1] : null;
}

// Newest first. `ranAt` is a full timestamp; `runDate` is the day, kept for older records.
// Two runs on the same day must still order correctly, so the timestamp wins when present.
const when = (r) => String(r.ranAt || r.runDate || '');
const byDateDesc = (a, b) => when(b).localeCompare(when(a));

/**
 * @param run        the run being checked: { issueKey, protocolId, ... }
 * @param priorRuns  other runs of the same protocol
 * @param deviations map of issueKey -> [{ id, text, resolved }]
 * @param protocol   { id, title, currentVersion, versions: [{ number, createdAt, authorName, message }] }
 *                   or null when the page could not be read
 * @param contributors people who wrote the protocol: [{ name }]
 */
export function buildReport({ run, priorRuns = [], deviations = {}, protocol = null, contributors = [] }) {
  const checks = [];
  const add = (id, level, title, detail = '') => checks.push({ id, level, title, detail });

  const finished = priorRuns
    .filter((r) => r.issueKey !== run.issueKey && (r.outcome === 'success' || r.outcome === 'failed'))
    .sort(byDateDesc);
  const lastSuccess = finished.find((r) => r.outcome === 'success') || null;
  const lastRun = finished[0] || null;

  // 1. Is there a protocol at all?
  if (!run.protocolId) {
    add('protocol', 'block', 'No protocol linked', 'Link the Confluence protocol this run follows.');
  } else if (!protocol) {
    add('protocol', 'warn', 'Protocol page could not be read',
      'Check that Confluence is connected to this app and that you can view the page.');
  } else {
    add('protocol', 'pass', `Protocol linked: ${protocol.title} (v${protocol.currentVersion})`);
  }

  // 2. Has the protocol changed since it last worked?
  if (protocol && lastSuccess && Number.isFinite(lastSuccess.protocolVersionAtRun)) {
    const changes = (protocol.versions || [])
      .filter((v) => v.number > lastSuccess.protocolVersionAtRun)
      .sort((a, b) => a.number - b.number);
    if (changes.length > 0) {
      const lines = changes.map((v) =>
        `v${v.number} by ${v.authorName || 'unknown'} on ${String(v.createdAt || '').slice(0, 10)}` +
        (v.message ? `: ${v.message}` : ''));
      add('drift', 'warn',
        `Protocol changed ${changes.length} time${changes.length === 1 ? '' : 's'} since the last successful run ` +
        `(${lastSuccess.issueKey}, v${lastSuccess.protocolVersionAtRun})`,
        lines.join('\n'));
    } else if (protocol.currentVersion > lastSuccess.protocolVersionAtRun) {
      add('drift', 'warn',
        `Protocol is now v${protocol.currentVersion}; the last successful run (${lastSuccess.issueKey}) used ` +
        `v${lastSuccess.protocolVersionAtRun}`, 'Version details were not available.');
    } else {
      add('drift', 'pass', `Protocol unchanged since the last successful run (${lastSuccess.issueKey})`);
    }
  } else if (protocol && finished.length === 0) {
    add('drift', 'info', 'First recorded run of this protocol', 'There is no earlier run to compare against.');
  } else if (protocol && !lastSuccess) {
    add('drift', 'warn', 'This protocol has never had a successful run on record',
      `${finished.length} earlier run${finished.length === 1 ? '' : 's'} failed.`);
  }

  // 3. Problems from earlier runs that nobody closed.
  const open = [];
  for (const r of priorRuns) {
    for (const d of deviations[r.issueKey] || []) {
      if (!d.resolved) open.push({ issueKey: r.issueKey, ...d });
    }
  }
  if (open.length > 0) {
    add('deviations', 'block',
      `${open.length} unresolved deviation${open.length === 1 ? '' : 's'} on this protocol`,
      open.map((d) => `${d.issueKey}: ${d.text}`).join('\n'));
  } else if (priorRuns.length > 0) {
    add('deviations', 'pass', 'No unresolved deviations on this protocol');
  }

  // 4. Did the most recent attempt fail?
  if (lastRun && lastRun.outcome === 'failed') {
    add('last-run', 'warn', `The most recent run (${lastRun.issueKey}) failed`,
      lastRun.lessons || 'No lesson was recorded.');
  }

  // 5. What earlier runs learned.
  const lessons = finished.filter((r) => r.lessons).map((r) => ({
    issueKey: r.issueKey, outcome: r.outcome, runDate: r.runDate || null, lesson: r.lessons,
  }));
  if (lessons.length > 0) {
    add('lessons', 'info', `${lessons.length} lesson${lessons.length === 1 ? '' : 's'} from earlier runs`,
      lessons.map((l) => `${l.issueKey} (${l.outcome}): ${l.lesson}`).join('\n'));
  }

  const verdict = checks.some((c) => c.level === 'block') ? 'HOLD'
    : checks.some((c) => c.level === 'warn') ? 'REVIEW' : 'READY';

  // Who to ask: whoever last got it to work, then the people who wrote the protocol.
  const seen = new Set();
  const askFirst = [];
  const push = (name, why) => {
    if (!name || seen.has(name)) return;
    seen.add(name);
    askFirst.push({ name, why });
  };
  if (lastSuccess && lastSuccess.ranBy) push(lastSuccess.ranBy, `is assigned ${lastSuccess.issueKey}, the last successful run`);
  for (const c of contributors) push(c.name, 'wrote or edited the protocol');

  return {
    issueKey: run.issueKey,
    verdict,
    checks,
    history: finished.map((r) => ({
      issueKey: r.issueKey, summary: r.summary || '', outcome: r.outcome, runDate: r.runDate || null,
      protocolVersionAtRun: r.protocolVersionAtRun ?? null, ranBy: r.ranBy || null, lessons: r.lessons || '',
    })),
    askFirst,
  };
}

/** One paragraph for agents and comments. */
export function summarize(report) {
  const problems = report.checks.filter((c) => c.level === 'block' || c.level === 'warn');
  const head = `${report.issueKey}: ${report.verdict}.`;
  if (problems.length === 0) return `${head} All checks passed.`;
  return `${head} ${problems.map((c) => c.title).join('; ')}.`;
}
