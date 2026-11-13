import { invoke } from '@forge/bridge';
import ForgeReconciler, {
  Button,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  TextArea,
  Textfield,
} from '@forge/react';
import React, { useCallback, useEffect, useState } from 'react';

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
const OUTCOME = {
  success: { appearance: 'success', label: 'Succeeded' },
  failed: { appearance: 'removed', label: 'Failed' },
};
const OUTCOME_OPTIONS = [
  { label: 'Planned', value: 'planned' },
  { label: 'Succeeded', value: 'success' },
  { label: 'Failed', value: 'failed' },
];
const HISTORY_HEAD = {
  cells: ['Run', 'Date', 'Outcome', 'Protocol', 'Lesson'].map((title) => ({ key: title, content: title })),
};

// UI Kit renders asynchronously, so a controlled `value` drops keystrokes. Fields stay
// uncontrolled, and changing `key` remounts the field, which is how it is cleared after a save.
function useTextField() {
  const [text, setText] = useState('');
  const [key, setKey] = useState(0);
  const clear = () => {
    setText('');
    setKey((k) => k + 1);
  };
  return { text, key, onChange: (e) => setText(e.target.value), clear };
}

// A lozenge inside the text lets a long line wrap instead of squeezing the label.
const Labelled = ({ appearance, label, children }) => (
  <Text>
    <Lozenge appearance={appearance}>{label}</Lozenge> {children}
  </Text>
);

const Checks = ({ checks }) => (
  <Stack space="space.100">
    {checks.map((check) => (
      <Stack key={check.id} space="space.050">
        <Labelled {...CHECK[check.level]}>{check.title}</Labelled>
        {check.detail?.split('\n').map((line) => (
          <Text key={line}>{line}</Text>
        ))}
      </Stack>
    ))}
  </Stack>
);

const AskFirst = ({ people }) => (
  <SectionMessage appearance="information" title="Ask first">
    {people.map((person) => (
      <Text key={person.name}>
        {person.name}, who {person.why}
      </Text>
    ))}
  </SectionMessage>
);

function ProtocolLink({ report, busy, call }) {
  const page = useTextField();
  const linked = Boolean(report.run.protocolId);
  const link = async () => {
    if (await call('linkProtocol', { pageRef: page.text })) page.clear();
  };
  return (
    <Stack space="space.100">
      <Heading as="h4">{linked ? 'Protocol' : 'Link the protocol'}</Heading>
      {report.protocol && (
        <Text>
          {report.protocol.title}, version {report.protocol.currentVersion}
        </Text>
      )}
      <Inline space="space.100" alignBlock="end">
        <Textfield key={page.key} placeholder="Confluence page link or ID" onChange={page.onChange} />
        <Button appearance={linked ? 'default' : 'primary'} isDisabled={busy || !page.text.trim()} onClick={link}>
          {linked ? 'Change' : 'Link'}
        </Button>
      </Inline>
    </Stack>
  );
}

const History = ({ history }) => (
  <Stack space="space.100">
    <Heading as="h4">Earlier runs of this protocol</Heading>
    <DynamicTable
      head={HISTORY_HEAD}
      rows={history.map((run) => ({
        key: run.issueKey,
        cells: [
          { key: 'run', content: run.issueKey },
          { key: 'date', content: run.runDate },
          {
            key: 'outcome',
            content: <Lozenge appearance={OUTCOME[run.outcome].appearance}>{OUTCOME[run.outcome].label}</Lozenge>,
          },
          { key: 'version', content: run.protocolVersionAtRun ? `v${run.protocolVersionAtRun}` : '' },
          { key: 'lesson', content: run.lessons },
        ],
      }))}
    />
  </Stack>
);

function recordedLine(run) {
  const parts = [`Recorded: ${OUTCOME[run.outcome].label.toLowerCase()} on ${run.runDate}`];
  if (run.protocolVersionAtRun) parts.push(`following protocol v${run.protocolVersionAtRun}`);
  if (run.ranBy) parts.push(`assigned to ${run.ranBy}`);
  return `${parts.join(', ')}.`;
}

function RecordOutcome({ run, busy, call }) {
  const [outcome, setOutcome] = useState(OUTCOME_OPTIONS[1]);
  const lessons = useTextField();
  const save = async () => {
    if (await call('recordOutcome', { outcome: outcome.value, lessons: lessons.text })) lessons.clear();
  };
  return (
    <Stack space="space.100">
      <Heading as="h4">Record this run</Heading>
      {OUTCOME[run.outcome] && <Text>{recordedLine(run)}</Text>}
      <Select options={OUTCOME_OPTIONS} value={outcome} onChange={setOutcome} />
      <TextArea key={lessons.key} placeholder="What should the next person know?" onChange={lessons.onChange} />
      <Inline>
        <Button isDisabled={busy} onClick={save}>
          Save outcome
        </Button>
      </Inline>
    </Stack>
  );
}

function Deviations({ deviations, busy, call }) {
  const description = useTextField();
  const log = async () => {
    if (await call('logDeviation', { text: description.text })) description.clear();
  };
  return (
    <Stack space="space.100">
      <Heading as="h4">Deviations on this run</Heading>
      {deviations.length === 0 && <Text>None logged.</Text>}
      {deviations.map((deviation) => (
        <Inline key={deviation.id} space="space.100" alignBlock="center">
          <Labelled
            appearance={deviation.resolved ? 'success' : 'removed'}
            label={deviation.resolved ? 'Resolved' : 'Open'}
          >
            {deviation.text}
          </Labelled>
          {!deviation.resolved && (
            <Button
              appearance="subtle"
              isDisabled={busy}
              onClick={() => call('resolveDeviation', { id: deviation.id })}
            >
              Resolve
            </Button>
          )}
        </Inline>
      ))}
      <Inline space="space.100" alignBlock="end">
        <Textfield
          key={description.key}
          placeholder="What went differently from the protocol?"
          onChange={description.onChange}
        />
        <Button isDisabled={busy || !description.text.trim()} onClick={log}>
          Log deviation
        </Button>
      </Inline>
    </Stack>
  );
}

function App() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  // Every resolver answers with the fresh report, so one call both acts and refreshes the panel.
  const call = useCallback(async (name, payload = {}) => {
    setBusy(true);
    setError(null);
    try {
      const res = /** @type {{ ok: boolean, data?: object, error?: string }} */ (await invoke(name, payload));
      if (res.ok) setReport(res.data);
      else setError(res.error);
      return res.ok;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    call('getReport');
  }, [call]);

  if (!report) {
    return error ? (
      <SectionMessage appearance="error">
        <Text>{error}</Text>
      </SectionMessage>
    ) : (
      <Spinner />
    );
  }

  const verdict = VERDICT[report.verdict];
  const linked = Boolean(report.run.protocolId);

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Heading as="h3">Pre-flight</Heading>
        <Lozenge appearance={verdict.appearance} isBold>
          {verdict.label}
        </Lozenge>
        {busy && <Spinner size="small" />}
      </Inline>

      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      <Checks checks={report.checks} />
      {report.askFirst.length > 0 && <AskFirst people={report.askFirst} />}
      <ProtocolLink report={report} busy={busy} call={call} />
      {report.history.length > 0 && <History history={report.history} />}
      {linked && <RecordOutcome run={report.run} busy={busy} call={call} />}
      {linked && <Deviations deviations={report.deviations} busy={busy} call={call} />}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
