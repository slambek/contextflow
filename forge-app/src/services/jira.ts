import api, { route } from '@forge/api';
import type { JiraIssue } from '../types';
import { buildJiraIssueUrl } from '../utils/urls';
import {
  extractDescriptionEvidence,
} from '../utils/evidence';

import {
  scoreRelevance,
  isRelevant,
} from '../utils/relevance';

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

export function summarizeIssue(
  issue: JiraIssue,
  siteUrl: string,
) {
  return {
    sourceType: 'jira-issue' as const,
    provenance: 'jira-record' as const,
    key: issue.key,
    url: buildJiraIssueUrl(siteUrl, issue.key),
    summary: issue.fields.summary,
    ...extractDescriptionEvidence(
      issue.fields.description,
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
  siteUrl: string,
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
        maxResults: 15,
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

  const candidates = data.issues.map(item => {
    const summary = summarizeIssue(item, siteUrl);

    const relevance = scoreRelevance(
      summary.summary,
      summary.description,
      keywords,
    );

    return {
      ...summary,
      relevance,
    };
  });

  const issues = candidates
    .filter(item =>
      item.statusCategory === 'done' &&
      item.descriptionEvidenceStatus !== 'withheld' &&
      isRelevant(item.relevance),
    )
    .sort((a, b) =>
      b.relevance.score - a.relevance.score ||
      b.relevance.matchedKeywords.length -
        a.relevance.matchedKeywords.length ||
      a.key.localeCompare(b.key),
    )
    .slice(0, 6);

  return {
    jql,
    issues,
    evidenceFiltering: {
      inspectedCandidates: candidates.length,
      withheldDescriptions: candidates.filter(
        item =>
          item.descriptionEvidenceStatus === 'withheld',
      ).length,
      excludedCandidates:
        candidates.length - issues.length,
      returnedIssues: issues.length,
    },
  };
}

/**
 * Retrieve bounded project history for keyword expansion.
 * Historical titles are search hints, not verified evidence
 * that the current issue has the same technical root cause.
 */
export async function getProjectHistoryTitles(
  issue: JiraIssue,
): Promise<string[]> {
  const projectId = issue.fields.project?.id;

  if (!projectId || !/^\d+$/.test(projectId)) {
    throw new Error('Jira project ID unavailable.');
  }

  if (!/^\d+$/.test(issue.id)) {
    throw new Error('Invalid source issue ID.');
  }

  const jql = [
    `project = ${projectId}`,
    `id != ${issue.id}`,
    'statusCategory = Done',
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
        maxResults: 10,
        fields: ['summary', 'status'],
      }),
    },
  );

  if (!response.ok) {
    throw new Error(
      `Project history lookup failed: HTTP ${response.status}`,
    );
  }

  const data = await response.json() as {
    issues: JiraIssue[];
  };

  return data.issues
    .slice(0, 10)
    .filter(item =>
      item.fields.status?.statusCategory?.key === 'done',
    )
    .map(item => item.fields.summary)
    .filter(title =>
      typeof title === 'string' && title.trim().length > 0,
    );
}
