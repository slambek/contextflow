import type { AdfNode } from '../types';

import { findAnalysisBoundaries } from './adf';

import {
  adfToText,
  truncate,
} from './text';

const DESCRIPTION_LIMIT = 3000;

export type DescriptionEvidenceStatus =
  | 'available'
  | 'empty'
  | 'withheld';

export interface DescriptionEvidence {
  description: string;
  descriptionAvailable: boolean;
  descriptionTruncated: boolean;
  descriptionOriginalLength: number | null;
  descriptionEvidenceStatus: DescriptionEvidenceStatus;
  previousAnalysisPresent: boolean | null;
  previousAnalysisExcluded: boolean;
  evidenceWarning: string | null;
}

function unavailableEvidence(
  status: 'empty' | 'withheld',
  warning: string | null = null,
): DescriptionEvidence {
  return {
    description: '',
    descriptionAvailable: false,
    descriptionTruncated: false,
    descriptionOriginalLength:
      status === 'empty' ? 0 : null,
    descriptionEvidenceStatus: status,
    previousAnalysisPresent:
      status === 'empty' ? false : null,
    previousAnalysisExcluded: false,
    evidenceWarning: warning,
  };
}

/**
 * Return Jira description evidence without previously
 * generated ContextFlow analysis.
 *
 * Content outside the managed analysis block is preserved,
 * but its authorship and factual accuracy are not verified.
 */
export function extractDescriptionEvidence(
  existing: AdfNode | null | undefined,
): DescriptionEvidence {
  if (existing == null) {
    return unavailableEvidence('empty');
  }

  if (
    existing.type !== 'doc' ||
    !Array.isArray(existing.content)
  ) {
    return unavailableEvidence(
      'withheld',
      'Unsupported Jira description format. ' +
      'Description excluded from evidence.',
    );
  }

  try {
    const boundaries = findAnalysisBoundaries(
      existing.content,
    );

    const original = boundaries
      ? [
          ...existing.content.slice(
            0,
            boundaries.start,
          ),
          ...existing.content.slice(
            boundaries.end + 1,
          ),
        ]
      : existing.content;

    const text = adfToText({
      type: 'doc',
      content: original,
    }).trim();

    return {
      description: truncate(
        text,
        DESCRIPTION_LIMIT,
      ),
      descriptionAvailable: Boolean(text),
      descriptionTruncated:
        text.length > DESCRIPTION_LIMIT,
      descriptionOriginalLength: text.length,
      descriptionEvidenceStatus:
        text ? 'available' : 'empty',
      previousAnalysisPresent:
        boundaries !== null,
      previousAnalysisExcluded:
        boundaries !== null,
      evidenceWarning: null,
    };
  } catch {
    return unavailableEvidence(
      'withheld',
      'Jira description could not be safely ' +
      'separated from previous ContextFlow analysis. ' +
      'Manual review required.',
    );
  }
}
