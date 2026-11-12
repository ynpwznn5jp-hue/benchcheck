// App storage. Three record shapes:
//   run:<issueKey>      -> { issueKey, summary, protocolId, protocolTitle, protocolVersionAtRun,
//                            outcome, runDate, lessons, ranBy }
//   protocol:<pageId>   -> { runs: [issueKey, ...] }
//   dev:<issueKey>      -> [{ id, text, resolved, createdAt, resolvedAt }]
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
  if (!index.runs.includes(issueKey)) {
    index.runs.push(issueKey);
    await kvs.set(`protocol:${protocolId}`, index);
  }
}

export async function removeRunFromProtocol(protocolId, issueKey) {
  const index = await read(`protocol:${protocolId}`, { runs: [] });
  const runs = index.runs.filter((k) => k !== issueKey);
  if (runs.length !== index.runs.length) await kvs.set(`protocol:${protocolId}`, { runs });
}

export const getDeviations = (issueKey) => read(`dev:${issueKey}`, []);
export const saveDeviations = (issueKey, list) => kvs.set(`dev:${issueKey}`, list);
