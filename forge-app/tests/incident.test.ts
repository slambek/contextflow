import test from 'node:test';
import assert from 'node:assert/strict';

import type { JiraIssue } from '../src/types';

import {
  evaluatePostmortemEligibility,
} from '../src/utils/incident';

function makeIssue(
  category?: string,
  resolution: string | null = null,
): JiraIssue {
  return {
    id: '10001',
    key: 'PAY-1',
    fields: {
      summary: 'Payment gateway timeout',
      status: {
        name: category ?? 'Unknown',
        statusCategory: category
          ? {
              id: 3,
              key: category,
              name: category,
            }
          : undefined,
      },
      resolution: resolution
        ? { name: resolution }
        : null,
    },
  };
}

test('allows completed issue with resolution', () => {
  const result = evaluatePostmortemEligibility(
    makeIssue('done', 'Fixed'),
  );

  assert.equal(result.eligible, true);
  assert.equal(result.warnings.length, 0);
});

test('allows completed issue without resolution', () => {
  const result = evaluatePostmortemEligibility(
    makeIssue('done'),
  );

  assert.equal(result.eligible, true);
  assert.equal(result.resolution, null);
  assert.equal(result.warnings.length, 1);
});

test('rejects an in-progress issue', () => {
  const result = evaluatePostmortemEligibility(
    makeIssue('indeterminate'),
  );

  assert.equal(result.eligible, false);
});

test('rejects an open issue', () => {
  const result = evaluatePostmortemEligibility(
    makeIssue('new'),
  );

  assert.equal(result.eligible, false);
});

test('rejects reopened issue with stale resolution', () => {
  const result = evaluatePostmortemEligibility(
    makeIssue('indeterminate', 'Fixed'),
  );

  assert.equal(result.eligible, false);
  assert.equal(result.warnings.length, 1);
});

test('rejects missing status category', () => {
  const result = evaluatePostmortemEligibility(
    makeIssue(undefined, 'Fixed'),
  );

  assert.equal(result.eligible, false);
});

test('normalizes status category key casing', () => {
  const result = evaluatePostmortemEligibility(
    makeIssue('DONE', 'Fixed'),
  );

  assert.equal(result.eligible, true);
});

test('returns status and resolution metadata', () => {
  const result = evaluatePostmortemEligibility(
    makeIssue('done', 'Fixed'),
  );

  assert.equal(result.statusCategory, 'done');
  assert.equal(result.resolution, 'Fixed');
});
