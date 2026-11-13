// Jira, Confluence and Teamwork Graph calls. Everything runs as the current user, so nobody
// sees a page or issue through BenchCheck that they couldn't open themselves.
import api, { route } from '@forge/api';

async function json(response, what) {
  if (!response.ok) throw new Error(`${what} failed: ${response.status} ${await response.text()}`);
  return response.json();
}

export async function getIssue(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,assignee`);
  const issue = await json(res, `Reading ${issueKey}`);
  return {
    issueKey: issue.key,
    summary: issue.fields.summary,
    assignee: issue.fields.assignee?.displayName ?? null,
  };
}

// Deleted and privacy-restricted accounts can't be looked up. The edit still counts; it just has no name.
async function getUserName(accountId) {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
    return (await json(res, 'Reading user')).displayName;
  } catch {
    return null;
  }
}

export async function addComment(issueKey, text) {
  const body = {
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  await json(res, `Commenting on ${issueKey}`);
}

async function getVersions(pageId) {
  const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}/versions?limit=50`);
  const { results } = await json(res, 'Reading protocol versions');
  const authorIds = [...new Set(results.map((v) => v.authorId))];
  const names = await Promise.all(authorIds.map(getUserName));
  const nameOf = Object.fromEntries(authorIds.map((id, i) => [id, names[i]]));
  return results.map((v) => ({
    number: v.number,
    createdAt: v.createdAt,
    message: v.message,
    authorName: nameOf[v.authorId],
  }));
}

/** Returns { id, title, currentVersion, versions }, or null if the current user can't read the page. */
export async function getProtocol(pageId) {
  try {
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}`);
    const page = await json(res, 'Reading protocol page');
    return {
      id: String(page.id),
      title: page.title,
      currentVersion: page.version.number,
      versions: await getVersions(pageId),
    };
  } catch (e) {
    console.warn('Protocol unavailable:', e.message);
    return null;
  }
}

const CONTRIBUTORS_QUERY = `
  query benchcheck_protocolContributors($id: ID!) {
    confluencePageContributors(id: $id, first: 10) {
      edges { node { __typename ... on AtlassianUser { id name } } }
    }
  }`;

/** People who wrote the protocol, from Teamwork Graph. The report works without them, so failure returns []. */
export async function getContributors(cloudId, pageId) {
  if (!cloudId) return [];
  try {
    const res = await api.asUser().requestTeamworkGraph(CONTRIBUTORS_QUERY, {
      id: `ari:cloud:confluence:${cloudId}:page/${pageId}`,
    });
    const { data, errors } = await res.json();
    if (errors) throw new Error(JSON.stringify(errors));
    return data.confluencePageContributors.edges
      .filter((edge) => edge.node?.name)
      .map((edge) => ({ name: edge.node.name }));
  } catch (e) {
    console.warn('Teamwork Graph contributors unavailable:', e.message);
    return [];
  }
}
