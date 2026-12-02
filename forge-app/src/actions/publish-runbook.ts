import api, { route } from '@forge/api';

import { getIssue } from '../services/jira';

import {
  publishConfluencePage,
  validateSpaceKey,
} from '../services/confluence-publisher';

import {
  buildRunbookStorage,
} from '../utils/storage';

import {
  validateIssueKey,
  errorMessage,
} from '../utils/text';

import {
  evaluatePostmortemEligibility,
} from '../utils/incident';

type DocumentType = 'runbook' | 'postmortem';

interface PublishRunbookInput {
  issueKey: string;
  spaceKey: string;
  documentType: string;
  content: string;
  confirmed: boolean;
}

const JSON_HEADERS = {
  Accept: 'application/json',
  'Content-Type': 'application/json',
};

function validateDocumentType(
  value: unknown,
): DocumentType {
  if (typeof value !== 'string') {
    throw new Error('Document type is required.');
  }

  const type = value.trim().toLowerCase();

  if (type !== 'runbook' && type !== 'postmortem') {
    throw new Error(
      'Document type must be runbook or postmortem.',
    );
  }

  return type;
}

function validateContent(
  value: unknown,
): string {
  if (typeof value !== 'string') {
    throw new Error('Document content is required.');
  }

  const content = value.trim();

  if (content.length < 100) {
    throw new Error('Document content is too short.');
  }

  if (content.length > 24000) {
    throw new Error('Document content is too long.');
  }

  return content;
}

async function getSiteUrl(): Promise<string> {
  const response = await api.asUser().requestJira(
    route`/rest/api/3/serverInfo`,
    {
      headers: {
        Accept: 'application/json',
      },
    },
  );

  if (!response.ok) {
    throw new Error(
      `Jira site lookup failed: HTTP ${response.status}`,
    );
  }

  const data = await response.json() as {
    baseUrl?: string;
  };

  if (!data.baseUrl) {
    throw new Error('Jira site URL is unavailable.');
  }

  const url = new URL(data.baseUrl);

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password
  ) {
    throw new Error('Invalid Jira site URL.');
  }

  return url.origin;
}

async function linkPageToIssue(
  issueKey: string,
  pageId: string,
  pageTitle: string,
  pageUrl: string,
): Promise<string> {
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}/remotelink`,
    {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        globalId:
          `system=contextflow&id=confluence-${pageId}`,
        application: {
          type: 'com.contextflow.publisher',
          name: 'ContextFlow',
        },
        relationship: 'documented in',
        object: {
          url: pageUrl,
          title: pageTitle,
          summary:
            'Engineering documentation published by ContextFlow.',
        },
      }),
    },
  );

  if (!response.ok) {
    throw new Error(
      `Jira remote link failed: HTTP ${response.status}`,
    );
  }

  const data = await response.json() as {
    id: number | string;
  };

  return String(data.id);
}

export async function publishRunbook(
  payload: PublishRunbookInput,
) {
  const startedAt = Date.now();

  try {
    const issueKey = validateIssueKey(
      payload?.issueKey,
    );

    if (payload?.confirmed !== true) {
      return {
        success: false,
        code: 'CONFIRMATION_REQUIRED',
        error:
          'Obtain explicit approval of the document ' +
          'and destination space before publishing.',
      };
    }

    const spaceKey = validateSpaceKey(
      payload.spaceKey,
    );

    const documentType = validateDocumentType(
      payload.documentType,
    );

    const content = validateContent(
      payload.content,
    );

    const issue = await getIssue(issueKey);

    const eligibility =
      evaluatePostmortemEligibility(issue);

    const metadataWarnings =
      documentType === 'postmortem'
        ? eligibility.warnings
        : [];

    if (
      documentType === 'postmortem' &&
      !eligibility.eligible
    ) {
      console.warn(JSON.stringify({
        action: 'publish-runbook',
        success: false,
        code: 'ISSUE_NOT_COMPLETED',
        documentType,
        statusCategory: eligibility.statusCategory,
        hasResolution: Boolean(eligibility.resolution),
        durationMs: Date.now() - startedAt,
      }));

      return {
        success: false,
        code: 'ISSUE_NOT_COMPLETED',
        retryable: false,
        error:
          'A postmortem requires the Done status category. ' +
          'Do not change the document type automatically. ' +
          'Request separate user approval for a runbook.',
        statusCategory: eligibility.statusCategory,
        resolution: eligibility.resolution,
        warnings: metadataWarnings,
      };
    }

    const siteUrl = await getSiteUrl();

    // Stable title, independent of Rovo wording.
    const typeLabel =
      documentType === 'postmortem'
        ? 'Incident Postmortem'
        : 'Troubleshooting Runbook';

    const title =
      `ContextFlow — ${issue.key} — ${typeLabel}`;

    const storage = buildRunbookStorage({
      issueKey: issue.key,
      issueSummary: issue.fields.summary,
      documentType,
      markdown: content,
      siteUrl,
    });

    const page = await publishConfluencePage({
      spaceKey,
      title,
      storage,
      siteUrl,
      issueKey: issue.key,
    });

    // Publication has succeeded.
    // Linking failures must be treated separately.
    let remoteLinkId: string | null = null;

    const warnings: string[] = [];

    try {
      remoteLinkId = await linkPageToIssue(
        issue.key,
        page.pageId,
        page.title,
        page.url,
      );
    } catch (error) {
      warnings.push(errorMessage(error));
    }

    const durationMs = Date.now() - startedAt;

    console.log(JSON.stringify({
      action: 'publish-runbook',
      success: true,
      documentType,
      statusCategory: eligibility.statusCategory,
      hasResolution: Boolean(eligibility.resolution),
      metadataWarningCount: metadataWarnings.length,
      pageCreated: page.created,
      pageReused: page.reused,
      jiraLinked: remoteLinkId !== null,
      warningCount: warnings.length,
      durationMs,
    }));

    return {
      success: true,
      partial: warnings.length > 0,
      issueKey: issue.key,
      documentType,
      pageId: page.pageId,
      title: page.title,
      pageUrl: page.url,
      spaceKey: page.spaceKey,
      spaceName: page.spaceName,
      pageCreated: page.created,
      pageReused: page.reused,
      contentUpdated: false,
      jiraLinked: remoteLinkId !== null,
      remoteLinkId,
      metadataWarnings,
      warnings,
      durationMs,
      message: page.created
        ? 'New engineering document published.'
        : 'Existing document reused without overwriting its content.',
    };

  } catch (error) {
    const message = errorMessage(error);

    console.error(JSON.stringify({
      action: 'publish-runbook',
      success: false,
      error: message,
      durationMs: Date.now() - startedAt,
    }));

    return {
      success: false,
      error: message,
    };
  }
}
