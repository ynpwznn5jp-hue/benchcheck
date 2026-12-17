import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReport, parsePageRef, startBlockers, summarize } from './report.js';

const protocol = (currentVersion, versions = []) => ({ id: '100', title: 'AAV injection', currentVersion, versions });
const level = (report, id) => report.checks.find((c) => c.id === id)?.level;

test('parsePageRef reads IDs and the common URL shapes', () => {
  assert.equal(parsePageRef('123456'), '123456');
  assert.equal(parsePageRef(' https://x.atlassian.net/wiki/spaces/LAB/pages/98765/AAV+injection '), '98765');
  assert.equal(parsePageRef('https://x.atlassian.net/wiki/pages/viewpage.action?pageId=555'), '555');
  assert.equal(parsePageRef('https://x.atlassian.net/wiki/spaces/LAB/overview'), null);
  assert.equal(parsePageRef(''), null);
  assert.equal(parsePageRef(null), null);
});

test('no protocol linked is a HOLD', () => {
  const r = buildReport({ run: { issueKey: 'EXP-1' } });
  assert.equal(r.verdict, 'HOLD');
  assert.equal(level(r, 'protocol'), 'block');
});

test('first run of a protocol is READY with a note', () => {
  const r = buildReport({ run: { issueKey: 'EXP-1', protocolId: '100' }, protocol: protocol(3) });
  assert.equal(r.verdict, 'READY');
  assert.equal(level(r, 'drift'), 'info');
});

test('unchanged protocol after a success is READY', () => {
  const r = buildReport({
    run: { issueKey: 'EXP-2', protocolId: '100' },
    runs: [{ issueKey: 'EXP-1', outcome: 'success', runDate: '2026-10-01', protocolVersionAtRun: 3, ranBy: 'Ana' }],
    protocol: protocol(3),
  });
  assert.equal(r.verdict, 'READY');
  assert.equal(level(r, 'drift'), 'pass');
  assert.deepEqual(r.askFirst, [{ name: 'Ana', why: 'is assigned EXP-1, the last successful run' }]);
});

test('protocol edits since the last success ask for REVIEW and name the edits', () => {
  const r = buildReport({
    run: { issueKey: 'EXP-3', protocolId: '100' },
    runs: [{ issueKey: 'EXP-1', outcome: 'success', runDate: '2026-10-01', protocolVersionAtRun: 3 }],
    protocol: protocol(5, [
      { number: 3, createdAt: '2026-09-01T00:00:00Z', authorName: 'Ana' },
      { number: 4, createdAt: '2026-10-10T00:00:00Z', authorName: 'Ben', message: 'new titer' },
      { number: 5, createdAt: '2026-10-20T00:00:00Z', authorName: 'Ben' },
    ]),
  });
  assert.equal(r.verdict, 'REVIEW');
  const drift = r.checks.find((c) => c.id === 'drift');
  assert.match(drift.title, /changed 2 times/);
  assert.match(drift.detail, /v4 by Ben on 2026-10-10: new titer/);
  assert.doesNotMatch(drift.detail, /v3 by Ana/);
});

test('drift is measured from the last success, not the last run', () => {
  const r = buildReport({
    run: { issueKey: 'EXP-4', protocolId: '100' },
    runs: [
      { issueKey: 'EXP-1', outcome: 'success', runDate: '2026-09-01', protocolVersionAtRun: 2 },
      {
        issueKey: 'EXP-2',
        outcome: 'failed',
        runDate: '2026-10-01',
        protocolVersionAtRun: 4,
        lessons: 'Needle clogged',
      },
    ],
    protocol: protocol(4, [
      { number: 3, authorName: 'Ben' },
      { number: 4, authorName: 'Ben' },
    ]),
  });
  assert.match(r.checks.find((c) => c.id === 'drift').title, /EXP-1, v2/);
  assert.equal(level(r, 'last-run'), 'warn');
  assert.match(r.checks.find((c) => c.id === 'last-run').detail, /Needle clogged/);
  assert.equal(r.verdict, 'REVIEW');
});

test('an unresolved deviation from an earlier run is a HOLD; a resolved one is not', () => {
  const base = {
    run: { issueKey: 'EXP-3', protocolId: '100' },
    runs: [{ issueKey: 'EXP-1', outcome: 'success', runDate: '2026-10-01', protocolVersionAtRun: 3 }],
    protocol: protocol(3),
  };
  const open = buildReport({
    ...base,
    deviations: { 'EXP-1': [{ id: 'a', text: 'Freezer alarm ignored', resolved: false }] },
  });
  assert.equal(open.verdict, 'HOLD');
  assert.match(open.checks.find((c) => c.id === 'deviations').detail, /EXP-1: Freezer alarm ignored/);
  const closed = buildReport({
    ...base,
    deviations: { 'EXP-1': [{ id: 'a', text: 'Freezer alarm ignored', resolved: true }] },
  });
  assert.equal(closed.verdict, 'READY');
});

test('only failures on record asks for REVIEW', () => {
  const r = buildReport({
    run: { issueKey: 'EXP-2', protocolId: '100' },
    runs: [{ issueKey: 'EXP-1', outcome: 'failed', runDate: '2026-10-01', protocolVersionAtRun: 3 }],
    protocol: protocol(3),
  });
  assert.equal(r.verdict, 'REVIEW');
  assert.match(r.checks.find((c) => c.id === 'drift').title, /never had a successful run/);
});

test('planned runs and the run itself are left out of history', () => {
  const r = buildReport({
    run: { issueKey: 'EXP-3', protocolId: '100' },
    runs: [
      { issueKey: 'EXP-3', outcome: 'success', runDate: '2026-11-01', protocolVersionAtRun: 3 },
      { issueKey: 'EXP-2', outcome: 'planned' },
      { issueKey: 'EXP-1', outcome: 'success', runDate: '2026-10-01', protocolVersionAtRun: 3 },
    ],
    protocol: protocol(3),
  });
  assert.deepEqual(
    r.history.map((h) => h.issueKey),
    ['EXP-1'],
  );
});

test('an unreadable protocol page is a warning, not a pass', () => {
  const r = buildReport({ run: { issueKey: 'EXP-1', protocolId: '100' }, protocol: null });
  assert.equal(level(r, 'protocol'), 'warn');
  assert.equal(r.verdict, 'REVIEW');
});

test('askFirst lists the last successful runner once, then protocol writers', () => {
  const r = buildReport({
    run: { issueKey: 'EXP-2', protocolId: '100' },
    runs: [{ issueKey: 'EXP-1', outcome: 'success', runDate: '2026-10-01', protocolVersionAtRun: 3, ranBy: 'Ana' }],
    protocol: protocol(3),
    contributors: [{ name: 'Ana' }, { name: 'Ben' }],
  });
  assert.deepEqual(
    r.askFirst.map((p) => p.name),
    ['Ana', 'Ben'],
  );
});

test('summarize gives one line', () => {
  assert.equal(summarize(buildReport({ run: { issueKey: 'EXP-1' } })), 'EXP-1: HOLD. No protocol linked.');
  assert.equal(
    summarize(buildReport({ run: { issueKey: 'EXP-1', protocolId: '100' }, protocol: protocol(1) })),
    'EXP-1: READY. All checks passed.',
  );
});

test('two runs on the same day are ordered by time, so a later failure is the most recent run', () => {
  const r = buildReport({
    run: { issueKey: 'EXP-3', protocolId: '100' },
    runs: [
      {
        issueKey: 'EXP-1',
        outcome: 'success',
        runDate: '2026-11-11',
        ranAt: '2026-11-11T09:00:00.000Z',
        protocolVersionAtRun: 3,
      },
      {
        issueKey: 'EXP-2',
        outcome: 'failed',
        runDate: '2026-11-11',
        ranAt: '2026-11-11T15:00:00.000Z',
        protocolVersionAtRun: 3,
        lessons: 'Pulled out early',
      },
    ],
    protocol: protocol(3),
  });
  assert.equal(level(r, 'last-run'), 'warn');
  assert.match(r.checks.find((c) => c.id === 'last-run').title, /EXP-2/);
  assert.deepEqual(
    r.history.map((h) => h.issueKey),
    ['EXP-2', 'EXP-1'],
  );
});

test('a record with a timestamp sorts after a same-day record that only has a date', () => {
  const r = buildReport({
    run: { issueKey: 'EXP-3', protocolId: '100' },
    runs: [
      { issueKey: 'EXP-1', outcome: 'success', runDate: '2026-11-11', protocolVersionAtRun: 3 },
      {
        issueKey: 'EXP-2',
        outcome: 'failed',
        runDate: '2026-11-11',
        ranAt: '2026-11-11T15:00:00.000Z',
        protocolVersionAtRun: 3,
      },
    ],
    protocol: protocol(3),
  });
  assert.equal(level(r, 'last-run'), 'warn');
});

test('a newer protocol version with no edit list is still flagged, never passed as unchanged', () => {
  const r = buildReport({
    run: { issueKey: 'EXP-2', protocolId: '100' },
    runs: [{ issueKey: 'EXP-1', outcome: 'success', runDate: '2026-10-01', protocolVersionAtRun: 3 }],
    protocol: protocol(5),
  });
  assert.equal(level(r, 'drift'), 'warn');
  assert.equal(r.verdict, 'REVIEW');
});

test('an open deviation on the run itself holds it too', () => {
  const r = buildReport({
    run: { issueKey: 'EXP-1', protocolId: '100' },
    runs: [{ issueKey: 'EXP-1', outcome: 'planned' }],
    deviations: { 'EXP-1': [{ id: 'a', text: 'Wrong titer thawed', resolved: false }] },
    protocol: protocol(3),
  });
  assert.equal(r.verdict, 'HOLD');
});

test('startBlockers: no protocol blocks the start', () => {
  assert.equal(startBlockers({ run: { issueKey: 'EXP-1' } }).length, 1);
});

test('startBlockers: an open deviation on any run of the protocol blocks, a resolved one does not', () => {
  const run = { issueKey: 'EXP-3', protocolId: '100' };
  const runs = [{ issueKey: 'EXP-2', protocolId: '100', outcome: 'failed' }, run];
  const open = { 'EXP-2': [{ id: 'a', text: 'needle withdrawn after 2 min', resolved: false }] };
  const blockers = startBlockers({ run, runs, deviations: open });
  assert.equal(blockers.length, 1);
  assert.match(blockers[0], /EXP-2: needle withdrawn after 2 min/);
  const resolved = { 'EXP-2': [{ id: 'a', text: 'needle withdrawn after 2 min', resolved: true }] };
  assert.deepEqual(startBlockers({ run, runs, deviations: resolved }), []);
});

test('startBlockers: a failed last run alone is advice, not a block', () => {
  const run = { issueKey: 'EXP-3', protocolId: '100' };
  const runs = [{ issueKey: 'EXP-2', protocolId: '100', outcome: 'failed' }, run];
  assert.deepEqual(startBlockers({ run, runs }), []);
});
