import { isDeepStrictEqual } from 'node:util';

import type {
  AdfNode,
  AdfMark,
} from '../types';

export interface AdfDocument {
  type: 'doc';
  version: 1;
  content: AdfNode[];
}

const START_MARKER = 'ContextFlow — Engineering Analysis';
const END_MARKER = 'ContextFlow — End of Analysis';

function textNode(
  text: string,
  marks: AdfMark[] = [],
): AdfNode {
  return {
    type: 'text',
    text,
    ...(marks.length ? { marks } : {}),
  };
}

export function paragraph(text: string): AdfNode {
  return {
    type: 'paragraph',
    content: text ? [textNode(text)] : [],
  };
}

export function heading(
  text: string,
  level = 2,
): AdfNode {
  return {
    type: 'heading',
    attrs: { level },
    content: [textNode(text)],
  };
}

export function document(
  content: AdfNode[],
): AdfDocument {
  return {
    type: 'doc',
    version: 1,
    content,
  };
}

function resolveLink(
  value: string,
  siteUrl?: string,
): string | null {
  try {
    let href = value.trim();

    // Confluence search can return relative URLs.
    if (href.startsWith('/spaces/')) {
      href = `/wiki${href}`;
    }

    const url = href.startsWith('/')
      ? siteUrl && !href.startsWith('//')
        ? new URL(href, siteUrl)
        : null
      : new URL(href);

    if (!url) return null;

    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      return null;
    }

    return url.href;
  } catch {
    return null;
  }
}

function parseInline(
  text: string,
  siteUrl?: string,
): AdfNode[] {
  const nodes: AdfNode[] = [];

  const pattern =
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\s]+\)|\*[^*\n]+\*)/g;

  let cursor = 0;

  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    const token = match[0];

    if (index > cursor) {
      nodes.push(
        textNode(text.slice(cursor, index)),
      );
    }

    if (token.startsWith('`')) {
      nodes.push(
        textNode(token.slice(1, -1), [
          { type: 'code' },
        ]),
      );
    } else if (token.startsWith('**')) {
      nodes.push(
        textNode(token.slice(2, -2), [
          { type: 'strong' },
        ]),
      );
    } else if (token.startsWith('[')) {
      const link = token.match(
        /^\[([^\]]+)\]\(([^)]+)\)$/,
      );

      const href = link
        ? resolveLink(link[2], siteUrl)
        : null;

      if (link && href) {
        nodes.push(
          textNode(link[1], [
            {
              type: 'link',
              attrs: { href },
            },
          ]),
        );
      } else {
        nodes.push(textNode(token));
      }
    } else {
      nodes.push(
        textNode(token.slice(1, -1), [
          { type: 'em' },
        ]),
      );
    }

    cursor = index + token.length;
  }

  if (cursor < text.length) {
    nodes.push(
      textNode(text.slice(cursor)),
    );
  }

  return nodes;
}

function richParagraph(
  text: string,
  siteUrl?: string,
): AdfNode {
  return {
    type: 'paragraph',
    content: parseInline(text, siteUrl),
  };
}

export function analysisToNodes(
  analysis: string,
  siteUrl?: string,
): AdfNode[] {
  const nodes: AdfNode[] = [];
  const lines = analysis.split(/\r\n|\n|\r/);

  let activeList: AdfNode | null = null;

  function flushList() {
    if (activeList) {
      nodes.push(activeList);
      activeList = null;
    }
  }

  for (const line of lines) {
    const text = line.trim();

    if (!text) {
      flushList();
      continue;
    }

    const headingMatch = text.match(
      /^(#{1,6})\s+(.+)$/,
    );

    if (headingMatch) {
      flushList();

      nodes.push({
        type: 'heading',
        attrs: {
          level: Math.min(
            headingMatch[1].length + 2,
            6,
          ),
        },
        content: parseInline(
          headingMatch[2],
          siteUrl,
        ),
      });

      continue;
    }

    const bulletMatch = text.match(
      /^[-*+]\s+(.+)$/,
    );

    const orderedMatch = text.match(
      /^(\d+)[.)]\s+(.+)$/,
    );

    if (bulletMatch || orderedMatch) {
      const type = bulletMatch
        ? 'bulletList'
        : 'orderedList';

      if (!activeList || activeList.type !== type) {
        flushList();

        activeList = {
          type,
          ...(orderedMatch
            ? {
                attrs: {
                  order: Math.max(
                    1,
                    Math.min(
                      Number(orderedMatch[1]),
                      999999,
                    ),
                  ),
                },
              }
            : {}),
          content: [],
        };
      }

      const itemText = bulletMatch
        ? bulletMatch[1]
        : orderedMatch![2];

      activeList.content!.push({
        type: 'listItem',
        content: [
          richParagraph(itemText, siteUrl),
        ],
      });

      continue;
    }

    flushList();

    nodes.push(
      richParagraph(text, siteUrl),
    );
  }

  flushList();

  return nodes;
}

function isMarker(
  node: AdfNode,
  marker: string,
): boolean {
  if (node.type !== 'heading') {
    return false;
  }

  const text = (node.content ?? [])
    .map(child => child.text ?? '')
    .join('');

  return text === marker;
}

export function findAnalysisBoundaries(
  original: AdfNode[],
): { start: number; end: number } | null {
  const starts = original
    .map((node, index) =>
      isMarker(node, START_MARKER) ? index : -1,
    )
    .filter(index => index >= 0);

  const ends = original
    .map((node, index) =>
      isMarker(node, END_MARKER) ? index : -1,
    )
    .filter(index => index >= 0);

  if (
    starts.length !== ends.length ||
    starts.length > 1 ||
    (
      starts.length === 1 &&
      ends[0] <= starts[0]
    )
  ) {
    throw new Error(
      'Invalid ContextFlow block boundaries. ' +
      'Manual review required.',
    );
  }

  return starts.length === 1
    ? { start: starts[0], end: ends[0] }
    : null;
}

export function upsertAnalysis(
  existing: AdfNode | null | undefined,
  analysis: string,
  siteUrl?: string,
) {
  if (
    existing &&
    (
      existing.type !== 'doc' ||
      !Array.isArray(existing.content)
    )
  ) {
    throw new Error(
      'Unsupported existing description format.',
    );
  }

  if (!analysis.trim()) {
    throw new Error('Analysis must not be empty.');
  }

  if (
    analysis.includes(START_MARKER) ||
    analysis.includes(END_MARKER)
  ) {
    throw new Error(
      'Analysis contains reserved markers.',
    );
  }

  const original = existing?.content ?? [];

  const boundaries = findAnalysisBoundaries(original);

  const block = [
    heading(START_MARKER),
    ...analysisToNodes(analysis, siteUrl),
    heading(END_MARKER, 6),
  ];

  const replaced = boundaries !== null;

  const content = boundaries
    ? [
        ...original.slice(0, boundaries.start),
        ...block,
        ...original.slice(boundaries.end + 1),
      ]
    : [
        ...original,
        ...block,
      ];

  return {
    description: document(content),
    replaced,
    changed: !isDeepStrictEqual(
      original,
      content,
    ),
  };
}
