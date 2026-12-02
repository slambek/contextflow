export interface RelevanceScore {
  score: number;
  matchedKeywords: string[];
  titleMatches: string[];
  contentMatches: string[];
}

function tokenize(value: string): Set<string> {
  const words = value
    .replace(/@@@(?:hl|endhl)@@@/g, '')
    .replace(/<[^>]*>/g, ' ')
    .toLowerCase()
    .match(/[\p{L}\p{N}_]+/gu) ?? [];

  return new Set(words);
}

function matchesKeyword(
  words: Set<string>,
  keyword: string,
): boolean {
  if (words.has(keyword)) {
    return true;
  }

  if (
    words.has(`${keyword}s`) ||
    words.has(`${keyword}es`)
  ) {
    return true;
  }

  if (
    keyword.length > 4 &&
    keyword.endsWith('s') &&
    words.has(keyword.slice(0, -1))
  ) {
    return true;
  }

  if (
    keyword.length > 5 &&
    keyword.endsWith('es') &&
    words.has(keyword.slice(0, -2))
  ) {
    return true;
  }

  return false;
}

export function scoreRelevance(
  title: string,
  content: string,
  keywords: string[],
): RelevanceScore {
  const safeKeywords = [
    ...new Set(
      keywords
        .map(word => word.trim().toLowerCase())
        .filter(word =>
          /^[\p{L}\p{N}_]{3,60}$/u.test(word),
        ),
    ),
  ].slice(0, 6);

  const titleWords = tokenize(title);
  const contentWords = tokenize(content);

  const titleMatches = safeKeywords.filter(
    keyword => matchesKeyword(titleWords, keyword),
  );

  const contentMatches = safeKeywords.filter(
    keyword => matchesKeyword(contentWords, keyword),
  );

  const matchedKeywords = [
    ...new Set([
      ...titleMatches,
      ...contentMatches,
    ]),
  ];

  const score =
    titleMatches.length * 5 +
    contentMatches.length * 2 +
    (matchedKeywords.length >= 2 ? 3 : 0);

  return {
    score,
    matchedKeywords,
    titleMatches,
    contentMatches,
  };
}

export function isRelevant(
  result: RelevanceScore,
): boolean {
  if (result.score < 5) {
    return false;
  }

  return (
    result.matchedKeywords.length >= 2 ||
    (
      result.titleMatches.length >= 1 &&
      result.contentMatches.length >= 1
    )
  );
}
