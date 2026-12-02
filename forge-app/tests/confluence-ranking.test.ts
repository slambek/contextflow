import test from 'node:test';
import assert from 'node:assert/strict';

import {
  rankPage,
} from '../src/utils/confluence-ranking';

const SITE = 'https://example.atlassian.net';

const KEYWORDS = [
  'payment',
  'gateway',
  'timeout',
  'checkout',
];

test('accepts numeric Confluence page IDs', () => {
  const result = rankPage(
    {
      content: {
        id: '2588981',
        title: 'Payment Gateway Troubleshooting Runbook',
      },
      excerpt: 'Payment gateway timeout during checkout.',
    },
    KEYWORDS,
    SITE,
  );

  assert.ok(result);
  assert.equal(result.id, '2588981');
  assert.equal(result.score, 21);
});

test('builds absolute URLs for ranked candidates', () => {
  const result = rankPage(
    {
      content: {
        id: '2588981',
        title: 'Payment Gateway',
      },
      url: '/spaces/ENG/pages/2588981/Runbook',
    },
    KEYWORDS,
    SITE,
  );

  assert.equal(
    result?.url,
    `${SITE}/wiki/pages/viewpage.action?pageId=2588981`,
  );
});

test('rejects malformed Confluence page IDs', () => {
  for (const id of [
    '',
    'abc',
    '../123',
    '123?redirect=example',
    '123&test=1',
  ]) {
    assert.equal(
      rankPage(
        {
          content: {
            id,
            title: 'Payment Gateway',
          },
        },
        KEYWORDS,
        SITE,
      ),
      null,
    );
  }
});

test('rejects candidates without content metadata', () => {
  assert.equal(
    rankPage(
      {
        title: 'Payment Gateway',
        excerpt: 'Gateway timeout.',
      },
      KEYWORDS,
      SITE,
    ),
    null,
  );
});

test('uses fallback title when content title is missing', () => {
  const result = rankPage(
    {
      content: {
        id: '12345',
      },
      title: 'Payment Gateway',
      excerpt: 'Gateway timeout.',
    },
    KEYWORDS,
    SITE,
  );

  assert.equal(result?.title, 'Payment Gateway');
  assert.ok(result);
  assert.ok(result.score > 0);
});

test('does not trust external search result URLs', () => {
  const result = rankPage(
    {
      content: {
        id: '12345',
        title: 'Payment Gateway',
      },
      url: 'https://example.com/untrusted',
    },
    KEYWORDS,
    SITE,
  );

  assert.equal(
    result?.url,
    `${SITE}/wiki/pages/viewpage.action?pageId=12345`,
  );
});

test('returns zero relevance for unrelated candidates', () => {
  const result = rankPage(
    {
      content: {
        id: '12345',
        title: 'Office Management',
      },
      excerpt: 'Meeting room reservations.',
    },
    KEYWORDS,
    SITE,
  );

  assert.ok(result);
  assert.equal(result.score, 0);
  assert.deepEqual(result.matchedKeywords, []);
});
