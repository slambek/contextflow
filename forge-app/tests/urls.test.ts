import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeSiteUrl,
  buildJiraIssueUrl,
  buildConfluencePageUrl,
} from '../src/utils/urls';

const SITE = 'https://example.atlassian.net';

test('accepts a valid Atlassian Cloud site', () => {
  assert.equal(
    normalizeSiteUrl(SITE),
    SITE,
  );
});

test('removes trailing slash from site URL', () => {
  assert.equal(
    normalizeSiteUrl(`${SITE}/`),
    SITE,
  );
});

test('normalizes site URL to origin', () => {
  assert.equal(
    normalizeSiteUrl(`${SITE}/jira`),
    SITE,
  );
});

test('rejects insecure HTTP site URLs', () => {
  assert.throws(() =>
    normalizeSiteUrl('http://example.atlassian.net'),
  );
});

test('rejects external domains', () => {
  assert.throws(() =>
    normalizeSiteUrl('https://example.com'),
  );
});

test('rejects Atlassian hostname impersonation', () => {
  assert.throws(() =>
    normalizeSiteUrl(
      'https://example.atlassian.net.evil.example',
    ),
  );
});

test('rejects Studio URLs', () => {
  assert.throws(() =>
    normalizeSiteUrl('https://studio.atlassian.com'),
  );
});

test('rejects credentials inside site URL', () => {
  assert.throws(() =>
    normalizeSiteUrl(
      'https://user:pass@example.atlassian.net',
    ),
  );
});

test('rejects non-standard ports', () => {
  assert.throws(() =>
    normalizeSiteUrl(`${SITE}:8080`),
  );
});

test('rejects malformed site URLs', () => {
  assert.throws(() =>
    normalizeSiteUrl('not-a-url'),
  );
});

test('builds an absolute Jira issue URL', () => {
  assert.equal(
    buildJiraIssueUrl(SITE, 'CFPAY-4'),
    `${SITE}/browse/CFPAY-4`,
  );
});

test('normalizes lowercase Jira issue keys', () => {
  assert.equal(
    buildJiraIssueUrl(SITE, 'cfpay-4'),
    `${SITE}/browse/CFPAY-4`,
  );
});

test('trims whitespace from issue keys', () => {
  assert.equal(
    buildJiraIssueUrl(SITE, ' CFPAY-4 '),
    `${SITE}/browse/CFPAY-4`,
  );
});

test('supports different Jira project keys', () => {
  for (const key of [
    'CFAUTH-4',
    'CFINFRA-5',
    'PAY-123',
    'TEAM_2-10',
  ]) {
    assert.equal(
      buildJiraIssueUrl(SITE, key),
      `${SITE}/browse/${key}`,
    );
  }
});

test('rejects invalid Jira issue keys', () => {
  for (const key of [
    '',
    'PAY',
    '../PAY-1',
    'PAY-1?test=1',
    'PAY-1#fragment',
  ]) {
    assert.throws(() =>
      buildJiraIssueUrl(SITE, key),
    );
  }
});

test('builds an absolute Confluence page URL', () => {
  assert.equal(
    buildConfluencePageUrl(SITE, '2589027'),
    `${SITE}/wiki/pages/viewpage.action?pageId=2589027`,
  );
});

test('rejects invalid Confluence page IDs', () => {
  for (const id of [
    '',
    'abc',
    '../123',
    '123&redirect=example',
    '123#fragment',
  ]) {
    assert.throws(() =>
      buildConfluencePageUrl(SITE, id),
    );
  }
});

test('supports independent Atlassian installations', () => {
  const otherSite =
    'https://another-company.atlassian.net';

  assert.equal(
    buildJiraIssueUrl(otherSite, 'BUG-42'),
    `${otherSite}/browse/BUG-42`,
  );

  assert.equal(
    buildConfluencePageUrl(otherSite, '12345'),
    `${otherSite}/wiki/pages/viewpage.action?pageId=12345`,
  );
});

test('source URL builders reject external origins', () => {
  assert.throws(() =>
    buildJiraIssueUrl(
      'https://example.com',
      'PAY-1',
    ),
  );

  assert.throws(() =>
    buildConfluencePageUrl(
      'https://example.com',
      '12345',
    ),
  );
});
