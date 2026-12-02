import type {
  ConfluenceSearchResult,
} from '../types';

import {
  buildConfluencePageUrl,
} from './urls';

import { truncate } from './text';

export interface RankedPage {
  id: string;
  title: string;
  url: string;
  excerpt: string;
  score: number;
  matchedKeywords: string[];
}

// Normalize search excerpts and remove highlighting markup.
function cleanText(value: string): string {
  return value
    .replace(/@@@(?:hl|endhl)@@@/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Match complete words and common plural forms.
function containsKeyword(
  text: string,
  keyword: string,
): boolean {
  const words = cleanText(text)
    .match(/[\p{L}\p{N}_]+/gu) ?? [];

  return words.some(word =>
    word === keyword ||
    word === `${keyword}s` ||
    word === `${keyword}es` ||
    keyword === `${word}s` ||
    keyword === `${word}es`,
  );
}

export function rankPage(
  result: ConfluenceSearchResult,
  keywords: string[],
  siteUrl: string,
): RankedPage | null {
  const id = result.content?.id;

  if (!id || !/^\d+$/.test(id)) return null;

  const title =
    result.content?.title ??
    result.title ??
    'Untitled';

  const excerpt = result.excerpt ?? '';

  let score = 0;
  const matchedKeywords = new Set<string>();

  for (const keyword of keywords) {
    if (containsKeyword(title, keyword)) {
      score += 5;
      matchedKeywords.add(keyword);
    }

    if (containsKeyword(excerpt, keyword)) {
      score += 2;
      matchedKeywords.add(keyword);
    }
  }

  if (matchedKeywords.size >= 2) {
    score += 3;
  }

  return {
    id,
    title,
    url: buildConfluencePageUrl(siteUrl, id),
    excerpt: truncate(excerpt, 1000),
    score,
    matchedKeywords: [...matchedKeywords],
  };
}
