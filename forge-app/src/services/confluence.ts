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

async function getPage(pageId: string) {
  const response = await api.asUser().requestConfluence(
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
  const terms = keywords.map(
    word => `text ~ "${word}"`,
  );

  const cql = `type = page AND (${terms.join(' OR ')})`;

  const response = await api.asUser().requestConfluence(
    route`/wiki/rest/api/search?cql=${cql}&limit=3`,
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

  const pages = await Promise.all(
    data.results.map(async result => {
      const id = result.content?.id;

      const reference = {
        id: id ?? null,
        title: result.content?.title
          ?? result.title
          ?? 'Untitled',
        url: result.url ?? null,
        excerpt: truncate(result.excerpt ?? '', 1000),
      };

      if (!id) {
        return {
          ...reference,
          contentAvailable: false,
        };
      }

      try {
        const page = await getPage(id);

        const raw = page.body?.atlas_doc_format?.value;

        const content = raw
          ? truncate(adfToText(JSON.parse(raw)).trim())
          : '';

        return {
          ...reference,
          title: page.title,
          spaceId: page.spaceId,
          content,
          contentAvailable: Boolean(content),
        };
      } catch (error) {
        return {
          ...reference,
          contentAvailable: false,
          warning: errorMessage(error),
        };
      }
    }),
  );

  return { cql, pages };
}
