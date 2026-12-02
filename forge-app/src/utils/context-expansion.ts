import { normalizeKeywords } from './text';

// Generic incident vocabulary is not useful for identifying
// the technical domain of a project's historical issues.
const GENERIC_TERMS = new Set([
  'application',
  'service',
  'system',
  'randomly',
  'repeatedly',
  'intermittent',
  'unexpected',
  'failure',
  'failures',
  'failed',
  'error',
  'errors',
  'during',
  'after',
  'before',
  'stops',
  'responding',
  'resolution',
  'resolved',
  'using',
]);

export function expandProjectKeywords(
  historicalTitles: string[],
): string[] {
  const groups = historicalTitles
    .slice(0, 10)
    .map(title =>
      normalizeKeywords(title).filter(
        word => !GENERIC_TERMS.has(word),
      ),
    );

  const frequencies = new Map<string, number>();

  for (const group of groups) {
    for (const word of group) {
      frequencies.set(
        word,
        (frequencies.get(word) ?? 0) + 1,
      );
    }
  }

  // Repeated technical terms may indicate the project's domain.
  const shared = [...frequencies.entries()]
    .filter(([, count]) => count > 1)
    .sort((a, b) =>
      b[1] - a[1] || a[0].localeCompare(b[0]),
    )
    .map(([word]) => word);

  const result = new Set<string>(shared.slice(0, 3));

  // Round-robin selection preserves diversity across incidents
  // instead of using all keywords from the first title.
  for (let position = 0; position < 6; position += 1) {
    for (const group of groups) {
      const word = group[position];

      if (word) result.add(word);

      if (result.size >= 6) {
        return [...result].slice(0, 6);
      }
    }
  }

  return [...result].slice(0, 6);
}

export function shouldExpandContext(
  jiraSearchSucceeded: boolean,
  jiraMatchCount: number,
): boolean {
  // Empty results and failed API calls are different states.
  // Do not interpret a permission or API failure as empty history.
  return jiraSearchSucceeded && jiraMatchCount === 0;
}
