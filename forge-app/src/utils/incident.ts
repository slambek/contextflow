import type { JiraIssue } from '../types';

export interface PostmortemEligibility {
  eligible: boolean;
  statusCategory: string | null;
  resolution: string | null;
  warnings: string[];
}

export function evaluatePostmortemEligibility(
  issue: JiraIssue,
): PostmortemEligibility {
  const category =
    issue.fields.status?.statusCategory?.key
      ?.trim()
      .toLowerCase() ?? null;

  const resolution =
    issue.fields.resolution?.name ?? null;

  const warnings: string[] = [];

  const eligible = category === 'done';

  if (eligible && !resolution) {
    warnings.push(
      'The issue is in the Done status category, ' +
      'but its Jira Resolution field is empty.',
    );
  }

  if (!eligible && resolution) {
    warnings.push(
      'The issue has a Resolution value, ' +
      'but is not in the Done status category.',
    );
  }

  return {
    eligible,
    statusCategory: category,
    resolution,
    warnings,
  };
}
