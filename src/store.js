// Forge key-value storage. Three kinds of record:
//   run:<issueKey>     a Run (see core/report.js), without `ranBy`
//   protocol:<pageId>  { runs: [issueKey] }
//   dev:<issueKey>     [{ id, text, resolved, createdAt, resolvedAt }]
import { kvs } from '@forge/kvs';

const read = async (key, fallback) => (await kvs.get(key)) ?? fallback;

export const getRun = (issueKey) => read(`run:${issueKey}`, null);
export const saveRun = (run) => kvs.set(`run:${run.issueKey}`, run);

export async function runsForProtocol(protocolId) {
  const index = await read(`protocol:${protocolId}`, { runs: [] });
  const runs = await Promise.all(index.runs.map(getRun));
  return runs.filter(Boolean);
}

export async function addRunToProtocol(protocolId, issueKey) {
  const index = await read(`protocol:${protocolId}`, { runs: [] });
  if (index.runs.includes(issueKey)) return;
  await kvs.set(`protocol:${protocolId}`, { runs: [...index.runs, issueKey] });
}

export async function removeRunFromProtocol(protocolId, issueKey) {
  const index = await read(`protocol:${protocolId}`, { runs: [] });
  await kvs.set(`protocol:${protocolId}`, { runs: index.runs.filter((key) => key !== issueKey) });
}

export const getDeviations = (issueKey) => read(`dev:${issueKey}`, []);
export const saveDeviations = (issueKey, list) => kvs.set(`dev:${issueKey}`, list);
