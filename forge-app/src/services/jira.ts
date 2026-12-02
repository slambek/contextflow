import api, { route } from '@forge/api';
import type { JiraIssue } from '../types';
import { adfToText, truncate } from '../utils/text';

const FIELDS = [
  'summary',
  'description',
  'project',
  'status',
  'priority',
  'resolution',
  'components',
];

export async function getIssue(
  issueKey: string,
): Promise<JiraIssue> {
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=${FIELDS.join(',')}`,
    {
      headers: {
        Accept: 'application/json',
      },
    },
  );

  if (!response.ok) {
    throw new Error(
      `Jira issue lookup failed: HTTP ${response.status}`,
    );
  }

  return await response.json() as JiraIssue;
}

export function summarizeIssue(issue: JiraIssue) {
  return {
    key: issue.key,
    summary: issue.fields.summary,
    description: truncate(
      adfToText(issue.fields.description).trim(),
    ),
    status: issue.fields.status?.name ?? null,
    statusCategory: issue.fields.status?.statusCategory?.key ?? null,
    priority: issue.fields.priority?.name ?? null,
    resolution: issue.fields.resolution?.name ?? null,
    components: (issue.fields.components ?? [])
      .map(component => component.name),
  };
}

export async function searchRelatedIssues(
  issue: JiraIssue,
  keywords: string[],
) {
  const projectId = issue.fields.project?.id;

  if (!projectId || !/^\d+$/.test(projectId)) {
    throw new Error('Jira project ID unavailable.');
  }

  if (!/^\d+$/.test(issue.id)) {
    throw new Error('Invalid source issue ID.');
  }

  const terms = keywords.map(
    word => `text ~ "${word}"`,
  );

  const jql = [
    `project = ${projectId}`,
    `id != ${issue.id}`,
    'statusCategory = Done',
    `(${terms.join(' OR ')})`,
  ].join(' AND ') + ' ORDER BY updated DESC';

  const response = await api.asUser().requestJira(
    route`/rest/api/3/search/jql`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        jql,
        maxResults: 6,
        fields: FIELDS,
      }),
    },
  );

  if (!response.ok) {
    throw new Error(
      `JQL search failed: HTTP ${response.status}`,
    );
  }

  const data = await response.json() as {
    issues: JiraIssue[];
  };

  return {
    jql,
    issues: data.issues.map(summarizeIssue),
  };
}
