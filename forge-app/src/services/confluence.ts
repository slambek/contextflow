import {
  rankPage,
  type RankedPage,
} from '../utils/confluence-ranking';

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

import {
  classifyDocument,
} from '../utils/provenance';

import {
  scoreRelevance,
  isRelevant,
} from '../utils/relevance';

const TITLE_LIMIT = 15;
const CONTENT_LIMIT = 20;
const FINAL_LIMIT = 3;
const CANDIDATE_LIMIT = 6;
const DOCUMENT_CONTENT_LIMIT = 3000;
const MIN_SCORE = 5;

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
  siteUrl: string,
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
      siteUrl,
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
    .slice(0, CANDIDATE_LIMIT);

  let generatedExcluded = 0;
  let unavailableExcluded = 0;
  let irrelevantExcluded = 0;

  const candidatesWithContent = await Promise.all(
    rankedPages.map(async reference => {
      try {
        const page = await getPage(reference.id);

        const raw =
          page.body?.atlas_doc_format?.value;

        if (!raw) {
          unavailableExcluded += 1;
          warnings.push(
            `No readable content for page ${reference.id}`,
          );
          return null;
        }

        const parsed = JSON.parse(raw);

        if (
          parsed?.type !== 'doc' ||
          !Array.isArray(parsed.content)
        ) {
          throw new Error(
            'Unsupported Confluence document format.',
          );
        }

        // Classify the complete document before truncation.
        const fullContent =
          adfToText(parsed).trim();

        const evidence = classifyDocument(
          page.title,
          fullContent,
        );

        if (!evidence.eligibleAsEvidence) {
          if (
            evidence.provenance ===
            'contextflow-generated'
          ) {
            generatedExcluded += 1;
          } else {
            unavailableExcluded += 1;
            warnings.push(
              `No readable evidence for page ${reference.id}`,
            );
          }

          return null;
        }

        const relevance = scoreRelevance(
          page.title,
          fullContent,
          safeKeywords,
        );

        if (!isRelevant(relevance)) {
          irrelevantExcluded += 1;
          return null;
        }

        return {
          ...reference,
          score: relevance.score,
          matchedKeywords: relevance.matchedKeywords,
          relevance,
          title: page.title,
          spaceId: page.spaceId,
          excerpt: truncate(fullContent, 1000),
          content: truncate(
            fullContent,
            DOCUMENT_CONTENT_LIMIT,
          ),
          contentAvailable: true,
          contentTruncated:
            fullContent.length > DOCUMENT_CONTENT_LIMIT,
          contentOriginalLength: fullContent.length,
          sourceType: 'confluence-page' as const,
          ...evidence,
        };
      } catch (error) {
        unavailableExcluded += 1;

        warnings.push(
          `Page ${reference.id}: ${errorMessage(error)}`,
        );

        return null;
      }
    }),
  );

  const pages = candidatesWithContent
    .filter(
      (page): page is NonNullable<typeof page> =>
        page !== null,
    )
    .sort((a, b) =>
      b.score - a.score ||
      b.matchedKeywords.length -
        a.matchedKeywords.length ||
      a.id.localeCompare(b.id),
    )
    .slice(0, FINAL_LIMIT);

  const evidenceFiltering = {
    inspectedCandidates: rankedPages.length,
    generatedExcluded,
    unavailableExcluded,
    irrelevantExcluded,
    returnedDocuments: pages.length,
  };

  // Log operational metadata, not document contents.
  console.log(JSON.stringify({
    action: 'confluence-ranking',
    titleCandidates: titleResults.length,
    contentCandidates: contentResults.length,
    uniqueCandidates: unique.size,
    selectedPages: pages.map(page => ({
      id: page.id,
      score: page.score,
    })),
    evidenceFiltering,
    warnings: warnings.length,
  }));

  return {
    cql: {
      title: titleCql,
      content: contentCql,
    },
    pages,
    evidenceFiltering,
    warnings,
  };
}
