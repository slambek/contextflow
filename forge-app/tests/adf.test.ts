import test from 'node:test';
import assert from 'node:assert/strict';

import {
  paragraph,
  heading,
  document,
  analysisToNodes,
  upsertAnalysis,
} from '../src/utils/adf';

import type { AdfNode } from '../src/types';

const SITE = 'https://example.atlassian.net';

const START = 'ContextFlow — Engineering Analysis';
const END = 'ContextFlow — End of Analysis';

const ORIGINAL = document([
  paragraph('Customers report checkout errors.'),
]);

const ANALYSIS = [
  '# Confirmed Facts',
  'Checkout intermittently fails.',
  '',
  '# Investigation Plan',
  '- Review application logs.',
  '- Check gateway latency.',
].join('\n');

test('adds analysis to original description', () => {
  const result = upsertAnalysis(
    ORIGINAL,
    ANALYSIS,
    SITE,
  );

  assert.equal(result.changed, true);
  assert.equal(result.replaced, false);

  assert.deepEqual(
    result.description.content[0],
    ORIGINAL.content[0],
  );
});

test('replaces existing analysis without duplication', () => {
  const first = upsertAnalysis(
    ORIGINAL,
    ANALYSIS,
    SITE,
  );

  const second = upsertAnalysis(
    first.description,
    ANALYSIS + '\n- Check transaction IDs.',
    SITE,
  );

  assert.equal(second.changed, true);
  assert.equal(second.replaced, true);

  const markers = second.description.content.filter(
    node =>
      node.type === 'heading' &&
      node.content?.[0]?.text === START,
  );

  assert.equal(markers.length, 1);
});

test('identical analysis is idempotent', () => {
  const first = upsertAnalysis(
    ORIGINAL,
    ANALYSIS,
    SITE,
  );

  const second = upsertAnalysis(
    first.description,
    ANALYSIS,
    SITE,
  );

  assert.equal(second.changed, false);
  assert.equal(second.replaced, true);

  assert.deepEqual(
    first.description,
    second.description,
  );
});

test('preserves manual notes outside analysis block', () => {
  const first = upsertAnalysis(
    ORIGINAL,
    ANALYSIS,
    SITE,
  );

  const note = paragraph(
    'Manual developer note: investigating.',
  );

  first.description.content.push(note);

  const second = upsertAnalysis(
    first.description,
    '# Updated Analysis\nNew findings.',
    SITE,
  );

  assert.deepEqual(
    second.description.content.at(-1),
    note,
  );
});

test('preserves formatted original ADF', () => {
  const original = document([
    {
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: 'Important original report',
          marks: [{ type: 'strong' }],
        },
      ],
    },
  ]);

  const result = upsertAnalysis(
    original,
    ANALYSIS,
  );

  assert.deepEqual(
    result.description.content[0],
    original.content[0],
  );
});

test('rejects incomplete analysis boundaries', () => {
  const broken = document([
    paragraph('Original report'),
    heading(START),
    paragraph('Incomplete analysis'),
  ]);

  assert.throws(
    () => upsertAnalysis(broken, ANALYSIS),
    /Invalid ContextFlow block boundaries/,
  );
});

test('rejects duplicate marker pairs', () => {
  const broken = document([
    heading(START),
    heading(END),
    heading(START),
    heading(END),
  ]);

  assert.throws(
    () => upsertAnalysis(broken, ANALYSIS),
    /Invalid ContextFlow block boundaries/,
  );
});

test('rejects reserved markers in input', () => {
  assert.throws(
    () => upsertAnalysis(
      ORIGINAL,
      `Injected marker: ${START}`,
    ),
    /reserved markers/,
  );
});

test('rejects empty analysis', () => {
  assert.throws(
    () => upsertAnalysis(ORIGINAL, '   '),
    /must not be empty/,
  );
});

test('rejects unsupported description format', () => {
  assert.throws(
    () => upsertAnalysis(
      { type: 'unknown' },
      ANALYSIS,
    ),
    /Unsupported existing description/,
  );
});

test('converts Markdown headings', () => {
  const nodes = analysisToNodes(
    '# Problem Summary',
  );

  assert.equal(nodes[0].type, 'heading');
  assert.equal(nodes[0].attrs?.level, 3);
});

test('converts bold text', () => {
  const nodes = analysisToNodes(
    '**Priority:** Medium',
  );

  assert.deepEqual(
    nodes[0].content?.[0]?.marks,
    [{ type: 'strong' }],
  );
});

test('converts inline code', () => {
  const nodes = analysisToNodes(
    'Review `payment-service` logs.',
  );

  const code = nodes[0].content?.find(
    node => node.text === 'payment-service',
  );

  assert.deepEqual(
    code?.marks,
    [{ type: 'code' }],
  );
});

test('converts italic text', () => {
  const nodes = analysisToNodes(
    '*Unverified hypothesis*',
  );

  assert.deepEqual(
    nodes[0].content?.[0]?.marks,
    [{ type: 'em' }],
  );
});

test('converts bullet lists', () => {
  const nodes = analysisToNodes(
    '- First item\n- Second item',
  );

  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].type, 'bulletList');
  assert.equal(nodes[0].content?.length, 2);
  assert.equal(
    nodes[0].content?.[0]?.type,
    'listItem',
  );
});

test('converts ordered lists', () => {
  const nodes = analysisToNodes(
    '1. First step\n2. Second step',
  );

  assert.equal(nodes[0].type, 'orderedList');
  assert.equal(nodes[0].content?.length, 2);
  assert.equal(nodes[0].attrs?.order, 1);
});

test('converts absolute Jira links', () => {
  const href = `${SITE}/browse/PAY-1`;

  const nodes = analysisToNodes(
    `[PAY-1](${href})`,
    SITE,
  );

  assert.deepEqual(
    nodes[0].content?.[0]?.marks,
    [
      {
        type: 'link',
        attrs: { href },
      },
    ],
  );
});

test('resolves relative Confluence URLs', () => {
  const nodes = analysisToNodes(
    '[Runbook](/spaces/ENG/pages/2588981/Runbook)',
    SITE,
  );

  assert.equal(
    nodes[0].content?.[0]?.marks?.[0]?.attrs?.href,
    `${SITE}/wiki/spaces/ENG/pages/2588981/Runbook`,
  );
});

test('does not create dangerous protocol links', () => {
  const nodes = analysisToNodes(
    '[Unsafe](javascript:alert)',
    SITE,
  );

  assert.equal(
    nodes[0].content?.[0]?.marks,
    undefined,
  );
});

test('ignores JSON property insertion order', () => {
  const first = upsertAnalysis(
    ORIGINAL,
    ANALYSIS,
    SITE,
  );

  const reordered = JSON.parse(
    JSON.stringify(
      first.description,
      (_key, value) => {
        if (
          value &&
          typeof value === 'object' &&
          !Array.isArray(value)
        ) {
          return Object.fromEntries(
            Object.entries(value).reverse(),
          );
        }

        return value;
      },
    ),
  ) as AdfNode;

  const second = upsertAnalysis(
    reordered,
    ANALYSIS,
    SITE,
  );

  assert.equal(second.changed, false);
});
