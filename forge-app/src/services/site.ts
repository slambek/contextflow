import api, { route } from '@forge/api';

import { normalizeSiteUrl } from '../utils/urls';

export async function getSiteUrl(): Promise<string> {
  const response = await api.asUser().requestJira(
    route`/rest/api/3/serverInfo`,
    {
      headers: {
        Accept: 'application/json',
      },
    },
  );

  if (!response.ok) {
    throw new Error(
      `Jira server info lookup failed: HTTP ${response.status}`,
    );
  }

  const data = await response.json() as {
    baseUrl?: string;
  };

  if (
    typeof data.baseUrl !== 'string' ||
    !data.baseUrl.trim()
  ) {
    throw new Error(
      'Atlassian site URL unavailable.',
    );
  }

  return normalizeSiteUrl(data.baseUrl);
}
