import api, { route } from '@forge/api';

import { getIssue } from '../services/jira';

import {
  validateIssueKey,
  errorMessage,
} from '../utils/text';

import {
  document,
  paragraph,
  upsertAnalysis,
} from '../utils/adf';

interface EnrichTicketInput {
  issueKey: string;
  analysis: string;
  priority?: string;
  confirmed: boolean;
}

interface JiraPriority {
  id: string;
  name: string;
}

interface EditMetadata {
  fields?: {
    description?: {
      operations?: string[];
    };
    priority?: {
      allowedValues?: JiraPriority[];
    };
  };
}

const JSON_HEADERS = {
  Accept: 'application/json',
  'Content-Type': 'application/json',
};

async function getEditMetadata(
  issueKey: string,
): Promise<EditMetadata> {
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}/editmeta`,
    {
      headers: {
        Accept: 'application/json',
      },
    },
  );

  if (!response.ok) {
    throw new Error(
      `Jira edit metadata failed: HTTP ${response.status}`,
    );
  }

  return await response.json() as EditMetadata;
}

function validateAnalysis(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('Engineering analysis is required.');
  }

  const analysis = value.trim();

  if (analysis.length < 50) {
    throw new Error('Engineering analysis is too short.');
  }

  if (analysis.length > 18000) {
    throw new Error('Engineering analysis is too long.');
  }

  return analysis;
}

export async function enrichTicket(
  payload: EnrichTicketInput,
) {
  const startedAt = Date.now();

  try {
    const issueKey = validateIssueKey(
      payload?.issueKey,
    );

    // Defense in depth: reject requests without
    // the expected confirmation input.
    // This is not independent proof of user consent.
    if (payload.confirmed !== true) {
      return {
        success: false,
        code: 'CONFIRMATION_REQUIRED',
        error:
          'Show the proposed changes and obtain ' +
          'explicit user confirmation first.',
      };
    }

    const analysis = validateAnalysis(
      payload.analysis,
    );

    const issue = await getIssue(issueKey);

    const metadata = await getEditMetadata(
      issue.key,
    );

    if (!metadata.fields?.description) {
      throw new Error(
        'The issue description is not editable.',
      );
    }

    const serverResponse =
      await api.asUser().requestJira(
        route`/rest/api/3/serverInfo`,
        {
          headers: {
            Accept: 'application/json',
          },
        },
      );

    if (!serverResponse.ok) {
      throw new Error(
        `Jira site lookup failed: HTTP ${
          serverResponse.status
        }`,
      );
    }

    const serverInfo =
      await serverResponse.json() as {
        baseUrl: string;
      };

    if (!serverInfo.baseUrl) {
      throw new Error('Jira site URL is unavailable.');
    }

    const result = upsertAnalysis(
      issue.fields.description,
      analysis,
      serverInfo.baseUrl,
    );

    const fields: Record<string, unknown> = {};

    if (result.changed) {
      fields.description = result.description;
    }

    const previousPriority =
      issue.fields.priority?.name ?? null;

    let currentPriority = previousPriority;

    let priorityChanged = false;

    if (
      payload.priority !== undefined &&
      typeof payload.priority !== 'string'
    ) {
      throw new Error('Invalid priority input.');
    }

    const requestedPriority =
      payload.priority?.trim();

    if (
      requestedPriority &&
      requestedPriority.toLowerCase() !==
        previousPriority?.toLowerCase()
    ) {
      const allowed =
        metadata.fields.priority?.allowedValues ?? [];

      const selected = allowed.find(
        item =>
          item.name.toLowerCase() ===
          requestedPriority.toLowerCase(),
      );

      if (!selected) {
        return {
          success: false,
          code: 'INVALID_PRIORITY',
          error:
            'Requested priority is unavailable ' +
            'or not editable for this issue.',
          availablePriorities: allowed.map(
            item => item.name,
          ),
        };
      }

      fields.priority = {
        id: selected.id,
      };

      currentPriority = selected.name;
      priorityChanged = true;
    }

    // Identical analysis and priority:
    // avoid unnecessary writes and audit comments.
    if (!Object.keys(fields).length) {
      console.log(JSON.stringify({
        action: 'enrich-ticket',
        success: true,
        unchanged: true,
        durationMs: Date.now() - startedAt,
      }));

      return {
        success: true,
        unchanged: true,
        issueKey: issue.key,
        message:
          'The requested enrichment is already applied.',
        currentPriority,
      };
    }

    // Re-read the issue before updating to detect
    // intervening edits to description or priority.
    const latest = await getIssue(issue.key);

    if (
      JSON.stringify(latest.fields.description) !==
        JSON.stringify(issue.fields.description) ||
      latest.fields.priority?.id !==
        issue.fields.priority?.id
    ) {
      return {
        success: false,
        code: 'CONCURRENT_MODIFICATION',
        error:
          'The issue changed during enrichment. ' +
          'Retrieve fresh context and try again.',
      };
    }

    const response = await api.asUser().requestJira(
      route`/rest/api/3/issue/${issue.key}`,
      {
        method: 'PUT',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          fields,
        }),
      },
    );

    if (!response.ok) {
      throw new Error(
        `Jira update failed: HTTP ${response.status}`,
      );
    }

    // The issue is updated at this point.
    // A comment failure must not be reported as
    // a failed description update.
    let commentId: string | null = null;

    const warnings: string[] = [];

    try {
      const commentBody = document([
        paragraph(
          'ContextFlow engineering analysis updated.',
        ),
        paragraph(
          result.replaced
            ? 'Existing ContextFlow analysis replaced.'
            : 'Original bug report preserved.',
        ),
        paragraph(
          `Priority: ${
            previousPriority ?? 'Unknown'
          } → ${
            currentPriority ?? 'Unknown'
          }`,
        ),
        paragraph(
          'Root cause hypotheses require ' +
          'engineering verification.',
        ),
      ]);

      const commentResponse =
        await api.asUser().requestJira(
          route`/rest/api/3/issue/${issue.key}/comment`,
          {
            method: 'POST',
            headers: JSON_HEADERS,
            body: JSON.stringify({
              body: commentBody,
            }),
          },
        );

      if (!commentResponse.ok) {
        throw new Error(
          `Audit comment failed: HTTP ${
            commentResponse.status
          }`,
        );
      }

      const comment =
        await commentResponse.json() as {
          id: string;
        };

      commentId = comment.id;
    } catch (error) {
      warnings.push(errorMessage(error));
    }

    const durationMs = Date.now() - startedAt;

    console.log(JSON.stringify({
      action: 'enrich-ticket',
      success: true,
      descriptionUpdated: result.changed,
      analysisReplaced: result.replaced,
      priorityChanged,
      commentAdded: Boolean(commentId),
      warningCount: warnings.length,
      durationMs,
    }));

    return {
      success: true,
      partial: warnings.length > 0,
      issueKey: issue.key,
      descriptionUpdated: result.changed,
      originalDescriptionPreserved: true,
      analysisReplaced: result.replaced,
      previousPriority,
      currentPriority,
      priorityChanged,
      commentId,
      warnings,
      durationMs,
    };

  } catch (error) {
    const message = errorMessage(error);

    console.error(JSON.stringify({
      action: 'enrich-ticket',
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
