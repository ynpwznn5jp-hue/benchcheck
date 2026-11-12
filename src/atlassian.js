// Thin wrappers over Jira, Confluence and Teamwork Graph. Everything runs as the current user,
// so nobody sees a page or issue through BenchCheck that they couldn't open themselves.
import api, { route } from '@forge/api';

async function json(response, what) {
  if (!response.ok) throw new Error(`${what} failed: ${response.status} ${await response.text()}`);
  return response.json();
}

export async function getIssue(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,status,assignee`);
  const data = await json(res, `Reading ${issueKey}`);
  return {
    issueKey: data.key,
    summary: data.fields?.summary || '',
    status: data.fields?.status?.name || '',
    assignee: data.fields?.assignee?.displayName || null,
  };
}

export async function getUserName(accountId) {
  if (!accountId) return null;
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
    return (await json(res, 'Reading user')).displayName || null;
  } catch {
    return null;
  }
}

export async function addComment(issueKey, text) {
  const body = {
    body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
  };
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  await json(res, `Commenting on ${issueKey}`);
}

/** Returns { id, title, currentVersion, versions } or null if the page can't be read. */
export async function getProtocol(pageId) {
  try {
    const page = await json(
      await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}`), 'Reading protocol page');
    let versions = [];
    try {
      const list = await json(
        await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}/versions?limit=50`),
        'Reading protocol versions');
      const names = new Map();
      for (const id of new Set((list.results || []).map((v) => v.authorId))) names.set(id, await getUserName(id));
      versions = (list.results || []).map((v) => ({
        number: v.number, createdAt: v.createdAt, message: v.message || '', authorName: names.get(v.authorId) || null,
      }));
    } catch (e) {
      console.warn('Protocol versions unavailable:', e.message);
    }
    return { id: String(page.id), title: page.title, currentVersion: page.version?.number ?? null, versions };
  } catch (e) {
    console.warn('Protocol unavailable:', e.message);
    return null;
  }
}

// Verified on a real site 2026-11-11: returns the page's author. Failure here is non-fatal.
const CONTRIBUTORS_QUERY = `
  query benchcheck_protocolContributors($id: ID!) {
    confluencePageContributors(id: $id, first: 10) {
      edges { node { __typename ... on AtlassianUser { id name } } }
    }
  }`;

/** People who wrote the protocol, from Teamwork Graph. Returns [] if the graph isn't available. */
export async function getContributors(cloudId, pageId) {
  if (!cloudId || !pageId) return [];
  try {
    const res = await api.asUser().requestTeamworkGraph(CONTRIBUTORS_QUERY, {
      id: `ari:cloud:confluence:${cloudId}:page/${pageId}`,
    });
    const body = await res.json();
    if (body.errors) throw new Error(JSON.stringify(body.errors));
    return (body.data?.confluencePageContributors?.edges || [])
      .map((e) => ({ name: e.node?.name }))
      .filter((c) => c.name);
  } catch (e) {
    console.warn('Teamwork Graph contributors unavailable:', e.message);
    return [];
  }
}
