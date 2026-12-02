import type { AdfNode } from '../types';

export function adfToText(node?: AdfNode | null): string {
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

export function validateIssueKey(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('Issue key is required.');
  }

  const key = value.trim().toUpperCase();

  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) {
    throw new Error('Invalid Jira issue key.');
  }

  return key;
}

export function normalizeKeywords(value: unknown): string[] {
  if (typeof value !== 'string' || value.length > 300) {
    throw new Error('Invalid keywords.');
  }

  const words = value
    .toLowerCase()
    .match(/[\p{L}\p{N}_]+/gu) ?? [];

  const keywords = [...new Set(words)]
    .filter(word => word.length >= 3 && word.length <= 60)
    .slice(0, 6);

  if (!keywords.length) {
    throw new Error('Provide meaningful technical keywords.');
  }

  return keywords;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Unexpected error.';
}
