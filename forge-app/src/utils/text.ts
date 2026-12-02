import type { AdfNode } from '../types';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'this',
  'that', 'from', 'into', 'have', 'has',
  'are', 'was', 'were', 'been', 'being',
  'does', 'don', 'not', 'can', 'could',
  'would', 'should', 'will', 'please',
  'fix', 'asap', 'issue', 'bug', 'problem',
  'customers', 'customer', 'users', 'user',
  'complaining', 'sometimes', 'then',
  'shows', 'show', 'keeps', 'work',
  'working', 'broken', 'about', 'when',
  'what', 'which', 'there', 'their',
  'что', 'это', 'как', 'для', 'при',
  'или', 'надо', 'нужно', 'проблема',
  'ошибка', 'пожалуйста', 'иногда',
]);

export function adfToText(
  node?: AdfNode | null,
): string {
  if (!node) return '';

  if (node.type === 'text') {
    return node.text ?? '';
  }

  if (node.type === 'hardBreak') {
    return '\n';
  }

  const content = (node.content ?? [])
    .map(adfToText)
    .join('');

  const blocks = [
    'paragraph',
    'heading',
    'listItem',
    'codeBlock',
    'blockquote',
    'tableRow',
  ];

  return blocks.includes(node.type ?? '')
    ? content + '\n'
    : content;
}

export function truncate(
  value: string,
  limit = 3000,
): string {
  return value.length > limit
    ? value.slice(0, limit) + '...'
    : value;
}

export function validateIssueKey(
  value: unknown,
): string {
  if (typeof value !== 'string') {
    throw new Error('Issue key is required.');
  }

  const key = value.trim().toUpperCase();

  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) {
    throw new Error('Invalid Jira issue key.');
  }

  return key;
}

export function normalizeKeywords(
  value: unknown,
): string[] {
  let input = '';

  if (typeof value === 'string') {
    input = value.slice(0, 4000);
  } else if (Array.isArray(value)) {
    input = value
      .slice(0, 30)
      .filter(
        (item): item is string =>
          typeof item === 'string',
      )
      .map(item => item.slice(0, 200))
      .join(' ')
      .slice(0, 4000);
  }

  const words = input
    .toLowerCase()
    .match(/[\p{L}\p{N}_]+/gu) ?? [];

  return [...new Set(words)]
    .filter(word =>
      word.length >= 3 &&
      word.length <= 60 &&
      !STOP_WORDS.has(word),
    )
    .slice(0, 6);
}

export function extractIssueKeywords(
  summary: string,
  description: string,
): string[] {
  // Summary is prioritized over the description.
  // This is a deterministic lexical fallback,
  // not an AI or semantic extraction algorithm.
  return normalizeKeywords(
    `${summary}\n${description}`,
  );
}

export function errorMessage(
  error: unknown,
): string {
  return error instanceof Error
    ? error.message
    : 'Unexpected error.';
}
