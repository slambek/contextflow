import test from 'node:test';
import assert from 'node:assert/strict';

import {
  scoreRelevance,
  isRelevant,
} from '../src/utils/relevance';

import {
  document,
  paragraph,
  upsertAnalysis,
} from '../src/utils/adf';

import {
  extractDescriptionEvidence,
} from '../src/utils/evidence';

test('scores title matches', () => {
  const result = scoreRelevance(
    'Payment Gateway',
    '',
    ['payment'],
  );

  assert.equal(result.score, 5);
  assert.deepEqual(result.titleMatches, ['payment']);
});

test('scores content matches', () => {
  const result = scoreRelevance(
    'Engineering Notes',
    'Investigate gateway latency.',
    ['gateway'],
  );

  assert.equal(result.score, 2);
});

test('adds a multiple keyword bonus', () => {
  const result = scoreRelevance(
    'Payment Gateway',
    '',
    ['payment', 'gateway'],
  );

  assert.equal(result.score, 13);
  assert.equal(isRelevant(result), true);
});

test('combines title and content matches', () => {
  const result = scoreRelevance(
    'Payment Gateway',
    'Investigate payment latency.',
    ['payment'],
  );

  assert.equal(result.score, 7);
  assert.equal(isRelevant(result), true);
});

test('rejects a single title-only match', () => {
  const result = scoreRelevance(
    'Gateway Configuration',
    'Unrelated engineering information.',
    ['gateway'],
  );

  assert.equal(result.score, 5);
  assert.equal(isRelevant(result), false);
});

test('rejects a single content-only match', () => {
  const result = scoreRelevance(
    'Engineering Notes',
    'Investigate payment failures.',
    ['payment'],
  );

  assert.equal(isRelevant(result), false);
});

test('rejects completely unrelated records', () => {
  const result = scoreRelevance(
    'Office Management',
    'Meeting room reservations.',
    ['payment', 'gateway', 'timeout'],
  );

  assert.equal(result.score, 0);
  assert.equal(isRelevant(result), false);
});

test('matches complete words rather than substrings', () => {
  const result = scoreRelevance(
    'Payment Gateway',
    'Payment processing.',
    ['pay'],
  );

  assert.equal(result.score, 0);
});

test('supports common plural forms', () => {
  const result = scoreRelevance(
    'Payment Failures',
    'Payments sometimes fail.',
    ['payment', 'failure'],
  );

  assert.deepEqual(
    result.matchedKeywords,
    ['payment', 'failure'],
  );

  assert.equal(isRelevant(result), true);
});

test('supports plural search keywords', () => {
  const result = scoreRelevance(
    'Payment Failure',
    'Payment request failed.',
    ['payments'],
  );

  assert.equal(result.score, 7);
});

test('normalizes keyword casing', () => {
  const result = scoreRelevance(
    'Payment Gateway',
    'Payment failed.',
    ['PAYMENT'],
  );

  assert.deepEqual(
    result.matchedKeywords,
    ['payment'],
  );
});

test('does not inflate scores for duplicate keywords', () => {
  const single = scoreRelevance(
    'Payment Gateway',
    'Payment failed.',
    ['payment'],
  );

  const duplicate = scoreRelevance(
    'Payment Gateway',
    'Payment failed.',
    ['payment', 'payment', 'PAYMENT'],
  );

  assert.deepEqual(single, duplicate);
});

test('does not inflate scores for repeated content', () => {
  const single = scoreRelevance(
    '',
    'payment',
    ['payment'],
  );

  const repeated = scoreRelevance(
    '',
    'payment '.repeat(100),
    ['payment'],
  );

  assert.deepEqual(single, repeated);
});

test('removes search highlighting markup', () => {
  const result = scoreRelevance(
    'Gateway',
    '@@@hl@@@gateway@@@endhl@@@ timeout',
    ['gateway', 'timeout'],
  );

  assert.equal(result.score, 12);
});

test('supports Unicode keywords', () => {
  const result = scoreRelevance(
    'Ошибка авторизации',
    'Ошибка при авторизации.',
    ['авторизации'],
  );

  assert.equal(result.score, 7);
});

test('rejects invalid search keywords', () => {
  const result = scoreRelevance(
    'Payment Gateway',
    'Payment failed.',
    ['', 'a', 'gateway"', '../payment'],
  );

  assert.equal(result.score, 0);
});

test('limits scoring to six unique keywords', () => {
  const keywords = [
    'payment',
    'gateway',
    'timeout',
    'checkout',
    'redis',
    'network',
    'database',
  ];

  const result = scoreRelevance(
    keywords.join(' '),
    '',
    keywords,
  );

  assert.equal(result.matchedKeywords.length, 6);
  assert.equal(
    result.matchedKeywords.includes('database'),
    false,
  );
});

test('excludes matches found only in previous AI analysis', () => {
  const original = document([
    paragraph('Users experience login failures.'),
  ]);

  const enriched = upsertAnalysis(
    original,
    'Possible Redis gateway timeout.',
  );

  const evidence = extractDescriptionEvidence(
    enriched.description,
  );

  const result = scoreRelevance(
    'Authentication failure',
    evidence.description,
    ['redis', 'gateway', 'timeout'],
  );

  assert.equal(result.score, 0);
  assert.equal(isRelevant(result), false);
});

test('preserves relevance of genuine source evidence', () => {
  const enriched = upsertAnalysis(
    document([
      paragraph(
        'Payment gateway timeout during checkout.',
      ),
    ]),
    'Unverified Kubernetes hypothesis.',
  );

  const evidence = extractDescriptionEvidence(
    enriched.description,
  );

  const result = scoreRelevance(
    'Payment Gateway Failure',
    evidence.description,
    ['payment', 'gateway', 'timeout'],
  );

  assert.equal(isRelevant(result), true);

  assert.deepEqual(
    result.matchedKeywords,
    ['payment', 'gateway', 'timeout'],
  );
});
