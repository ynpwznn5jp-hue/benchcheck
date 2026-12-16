// The pre-flight verdict. No Forge imports, so it runs under plain `node --test`.

export const OUTCOMES = ['planned', 'success', 'failed'];

/** Accepts a Confluence page URL or a bare numeric ID. Returns the page ID, or null. */
export function parsePageRef(ref) {
  const text = String(ref ?? '').trim();
  if (/^\d+$/.test(text)) return text;
  const match = text.match(/\/pages\/(\d+)/) || text.match(/[?&]pageId=(\d+)/);
  return match ? match[1] : null;
}

const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
const check = (id, level, title, detail = '') => ({ id, level, title, detail });

// `runDate` is only the day. Two runs on the same day still have to order correctly,
// so the full timestamp wins when a record has one.
const ranAt = (run) => run.ranAt || run.runDate || '';
const newestFirst = (a, b) => ranAt(b).localeCompare(ranAt(a));

function protocolCheck(run, protocol) {
  if (!run.protocolId) {
    return check('protocol', 'block', 'No protocol linked', 'Link the Confluence protocol this run follows.');
  }
  if (!protocol) {
    return check(
      'protocol',
      'warn',
      'Protocol page could not be read',
      'Check that Confluence is connected to this app and that you can view the page.',
    );
  }
  return check('protocol', 'pass', `Protocol linked: ${protocol.title} (v${protocol.currentVersion})`);
}

// Drift is measured from the last run that worked, not the last run. If the last run failed,
// the version it followed is a suspect, not a baseline.
function driftCheck(protocol, finished, lastSuccess) {
  if (!protocol) return null;
  if (finished.length === 0) {
    return check('drift', 'info', 'First recorded run of this protocol', 'There is no earlier run to compare against.');
  }
  if (!lastSuccess) {
    return check(
      'drift',
      'warn',
      'This protocol has never had a successful run on record',
      `${plural(finished.length, 'earlier run')} failed.`,
    );
  }

  const baseline = lastSuccess.protocolVersionAtRun;
  if (!Number.isFinite(baseline)) return null;

  const edits = protocol.versions.filter((v) => v.number > baseline).sort((a, b) => a.number - b.number);
  if (edits.length > 0) {
    const lines = edits.map((v) => {
      const line = `v${v.number} by ${v.authorName || 'unknown'} on ${String(v.createdAt || '').slice(0, 10)}`;
      return v.message ? `${line}: ${v.message}` : line;
    });
    return check(
      'drift',
      'warn',
      `Protocol changed ${plural(edits.length, 'time')} since the last successful run (${lastSuccess.issueKey}, v${baseline})`,
      lines.join('\n'),
    );
  }
  // The page moved on but its edit list didn't come back. Saying "unchanged" here would be a false pass.
  if (protocol.currentVersion > baseline) {
    return check(
      'drift',
      'warn',
      `Protocol is now v${protocol.currentVersion}; the last successful run (${lastSuccess.issueKey}) used v${baseline}`,
      'Version details were not available.',
    );
  }
  return check('drift', 'pass', `Protocol unchanged since the last successful run (${lastSuccess.issueKey})`);
}

function deviationCheck(runs, deviations) {
  const open = runs.flatMap((run) =>
    (deviations[run.issueKey] || []).filter((d) => !d.resolved).map((d) => `${run.issueKey}: ${d.text}`),
  );
  if (open.length > 0) {
    return check(
      'deviations',
      'block',
      `${plural(open.length, 'unresolved deviation')} on this protocol`,
      open.join('\n'),
    );
  }
  return runs.length > 0 ? check('deviations', 'pass', 'No unresolved deviations on this protocol') : null;
}

function lastRunCheck(lastRun) {
  if (lastRun?.outcome !== 'failed') return null;
  return check(
    'last-run',
    'warn',
    `The most recent run (${lastRun.issueKey}) failed`,
    lastRun.lessons || 'No lesson was recorded.',
  );
}

function lessonsCheck(finished) {
  const lessons = finished.filter((run) => run.lessons);
  if (lessons.length === 0) return null;
  return check(
    'lessons',
    'info',
    `${plural(lessons.length, 'lesson')} from earlier runs`,
    lessons.map((run) => `${run.issueKey} (${run.outcome}): ${run.lessons}`).join('\n'),
  );
}

function verdictFor(checks) {
  if (checks.some((c) => c.level === 'block')) return 'HOLD';
  if (checks.some((c) => c.level === 'warn')) return 'REVIEW';
  return 'READY';
}

// Whoever last got it to work, then the people who wrote the protocol. Each person once.
function peopleToAsk(lastSuccess, contributors) {
  const reasons = new Map();
  if (lastSuccess?.ranBy) {
    reasons.set(lastSuccess.ranBy, `is assigned ${lastSuccess.issueKey}, the last successful run`);
  }
  for (const { name } of contributors) {
    if (!reasons.has(name)) reasons.set(name, 'wrote or edited the protocol');
  }
  return [...reasons].map(([name, why]) => ({ name, why }));
}

/**
 * @typedef {object} Run  one experiment ticket, as stored (see store.js)
 * @property {string} issueKey
 * @property {string} [summary]
 * @property {string} [protocolId]
 * @property {string} [outcome]  one of OUTCOMES
 * @property {string} [lessons]
 * @property {string | null} [runDate]  the day the outcome was recorded
 * @property {string | null} [ranAt]    the same moment as a full timestamp
 * @property {number | null} [protocolVersionAtRun]
 * @property {string | null} [ranBy]    the ticket's assignee, read live and never stored
 *
 * @typedef {object} Protocol
 * @property {string} title
 * @property {number} currentVersion
 * @property {{ number: number, createdAt?: string, authorName?: string | null, message?: string }[]} versions
 *
 * @typedef {{ id: string, text: string, resolved: boolean }} Deviation
 */

/**
 * @param {object} input
 * @param {Run} input.run  the run being checked
 * @param {Run[]} [input.runs]  every recorded run of the same protocol; may include `run` itself
 * @param {Record<string, Deviation[]>} [input.deviations]  by issue key
 * @param {Protocol | null} [input.protocol]  null when the page could not be read
 * @param {{ name: string }[]} [input.contributors]  people who wrote the protocol
 */
/**
 * Why a run may not start yet: the Hold reasons alone, from stored data only. A workflow
 * validator runs without a signed-in user, so it can't read Confluence; drift and failed runs
 * stay advice on the panel, and only what puts a run on Hold blocks the transition.
 */
export function startBlockers({ run, runs = [], deviations = {} }) {
  if (!run?.protocolId) return ['No protocol linked. Link the Confluence protocol this run follows.'];
  const open = deviationCheck(runs, deviations);
  if (open?.level !== 'block') return [];
  return [`${open.title}: ${open.detail.split('\n').join('; ')}.`];
}

export function buildReport({ run, runs = [], deviations = {}, protocol = null, contributors = [] }) {
  const finished = runs
    .filter((r) => r.issueKey !== run.issueKey && (r.outcome === 'success' || r.outcome === 'failed'))
    .sort(newestFirst);
  const lastSuccess = finished.find((r) => r.outcome === 'success');

  const checks = [
    protocolCheck(run, protocol),
    driftCheck(protocol, finished, lastSuccess),
    deviationCheck(runs, deviations),
    lastRunCheck(finished[0]),
    lessonsCheck(finished),
  ].filter(Boolean);

  return {
    issueKey: run.issueKey,
    verdict: verdictFor(checks),
    checks,
    history: finished.map(({ issueKey, summary, outcome, runDate, protocolVersionAtRun, ranBy, lessons }) => ({
      issueKey,
      summary,
      outcome,
      runDate,
      protocolVersionAtRun,
      ranBy,
      lessons,
    })),
    askFirst: peopleToAsk(lastSuccess, contributors),
  };
}

/** One line for agents: the verdict and what is behind it. */
export function summarize(report) {
  const problems = report.checks.filter((c) => c.level === 'block' || c.level === 'warn');
  if (problems.length === 0) return `${report.issueKey}: ${report.verdict}. All checks passed.`;
  return `${report.issueKey}: ${report.verdict}. ${problems.map((c) => c.title).join('; ')}.`;
}
