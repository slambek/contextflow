/**
 * Build canonical source URLs without relying on
 * agent-generated links or search-result paths.
 */

export function normalizeSiteUrl(value: string): string {
  const url = new URL(value);

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !/^[a-z0-9-]+\.atlassian\.net$/i.test(url.hostname)
  ) {
    throw new Error('Invalid Atlassian Cloud site URL.');
  }

  return url.origin;
}

export function buildJiraIssueUrl(
  siteUrl: string,
  issueKey: string,
): string {
  const origin = normalizeSiteUrl(siteUrl);

  const key = issueKey.trim().toUpperCase();

  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) {
    throw new Error('Invalid Jira issue key.');
  }

  return `${origin}/browse/${key}`;
}

export function buildConfluencePageUrl(
  siteUrl: string,
  pageId: string,
): string {
  const origin = normalizeSiteUrl(siteUrl);

  if (!/^\d+$/.test(pageId)) {
    throw new Error('Invalid Confluence page ID.');
  }

  return `${origin}/wiki/pages/viewpage.action?pageId=${pageId}`;
}
