export interface AdfMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface AdfNode {
  type?: string;
  text?: string;
  content?: AdfNode[];
  attrs?: Record<string, unknown>;
  marks?: AdfMark[];
}

export interface JiraIssue {
  id: string;
  key: string;
  fields: {
    summary: string;
    description?: AdfNode | null;
    project?: {
      id: string;
      key: string;
      name: string;
    };
    status?: {
      name: string;
      statusCategory?: {
        id: number;
        key: string;
        name: string;
      };
    };
    priority?: {
      id: string;
      name: string;
    };
    resolution?: {
      name: string;
    } | null;
    components?: Array<{
      id: string;
      name: string;
    }>;
  };
}

export interface SearchContextInput {
  issueKey: string;
  keywords: string;
}

export interface ConfluenceSearchResult {
  content?: {
    id: string;
    title?: string;
  };
  title?: string;
  excerpt?: string;
  url?: string;
}

export interface ConfluencePage {
  id: string;
  title: string;
  spaceId: string;
  body?: {
    atlas_doc_format?: {
      value: string;
    };
  };
}
