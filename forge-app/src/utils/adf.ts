import type { AdfNode } from '../types';

export interface AdfDocument {
  type: 'doc';
  version: 1;
  content: AdfNode[];
}

const START_MARKER = 'ContextFlow — Engineering Analysis';
const END_MARKER = 'ContextFlow — End of Analysis';

export function paragraph(text: string): AdfNode {
  return {
    type: 'paragraph',
    content: text
      ? [{ type: 'text', text }]
      : [],
  };
}

export function heading(
  text: string,
  level = 2,
): AdfNode {
  return {
    type: 'heading',
    attrs: { level },
    content: [
      { type: 'text', text },
    ],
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

function analysisToNodes(
  analysis: string,
): AdfNode[] {
  return analysis
    .split(/\r?\n/)
    .map(line => {
      const text = line.trim();

      const match = text.match(
        /^(#{1,6})\s+(.+)$/,
      );

      if (match) {
        return heading(
          match[2],
          Math.min(match[1].length + 2, 6),
        );
      }

      return paragraph(text);
    });
}

export function upsertAnalysis(
  existing: AdfNode | null | undefined,
  analysis: string,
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

  if (
    analysis.includes(START_MARKER) ||
    analysis.includes(END_MARKER)
  ) {
    throw new Error(
      'Analysis contains reserved markers.',
    );
  }

  const original = existing?.content ?? [];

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

  const block = [
    heading(START_MARKER),
    ...analysisToNodes(analysis),
    heading(END_MARKER, 6),
  ];

  const replaced = starts.length === 1;

  const content = replaced
    ? [
        ...original.slice(0, starts[0]),
        ...block,
        ...original.slice(ends[0] + 1),
      ]
    : [
        ...original,
        ...block,
      ];

  return {
    description: document(content),
    replaced,
    changed:
      JSON.stringify(original) !==
      JSON.stringify(content),
  };
}
