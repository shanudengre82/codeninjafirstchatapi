import type {
  DirectToolResult,
  ToolMetadata,
  ToolName,
  ToolResultItem,
} from '../shared/types.ts';

export const TOOL_CATALOG: ToolMetadata[] = [
  {
    name: 'duckduckgo_search',
    langchain_class: 'DuckDuckGoSearchRun',
    label: 'DuckDuckGo Search',
    description:
      'Searches the live web via DuckDuckGo for current events, general knowledge, documentation, and URLs.',
    source_api: 'DuckDuckGo Search & Instant Answer API',
    default_max_results: 5,
    sample_query: 'LangChain RunnableLambda tool calling loop',
  },
  {
    name: 'wikipedia_query',
    langchain_class: 'WikipediaQueryRun(WikipediaAPIWrapper)',
    label: 'Wikipedia',
    description:
      'Retrieves structured encyclopedia summaries and canonical page extracts from English Wikipedia.',
    source_api: 'MediaWiki REST / Action API',
    default_max_results: 3,
    sample_query: 'Retrieval-augmented generation',
  },
  {
    name: 'arxiv_query',
    langchain_class: 'ArxivQueryRun',
    label: 'ArXiv',
    description:
      'Queries scientific preprints on ArXiv covering CS, AI, physics, mathematics, and quantitative biology.',
    source_api: 'ArXiv Export Atom API',
    default_max_results: 4,
    sample_query: 'speculative decoding large language models',
  },
  {
    name: 'pubmed_query',
    langchain_class: 'PubmedQueryRun',
    label: 'PubMed',
    description:
      'Searches peer-reviewed biomedical and life sciences literature indexed in NCBI PubMed.',
    source_api: 'NCBI Entrez E-Utilities',
    default_max_results: 4,
    sample_query: 'CRISPR base editing clinical trial',
  },
];

export const VALID_TOOL_NAMES: readonly ToolName[] = [
  'duckduckgo_search',
  'wikipedia_query',
  'arxiv_query',
  'pubmed_query',
];

const FETCH_TIMEOUT_MS = 10_000;
const USER_AGENT = 'QueryLoopResearchAPI/1.0 (+https://ai.studio)';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#x2F;/g, '/')
    .replace(/&nbsp;/g, ' ');
}

function stripTags(input: string): string {
  return decodeHtmlEntities(input.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeHttpUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  let candidate = rawUrl.trim();
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function unwrapDuckDuckGoRedirect(rawHref: string): string | undefined {
  const cleaned = decodeHtmlEntities(rawHref);
  try {
    const full = cleaned.startsWith('//')
      ? `https:${cleaned}`
      : cleaned.startsWith('/')
        ? `https://duckduckgo.com${cleaned}`
        : cleaned;
    const parsed = new URL(full);
    const uddg = parsed.searchParams.get('uddg');
    if (uddg) {
      return sanitizeHttpUrl(uddg);
    }
    return sanitizeHttpUrl(parsed.toString());
  } catch {
    return undefined;
  }
}

async function fetchWithTimeout(
  url: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': USER_AGENT,
      ...headers,
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
}

async function runDuckDuckGoSearch(
  query: string,
  maxResults: number,
): Promise<{ output: string; items: ToolResultItem[] }> {
  const items: ToolResultItem[] = [];

  // 1. Try DuckDuckGo HTML search endpoint for live organic web results
  try {
    const htmlUrl = `https://html.duckduckgo.com/html/?${new URLSearchParams({
      q: query,
    }).toString()}`;
    const htmlRes = await fetchWithTimeout(htmlUrl, {
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
    });

    if (htmlRes.ok) {
      const html = await htmlRes.text();
      const blocks = html.split(/class="result\s+results_links/g).slice(1);
      for (const block of blocks) {
        if (items.length >= maxResults) break;
        const titleMatch = block.match(
          /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i,
        );
        const snippetMatch = block.match(
          /class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i,
        );
        if (titleMatch) {
          const url = unwrapDuckDuckGoRedirect(titleMatch[1]);
          const title = stripTags(titleMatch[2]);
          const snippet = snippetMatch ? stripTags(snippetMatch[1]) : '';
          if (title) {
            items.push({
              title,
              snippet: snippet || 'Web search result from DuckDuckGo.',
              url,
              source: 'duckduckgo_search',
            });
          }
        }
      }
    }
  } catch {
    // Fall through to DuckDuckGo Instant Answer API
  }

  // 2. Supplement or fallback with DuckDuckGo Instant Answer JSON API
  if (items.length < Math.min(2, maxResults)) {
    const apiUrl = `https://api.duckduckgo.com/?${new URLSearchParams({
      q: query,
      format: 'json',
      no_html: '1',
      skip_disambig: '1',
    }).toString()}`;
    const apiRes = await fetchWithTimeout(apiUrl, {
      Accept: 'application/json',
    });
    if (apiRes.ok) {
      const data = (await apiRes.json()) as {
        Heading?: string;
        AbstractText?: string;
        AbstractURL?: string;
        Answer?: string;
        RelatedTopics?: Array<{
          Text?: string;
          FirstURL?: string;
          Topics?: Array<{ Text?: string; FirstURL?: string }>;
        }>;
      };

      if (data.AbstractText) {
        items.push({
          title: data.Heading || query,
          snippet: data.AbstractText,
          url: sanitizeHttpUrl(data.AbstractURL),
          source: 'duckduckgo_search',
          meta: 'Instant Answer',
        });
      }

      if (data.Answer && items.length < maxResults) {
        items.push({
          title: `Direct Answer: ${query}`,
          snippet: data.Answer,
          source: 'duckduckgo_search',
          meta: 'Instant Answer',
        });
      }

      const related = data.RelatedTopics ?? [];
      for (const topic of related) {
        if (items.length >= maxResults) break;
        if (topic.Text) {
          const [head, ...rest] = topic.Text.split(' - ');
          items.push({
            title: rest.length > 0 ? head.trim() : topic.Text.slice(0, 72),
            snippet: rest.length > 0 ? rest.join(' - ').trim() : topic.Text,
            url: sanitizeHttpUrl(topic.FirstURL),
            source: 'duckduckgo_search',
          });
        } else if (Array.isArray(topic.Topics)) {
          for (const sub of topic.Topics) {
            if (items.length >= maxResults) break;
            if (sub.Text) {
              items.push({
                title: sub.Text.split(' - ')[0]?.trim() || query,
                snippet: sub.Text,
                url: sanitizeHttpUrl(sub.FirstURL),
                source: 'duckduckgo_search',
              });
            }
          }
        }
      }
    }
  }

  if (items.length === 0) {
    return {
      output: `No DuckDuckGo web results found for query: "${query}". Try broader terms or query Wikipedia, ArXiv, or PubMed.`,
      items: [],
    };
  }

  const output = items
    .map(
      (item, idx) =>
        `[${idx + 1}] ${item.title}\n${item.snippet}${item.url ? `\nURL: ${item.url}` : ''}`,
    )
    .join('\n\n');

  return { output, items };
}

async function runWikipediaQuery(
  query: string,
  maxResults: number,
): Promise<{ output: string; items: ToolResultItem[] }> {
  const searchUrl = `https://en.wikipedia.org/w/api.php?${new URLSearchParams({
    action: 'query',
    list: 'search',
    srsearch: query,
    srlimit: String(maxResults),
    utf8: '1',
    format: 'json',
  }).toString()}`;

  const searchRes = await fetchWithTimeout(searchUrl, {
    Accept: 'application/json',
  });
  if (!searchRes.ok) {
    throw new Error(`Wikipedia search returned HTTP ${searchRes.status}`);
  }

  const searchJson = (await searchRes.json()) as {
    query?: {
      search?: Array<{ pageid: number; title: string; snippet: string }>;
    };
  };

  const hits = searchJson.query?.search ?? [];
  if (hits.length === 0) {
    return {
      output: `No Wikipedia articles found for "${query}".`,
      items: [],
    };
  }

  const pageIds = hits.map((h) => String(h.pageid)).join('|');
  const extractUrl = `https://en.wikipedia.org/w/api.php?${new URLSearchParams({
    action: 'query',
    prop: 'extracts|info',
    inprop: 'url',
    exintro: '1',
    explaintext: '1',
    exchars: '1200',
    pageids: pageIds,
    format: 'json',
  }).toString()}`;

  const extractRes = await fetchWithTimeout(extractUrl, {
    Accept: 'application/json',
  });
  const extractJson = extractRes.ok
    ? ((await extractRes.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              pageid: number;
              title: string;
              extract?: string;
              fullurl?: string;
            }
          >;
        };
      })
    : undefined;

  const pagesMap = extractJson?.query?.pages ?? {};
  const items: ToolResultItem[] = hits.map((hit) => {
    const page = pagesMap[String(hit.pageid)];
    const extract = page?.extract?.trim() || stripTags(hit.snippet);
    const url =
      sanitizeHttpUrl(page?.fullurl) ||
      `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`;
    return {
      title: hit.title,
      snippet: extract,
      url,
      source: 'wikipedia_query',
      meta: `Page ID ${hit.pageid}`,
    };
  });

  const output = items
    .map(
      (item) =>
        `Page: ${item.title}\nSummary: ${item.snippet}\nURL: ${item.url ?? ''}`,
    )
    .join('\n\n');

  return { output, items };
}

function extractXmlTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(regex);
  return match ? stripTags(match[1]) : '';
}

function extractAllXmlTags(block: string, tag: string): string[] {
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const matches: string[] = [];
  let match: RegExpExecArray | null = regex.exec(block);
  while (match) {
    const value = stripTags(match[1]);
    if (value) matches.push(value);
    match = regex.exec(block);
  }
  return matches;
}

async function runArxivQuery(
  query: string,
  maxResults: number,
): Promise<{ output: string; items: ToolResultItem[] }> {
  const arxivUrl = `https://export.arxiv.org/api/query?${new URLSearchParams({
    search_query: `all:${query}`,
    start: '0',
    max_results: String(maxResults),
    sortBy: 'relevance',
    sortOrder: 'descending',
  }).toString()}`;

  const res = await fetchWithTimeout(arxivUrl, {
    Accept: 'application/atom+xml, application/xml',
  });
  if (!res.ok) {
    throw new Error(`ArXiv API returned HTTP ${res.status}`);
  }

  const xml = await res.text();
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) ?? [];
  if (entries.length === 0) {
    return {
      output: `No ArXiv papers found for "${query}".`,
      items: [],
    };
  }

  const items: ToolResultItem[] = entries.slice(0, maxResults).map((entry) => {
    const title = extractXmlTag(entry, 'title');
    const summary = extractXmlTag(entry, 'summary');
    const publishedRaw = extractXmlTag(entry, 'published');
    const published = publishedRaw ? publishedRaw.slice(0, 10) : 'Unknown date';
    const rawId = extractXmlTag(entry, 'id');
    const url = sanitizeHttpUrl(rawId.replace(/^http:\/\//i, 'https://'));
    const authorBlocks = entry.match(/<author>[\s\S]*?<\/author>/gi) ?? [];
    const authors = authorBlocks
      .map((a) => extractXmlTag(a, 'name'))
      .filter(Boolean);
    const authorSummary =
      authors.length > 3
        ? `${authors.slice(0, 3).join(', ')} et al.`
        : authors.join(', ');

    return {
      title: title || 'Untitled ArXiv Paper',
      snippet: summary.slice(0, 900),
      url,
      source: 'arxiv_query',
      meta: `${published}${authorSummary ? ` · ${authorSummary}` : ''}`,
    };
  });

  const output = items
    .map(
      (item, idx) =>
        `[${idx + 1}] Published: ${item.meta}\nTitle: ${item.title}\nSummary: ${item.snippet}${item.url ? `\nURL: ${item.url}` : ''}`,
    )
    .join('\n\n');

  return { output, items };
}

async function runPubmedQuery(
  query: string,
  maxResults: number,
): Promise<{ output: string; items: ToolResultItem[] }> {
  const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?${new URLSearchParams(
    {
      db: 'pubmed',
      term: query,
      retmax: String(maxResults),
      retmode: 'json',
      sort: 'relevance',
    },
  ).toString()}`;

  const searchRes = await fetchWithTimeout(searchUrl, {
    Accept: 'application/json',
  });
  if (!searchRes.ok) {
    throw new Error(`PubMed ESearch returned HTTP ${searchRes.status}`);
  }

  const searchData = (await searchRes.json()) as {
    esearchresult?: { idlist?: string[] };
  };
  const pmids = searchData.esearchresult?.idlist ?? [];
  if (pmids.length === 0) {
    return {
      output: `No PubMed biomedical articles found for "${query}".`,
      items: [],
    };
  }

  const fetchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?${new URLSearchParams(
    {
      db: 'pubmed',
      id: pmids.join(','),
      retmode: 'xml',
    },
  ).toString()}`;

  const fetchRes = await fetchWithTimeout(fetchUrl, {
    Accept: 'application/xml, text/xml',
  });
  if (!fetchRes.ok) {
    throw new Error(`PubMed EFetch returned HTTP ${fetchRes.status}`);
  }

  const xml = await fetchRes.text();
  const articles = xml.match(/<PubmedArticle>[\s\S]*?<\/PubmedArticle>/gi) ?? [];

  const items: ToolResultItem[] = articles.slice(0, maxResults).map((article) => {
    const pmid = extractXmlTag(article, 'PMID');
    const title = extractXmlTag(article, 'ArticleTitle');
    const journal =
      extractXmlTag(article, 'Title') || extractXmlTag(article, 'ISOAbbreviation');
    const pubYear =
      extractXmlTag(article, 'Year') || extractXmlTag(article, 'MedlineDate');
    const abstractTexts = extractAllXmlTags(article, 'AbstractText');
    const abstract =
      abstractTexts.length > 0
        ? abstractTexts.join(' ').slice(0, 950)
        : 'Abstract not provided in PubMed record.';

    const lastNames = extractAllXmlTags(article, 'LastName');
    const authorText =
      lastNames.length > 3
        ? `${lastNames.slice(0, 3).join(', ')} et al.`
        : lastNames.join(', ');

    const metaParts = [
      pmid ? `PMID ${pmid}` : null,
      pubYear || null,
      journal || null,
      authorText || null,
    ].filter(Boolean);

    return {
      title: title || `PubMed Article ${pmid}`,
      snippet: abstract,
      url: pmid ? `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/` : undefined,
      source: 'pubmed_query',
      meta: metaParts.join(' · '),
    };
  });

  if (items.length === 0) {
    return {
      output: `PubMed returned PMIDs (${pmids.join(', ')}) but article details could not be parsed.`,
      items: [],
    };
  }

  const output = items
    .map(
      (item, idx) =>
        `[${idx + 1}] ${item.meta}\nTitle: ${item.title}\nAbstract: ${item.snippet}${item.url ? `\nURL: ${item.url}` : ''}`,
    )
    .join('\n\n');

  return { output, items };
}

export async function executeResearchTool(
  toolName: ToolName,
  query: string,
  maxResults?: number,
): Promise<DirectToolResult> {
  const meta = TOOL_CATALOG.find((t) => t.name === toolName);
  if (!meta) {
    throw new Error(`Unsupported tool: ${toolName}`);
  }

  const trimmedQuery = query.trim();
  const limit = Math.max(1, Math.min(8, maxResults ?? meta.default_max_results));
  const startedAt = Date.now();

  try {
    let result: { output: string; items: ToolResultItem[] };
    switch (toolName) {
      case 'duckduckgo_search':
        result = await runDuckDuckGoSearch(trimmedQuery, limit);
        break;
      case 'wikipedia_query':
        result = await runWikipediaQuery(trimmedQuery, limit);
        break;
      case 'arxiv_query':
        result = await runArxivQuery(trimmedQuery, limit);
        break;
      case 'pubmed_query':
        result = await runPubmedQuery(trimmedQuery, limit);
        break;
    }

    return {
      tool: toolName,
      langchain_class: meta.langchain_class,
      query: trimmedQuery,
      duration_ms: Date.now() - startedAt,
      status: 'ok',
      output: result.output,
      items: result.items,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'External research tool failed';
    return {
      tool: toolName,
      langchain_class: meta.langchain_class,
      query: trimmedQuery,
      duration_ms: Date.now() - startedAt,
      status: 'error',
      output: `Tool error (${meta.langchain_class}): ${message}`,
      items: [],
    };
  }
}
