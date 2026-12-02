import test from 'node:test';
import assert from 'node:assert/strict';

import {
  document,
  paragraph,
  heading,
  upsertAnalysis,
  findAnalysisBoundaries,
} from '../src/utils/adf';

import {
  extractDescriptionEvidence,
} from '../src/utils/evidence';

import {
  extractIssueKeywords,
} from '../src/utils/text';

const START = 'ContextFlow — Engineering Analysis';
const END = 'ContextFlow — End of Analysis';

const ORIGINAL = document([
  paragraph('Checkout intermittently fails.'),
]);

test('extracts an unmodified Jira description', () => {
  const result = extractDescriptionEvidence(ORIGINAL);

  assert.equal(
    result.description,
    'Checkout intermittently fails.',
  );

  assert.equal(result.descriptionAvailable, true);
  assert.equal(result.descriptionTruncated, false);
  assert.equal(result.previousAnalysisPresent, false);
  assert.equal(result.previousAnalysisExcluded, false);
  assert.equal(result.descriptionEvidenceStatus, 'available');
  assert.equal(result.evidenceWarning, null);
});

test('handles a missing description', () => {
  const result = extractDescriptionEvidence(undefined);

  assert.equal(result.description, '');
  assert.equal(result.descriptionAvailable, false);
  assert.equal(result.descriptionOriginalLength, 0);
  assert.equal(result.descriptionEvidenceStatus, 'empty');
  assert.equal(result.evidenceWarning, null);
});

test('handles a null description', () => {
  const result = extractDescriptionEvidence(null);

  assert.equal(result.descriptionEvidenceStatus, 'empty');
  assert.equal(result.previousAnalysisPresent, false);
});

test('handles an empty ADF document', () => {
  const result = extractDescriptionEvidence(
    document([]),
  );

  assert.equal(result.description, '');
  assert.equal(result.descriptionAvailable, false);
  assert.equal(result.descriptionEvidenceStatus, 'empty');
});

test('excludes a previously generated analysis block', () => {
  const enriched = upsertAnalysis(
    ORIGINAL,
    '# Root Cause Hypotheses\nRedis connection exhaustion.',
  );

  const result = extractDescriptionEvidence(
    enriched.description,
  );

  assert.equal(
    result.description,
    'Checkout intermittently fails.',
  );

  assert.equal(
    result.description.includes('Redis'),
    false,
  );

  assert.equal(result.previousAnalysisPresent, true);
  assert.equal(result.previousAnalysisExcluded, true);
});

test('preserves manual notes after the AI block', () => {
  const enriched = upsertAnalysis(
    ORIGINAL,
    'Unverified database hypothesis.',
  );

  enriched.description.content.push(
    paragraph('Developer note: HTTP 504 confirmed.'),
  );

  const result = extractDescriptionEvidence(
    enriched.description,
  );

  assert.equal(
    result.description,
    'Checkout intermittently fails.\n' +
    'Developer note: HTTP 504 confirmed.',
  );
});

test('preserves manual notes before the AI block', () => {
  const enriched = upsertAnalysis(
    ORIGINAL,
    'Unverified database hypothesis.',
  );

  enriched.description.content.unshift(
    paragraph('Observed during peak traffic.'),
  );

  const result = extractDescriptionEvidence(
    enriched.description,
  );

  assert.match(
    result.description,
    /^Observed during peak traffic\./,
  );

  assert.equal(
    result.description.includes('hypothesis'),
    false,
  );
});

test('does not mutate the source ADF document', () => {
  const enriched = upsertAnalysis(
    ORIGINAL,
    'Possible gateway timeout.',
  );

  const snapshot = JSON.stringify(
    enriched.description,
  );

  extractDescriptionEvidence(
    enriched.description,
  );

  assert.equal(
    JSON.stringify(enriched.description),
    snapshot,
  );
});

test('withholds description with a missing end marker', () => {
  const broken = document([
    paragraph('Original issue'),
    heading(START),
    paragraph('Unverified generated content'),
  ]);

  const result = extractDescriptionEvidence(broken);

  assert.equal(result.description, '');
  assert.equal(result.descriptionAvailable, false);
  assert.equal(result.descriptionEvidenceStatus, 'withheld');
  assert.equal(result.previousAnalysisPresent, null);
  assert.ok(result.evidenceWarning);
});

test('withholds description with a missing start marker', () => {
  const broken = document([
    paragraph('Potential generated content'),
    heading(END),
  ]);

  const result = extractDescriptionEvidence(broken);

  assert.equal(result.descriptionEvidenceStatus, 'withheld');
  assert.ok(result.evidenceWarning);
});

test('withholds descriptions with duplicate marker pairs', () => {
  const broken = document([
    heading(START),
    paragraph('First analysis'),
    heading(END),
    heading(START),
    paragraph('Second analysis'),
    heading(END),
  ]);

  const result = extractDescriptionEvidence(broken);

  assert.equal(result.description, '');
  assert.equal(result.descriptionEvidenceStatus, 'withheld');
});

test('withholds descriptions with reversed boundaries', () => {
  const broken = document([
    heading(END),
    paragraph('Unknown content'),
    heading(START),
  ]);

  const result = extractDescriptionEvidence(broken);

  assert.equal(result.descriptionEvidenceStatus, 'withheld');
});

test('withholds unsupported description formats', () => {
  const result = extractDescriptionEvidence({
    type: 'unknown',
    text: 'Potential source evidence',
  });

  assert.equal(result.description, '');
  assert.equal(result.descriptionEvidenceStatus, 'withheld');
  assert.ok(result.evidenceWarning);
});

test('marks long descriptions as truncated', () => {
  const input = document([
    paragraph('x'.repeat(4000)),
  ]);

  const result = extractDescriptionEvidence(input);

  assert.equal(result.descriptionTruncated, true);
  assert.equal(result.descriptionOriginalLength, 4000);
  assert.equal(result.description.length, 3003);
  assert.ok(result.description.endsWith('...'));
});

test('does not mark exact-limit descriptions as truncated', () => {
  const result = extractDescriptionEvidence(
    document([
      paragraph('x'.repeat(3000)),
    ]),
  );

  assert.equal(result.descriptionTruncated, false);
  assert.equal(result.descriptionOriginalLength, 3000);
});

test('excludes AI content before applying truncation', () => {
  const enriched = upsertAnalysis(
    ORIGINAL,
    'Unverified hypothesis '.repeat(500),
  );

  const result = extractDescriptionEvidence(
    enriched.description,
  );

  assert.equal(result.descriptionTruncated, false);

  assert.equal(
    result.description,
    'Checkout intermittently fails.',
  );
});

test('reports an empty original description after isolation', () => {
  const enriched = upsertAnalysis(
    null,
    'Generated analysis without an original report.',
  );

  const result = extractDescriptionEvidence(
    enriched.description,
  );

  assert.equal(result.descriptionAvailable, false);
  assert.equal(result.descriptionEvidenceStatus, 'empty');
  assert.equal(result.previousAnalysisPresent, true);
  assert.equal(result.previousAnalysisExcluded, true);
});

test('fallback keywords exclude previous AI hypotheses', () => {
  const enriched = upsertAnalysis(
    document([
      paragraph('Checkout timeout'),
    ]),
    'Redis Kubernetes PostgreSQL',
  );

  const result = extractDescriptionEvidence(
    enriched.description,
  );

  const keywords = extractIssueKeywords(
    'Payment failure',
    result.description,
  );

  assert.deepEqual(
    keywords,
    ['payment', 'failure', 'checkout', 'timeout'],
  );

  assert.equal(keywords.includes('redis'), false);
  assert.equal(keywords.includes('kubernetes'), false);
  assert.equal(keywords.includes('postgresql'), false);
});

test('shared boundary detection identifies the managed block', () => {
  const nodes = [
    paragraph('Original report'),
    heading(START),
    paragraph('Generated analysis'),
    heading(END),
    paragraph('Developer note'),
  ];

  assert.deepEqual(
    findAnalysisBoundaries(nodes),
    { start: 1, end: 3 },
  );
});

test('shared boundary detection returns null without markers', () => {
  assert.equal(
    findAnalysisBoundaries(ORIGINAL.content),
    null,
  );
});

test('ordinary paragraphs containing marker text are preserved', () => {
  const result = extractDescriptionEvidence(
    document([
      paragraph(START),
      paragraph('Manual documentation of marker behavior.'),
    ]),
  );

  assert.equal(result.previousAnalysisPresent, false);

  assert.ok(
    result.description.includes(
      'Manual documentation of marker behavior.',
    ),
  );
});
