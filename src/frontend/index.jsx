import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, DynamicTable, Heading, Inline, Lozenge, SectionMessage, Select, Spinner, Stack, Text,
  TextArea, Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const VERDICT = {
  READY: { appearance: 'success', label: 'Ready to run' },
  REVIEW: { appearance: 'moved', label: 'Review first' },
  HOLD: { appearance: 'removed', label: 'Hold' },
};
const CHECK = {
  pass: { appearance: 'success', label: 'OK' },
  info: { appearance: 'default', label: 'Note' },
  warn: { appearance: 'moved', label: 'Review' },
  block: { appearance: 'removed', label: 'Blocker' },
};
const OUTCOME_OPTIONS = [
  { label: 'Planned', value: 'planned' },
  { label: 'Succeeded', value: 'success' },
  { label: 'Failed', value: 'failed' },
];

const App = () => {
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pageRef, setPageRef] = useState('');
  const [outcome, setOutcome] = useState(OUTCOME_OPTIONS[1]);
  const [lessons, setLessons] = useState('');
  const [deviation, setDeviation] = useState('');
  // Inputs are uncontrolled: UI Kit renders asynchronously, so a controlled `value` drops keystrokes.
  // Bumping a key remounts the field, which is how it gets cleared after a save.
  const [keys, setKeys] = useState({ page: 0, lessons: 0, deviation: 0 });
  const reset = (name) => setKeys((k) => ({ ...k, [name]: k[name] + 1 }));

  const call = async (name, payload = {}) => {
    setBusy(true);
    setError(null);
    try {
      const res = await invoke(name, payload);
      if (res.ok) setReport(res.data);
      else setError(res.error);
      return res.ok;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { call('getReport'); }, []);

  if (!report && !error) return <Spinner />;
  if (!report) return <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>;

  const verdict = VERDICT[report.verdict];
  const linked = Boolean(report.run?.protocolId);
  const recorded = report.run?.outcome === 'success' || report.run?.outcome === 'failed';

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Heading as="h3">Pre-flight</Heading>
        <Lozenge appearance={verdict.appearance} isBold>{verdict.label}</Lozenge>
        {busy && <Spinner size="small" />}
      </Inline>

      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}

      <Stack space="space.100">
        {report.checks.map((c) => (
          <Stack key={c.id} space="space.050">
            {/* The lozenge sits inside the text so a long title wraps instead of squeezing the label. */}
            <Text>
              <Lozenge appearance={CHECK[c.level].appearance}>{CHECK[c.level].label}</Lozenge> {c.title}
            </Text>
            {c.detail ? c.detail.split('\n').map((line, i) => <Text key={i}>{line}</Text>) : null}
          </Stack>
        ))}
      </Stack>

      {report.askFirst.length > 0 && (
        <SectionMessage appearance="information" title="Ask first">
          {report.askFirst.map((p) => <Text key={p.name}>{p.name}, who {p.why}</Text>)}
        </SectionMessage>
      )}

      <Stack space="space.100">
        <Heading as="h4">{linked ? 'Protocol' : 'Link the protocol'}</Heading>
        {linked && report.protocol && (
          <Text>{report.protocol.title}, version {report.protocol.currentVersion}</Text>
        )}
        <Inline space="space.100" alignBlock="end">
          <Textfield
            key={`page-${keys.page}`}
            placeholder="Confluence page link or ID"
            onChange={(e) => setPageRef(e.target.value)}
          />
          <Button
            appearance={linked ? 'default' : 'primary'}
            isDisabled={busy || !pageRef.trim()}
            onClick={async () => { if (await call('linkProtocol', { pageRef })) { setPageRef(''); reset('page'); } }}
          >
            {linked ? 'Change' : 'Link'}
          </Button>
        </Inline>
      </Stack>

      {report.history.length > 0 && (
        <Stack space="space.100">
          <Heading as="h4">Earlier runs of this protocol</Heading>
          <DynamicTable
            head={{ cells: ['Run', 'Date', 'Outcome', 'Protocol', 'Lesson'].map((t) => ({ key: t, content: t })) }}
            rows={report.history.map((h) => ({
              key: h.issueKey,
              cells: [
                { key: 'run', content: h.issueKey },
                { key: 'date', content: h.runDate || '' },
                {
                  key: 'outcome',
                  content: (
                    <Lozenge appearance={h.outcome === 'success' ? 'success' : 'removed'}>
                      {h.outcome === 'success' ? 'Succeeded' : 'Failed'}
                    </Lozenge>
                  ),
                },
                { key: 'version', content: h.protocolVersionAtRun === null ? '' : `v${h.protocolVersionAtRun}` },
                { key: 'lesson', content: h.lessons },
              ],
            }))}
          />
        </Stack>
      )}

      {linked && (
        <Stack space="space.100">
          <Heading as="h4">Record this run</Heading>
          {recorded && (
            <Text>
              Recorded: {report.run.outcome === 'success' ? 'succeeded' : 'failed'} on {report.run.runDate}
              {report.run.protocolVersionAtRun ? `, following protocol v${report.run.protocolVersionAtRun}` : ''}
              {report.run.ranBy ? `, assigned to ${report.run.ranBy}` : ''}.
            </Text>
          )}
          <Select options={OUTCOME_OPTIONS} value={outcome} onChange={setOutcome} />
          <TextArea
            key={`lessons-${keys.lessons}`}
            placeholder="What should the next person know?"
            onChange={(e) => setLessons(e.target.value)}
          />
          <Inline>
            <Button
              isDisabled={busy}
              onClick={async () => {
                if (await call('recordOutcome', { outcome: outcome.value, lessons })) { setLessons(''); reset('lessons'); }
              }}
            >
              Save outcome
            </Button>
          </Inline>
        </Stack>
      )}

      {linked && (
        <Stack space="space.100">
          <Heading as="h4">Deviations on this run</Heading>
          {report.deviations.length === 0 && <Text>None logged.</Text>}
          {report.deviations.map((d) => (
            <Inline key={d.id} space="space.100" alignBlock="center">
              <Text>
                <Lozenge appearance={d.resolved ? 'success' : 'removed'}>{d.resolved ? 'Resolved' : 'Open'}</Lozenge> {d.text}
              </Text>
              {!d.resolved && (
                <Button
                  appearance="subtle"
                  isDisabled={busy}
                  onClick={() => call('resolveDeviation', { issueKey: report.issueKey, id: d.id })}
                >
                  Resolve
                </Button>
              )}
            </Inline>
          ))}
          <Inline space="space.100" alignBlock="end">
            <Textfield
              key={`deviation-${keys.deviation}`}
              placeholder="What went differently from the protocol?"
              onChange={(e) => setDeviation(e.target.value)}
            />
            <Button
              isDisabled={busy || !deviation.trim()}
              onClick={async () => { if (await call('logDeviation', { text: deviation })) { setDeviation(''); reset('deviation'); } }}
            >
              Log deviation
            </Button>
          </Inline>
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
