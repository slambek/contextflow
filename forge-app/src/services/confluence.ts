import api, { route } from '@forge/api';

import type {
  ConfluencePage,
  ConfluenceSearchResult,
} from '../types';

import {
  adfToText,
  truncate,
  errorMessage,
} from '../utils/text';

const TITLE_LIMIT = 15;
const CONTENT_LIMIT = 20;
const FINAL_LIMIT = 3;
const MIN_SCORE = 5;

interface RankedPage {
  id: string;
  title: string;
  url: string | null;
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

function rankPage(
  result: ConfluenceSearchResult,
  keywords: string[],
): RankedPage | null {
  const id = result.content?.id;

  if (!id) return null;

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
    url: result.url ?? null,
    excerpt: truncate(excerpt, 1000),
    score,
    matchedKeywords: [...matchedKeywords],
  };
}

async function executeSearch(
  cql: string,
  limit: number,
): Promise<ConfluenceSearchResult[]> {
  const response = await api.asUser()
    .requestConfluence(
      route`/wiki/rest/api/search?cql=${cql}&limit=${limit}`,
      {
        headers: {
          Accept: 'application/json',
        },
      },
    );

  if (!response.ok) {
    throw new Error(
      `CQL search failed: HTTP ${response.status}`,
    );
  }

  const data = await response.json() as {
    results: ConfluenceSearchResult[];
  };

  return data.results ?? [];
}

async function getPage(
  pageId: string,
): Promise<ConfluencePage> {
  const response = await api.asUser()
    .requestConfluence(
      route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`,
      {
        headers: {
          Accept: 'application/json',
        },
      },
    );

  if (!response.ok) {
    throw new Error(
      `Confluence page lookup failed: HTTP ${response.status}`,
    );
  }

  return await response.json() as ConfluencePage;
}

export async function searchConfluence(
  keywords: string[],
) {
  // Only normalized words are allowed in CQL expressions.
  const safeKeywords = [...new Set(keywords)]
    .filter(word =>
      /^[\p{L}\p{N}_]{3,60}$/u.test(word),
    )
    .slice(0, 6);

  if (!safeKeywords.length) {
    throw new Error(
      'No valid Confluence search keywords.',
    );
  }

  const titleTerms = safeKeywords.map(
    word => `title ~ "${word}"`,
  );

  const contentTerms = safeKeywords.map(
    word => `text ~ "${word}"`,
  );

  const titleCql =
    `type = page AND (${titleTerms.join(' OR ')})`;

  const contentCql =
    `type = page AND (${contentTerms.join(' OR ')})`;

  // Retrieve title and content candidates in parallel.
  const [titleSearch, contentSearch] =
    await Promise.allSettled([
      executeSearch(titleCql, TITLE_LIMIT),
      executeSearch(contentCql, CONTENT_LIMIT),
    ]);

  if (
    titleSearch.status === 'rejected' &&
    contentSearch.status === 'rejected'
  ) {
    throw new Error(
      `Confluence search failed: ${
        errorMessage(titleSearch.reason)
      }; ${
        errorMessage(contentSearch.reason)
      }`,
    );
  }

  const warnings: string[] = [];

  if (titleSearch.status === 'rejected') {
    warnings.push(errorMessage(titleSearch.reason));
  }

  if (contentSearch.status === 'rejected') {
    warnings.push(errorMessage(contentSearch.reason));
  }

  const titleResults =
    titleSearch.status === 'fulfilled'
      ? titleSearch.value
      : [];

  const contentResults =
    contentSearch.status === 'fulfilled'
      ? contentSearch.value
      : [];

  const candidates = [
    ...titleResults,
    ...contentResults,
  ];

  // Deduplicate candidates by Confluence page ID.
  // Keep the representation with the higher score.
  const unique = new Map<string, RankedPage>();

  for (const candidate of candidates) {
    const ranked = rankPage(
      candidate,
      safeKeywords,
    );

    if (!ranked) continue;

    const existing = unique.get(ranked.id);

    if (!existing || ranked.score > existing.score) {
      unique.set(ranked.id, ranked);
    }
  }

  const rankedPages = [...unique.values()]
    .filter(page => page.score >= MIN_SCORE)
    .sort((a, b) =>
      b.score - a.score ||
      b.matchedKeywords.length -
        a.matchedKeywords.length ||
      a.id.localeCompare(b.id),
    )
    .slice(0, FINAL_LIMIT);

  // Read only the selected pages to limit API calls.
  const pages = await Promise.all(
    rankedPages.map(async reference => {
      try {
        const page = await getPage(reference.id);

        const raw =
          page.body?.atlas_doc_format?.value;

        const content = raw
          ? truncate(
              adfToText(JSON.parse(raw)).trim(),
            )
          : '';

        if (!content) {
          warnings.push(
            `No readable content for page ${reference.id}`,
          );
        }

        return {
          ...reference,
          title: page.title,
          spaceId: page.spaceId,
          content,
          contentAvailable: Boolean(content),
        };
      } catch (error) {
        const warning = errorMessage(error);

        warnings.push(
          `Page ${reference.id}: ${warning}`,
        );

        return {
          ...reference,
          contentAvailable: false,
          warning,
        };
      }
    }),
  );

  // Log operational metadata, not document contents.
  console.log(JSON.stringify({
    action: 'confluence-ranking',
    titleCandidates: titleResults.length,
    contentCandidates: contentResults.length,
    uniqueCandidates: unique.size,
    selectedPages: rankedPages.map(page => ({
      id: page.id,
      score: page.score,
    })),
    warnings: warnings.length,
  }));

  return {
    cql: {
      title: titleCql,
      content: contentCql,
    },
    pages,
    warnings,
  };
}
