import test from 'node:test';
import assert from 'node:assert/strict';

import {
  expandProjectKeywords,
  shouldExpandContext,
} from '../src/utils/context-expansion';

test('extracts technical context from project history', () => {
  const result = expandProjectKeywords([
    'Kubernetes application containers repeatedly OOMKilled',
    'Readiness probe failures during deployment',
    'Intermittent Kubernetes DNS resolution failures',
  ]);

  assert.ok(result.includes('kubernetes'));
  assert.ok(result.includes('readiness'));
  assert.ok(result.includes('dns'));
  assert.ok(result.includes('oomkilled'));
});

test('expands authentication context without hardcoded domains', () => {
  const result = expandProjectKeywords([
    'Unexpected logout after JWT expiration',
    'Concurrent OAuth refresh token reuse',
    'API rate limiting behind shared proxy',
  ]);

  assert.ok(result.includes('jwt'));
  assert.ok(result.includes('oauth'));
  assert.ok(result.includes('api'));
});

test('removes generic incident vocabulary', () => {
  const result = expandProjectKeywords([
    'Application service failure during deployment',
  ]);

  assert.deepEqual(result, ['deployment']);
});

test('prioritizes shared project terminology', () => {
  const result = expandProjectKeywords([
    'Kubernetes memory exhaustion',
    'Kubernetes DNS failures',
    'Kubernetes readiness probe',
  ]);

  assert.equal(result[0], 'kubernetes');
});

test('does not exceed six unique keywords', () => {
  const result = expandProjectKeywords([
    'Redis PostgreSQL Docker Kubernetes',
    'Nginx Terraform Prometheus Grafana',
    'OAuth JWT API gateway',
  ]);

  assert.ok(result.length <= 6);
  assert.equal(new Set(result).size, result.length);
});

test('handles empty project history', () => {
  assert.deepEqual(expandProjectKeywords([]), []);
});

test('handles empty and generic titles', () => {
  assert.deepEqual(
    expandProjectKeywords([
      '',
      'Application service failure',
    ]),
    [],
  );
});

test('limits history inspection to ten titles', () => {
  const result = expandProjectKeywords([
    ...Array(10).fill('Redis connection'),
    'Kubernetes memory',
  ]);

  assert.ok(!result.includes('kubernetes'));
});

test('expands context after a successful empty search', () => {
  assert.equal(shouldExpandContext(true, 0), true);
});

test('preserves successful primary results', () => {
  assert.equal(shouldExpandContext(true, 3), false);
});

test('does not expand after a failed primary search', () => {
  assert.equal(shouldExpandContext(false, 0), false);
});
