import { hash } from "./detection";

export type WebSearchResult = {
  title: string;
  url: string;
  content: string;
  score?: number;
  publishedDate?: string;
};

export type WebEntry = {
  id: string;
  source: string;
  url: string;
  published: number;
  text: string;
};

const TAVILY_URL = "https://api.tavily.com/search";
const FIRECRAWL_URL = "https://api.firecrawl.dev/v2/scrape";
const TIMEOUT_MS = 25000;
const MAX_TEXT = 6000;

const defaultQueries = [
  "freight demand shipment Iran cargo load",
  "اعلام بار حمل و نقل ایران",
  "transit cargo Iran Turkey Russia freight",
];

function tavilyKey() {
  const key = process.env.TAVILY_API_KEY;
  if (!key) throw new Error("MissingTavilyKey");
  return key;
}

function firecrawlKey() {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) throw new Error("MissingFirecrawlKey");
  return key;
}

export async function tavilySearch(
  query: string,
  maxResults = 8,
): Promise<WebSearchResult[]> {
  const key = tavilyKey();
  let response: Response;
  try {
    response = await fetch(TAVILY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: key,
        query,
        search_depth: "basic",
        max_results: maxResults,
        include_answer: false,
        include_raw_content: false,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new Error("TavilyRequestFailed");
  }
  if (response.status === 401 || response.status === 403)
    throw new Error("TavilyAuthFailed");
  if (response.status === 429) throw new Error("TavilyRateLimited");
  if (!response.ok) throw new Error(`TavilyHttp:${response.status}`);
  const data = (await response.json()) as {
    results?: Array<{
      title?: string;
      url?: string;
      content?: string;
      score?: number;
      published_date?: string;
    }>;
  };
  return (data.results || [])
    .filter((item) => item.url)
    .map((item) => ({
      title: item.title || "",
      url: item.url || "",
      content: item.content || "",
      score: item.score,
      publishedDate: item.published_date,
    }));
}

export async function firecrawlScrape(url: string): Promise<string> {
  const key = firecrawlKey();
  let response: Response;
  try {
    response = await fetch(FIRECRAWL_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ url, formats: ["markdown"] }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new Error("FirecrawlRequestFailed");
  }
  if (response.status === 401 || response.status === 403)
    throw new Error("FirecrawlAuthFailed");
  if (response.status === 429) throw new Error("FirecrawlRateLimited");
  if (!response.ok) throw new Error(`FirecrawlHttp:${response.status}`);
  const data = (await response.json()) as {
    data?: { markdown?: string; content?: string };
  };
  return (data.data?.markdown || data.data?.content || "").slice(0, MAX_TEXT);
}

export async function collectWebEntries(
  queries: string[] = defaultQueries,
): Promise<WebEntry[]> {
  const seen = new Set<string>();
  const entries: WebEntry[] = [];
  for (const query of queries) {
    let results: WebSearchResult[] = [];
    try {
      results = await tavilySearch(query, 6);
    } catch {
      continue;
    }
    for (const result of results) {
      if (seen.has(result.url)) continue;
      seen.add(result.url);
      let text = result.content || result.title;
      if (process.env.FIRECRAWL_API_KEY) {
        try {
          const scraped = await firecrawlScrape(result.url);
          if (scraped.trim()) text = `${result.title}\n${scraped}`;
        } catch {
          // Fall back to the search snippet when scraping fails.
        }
      }
      const normalized = text.trim().slice(0, MAX_TEXT);
      if (!normalized) continue;
      entries.push({
        id: `web:${hash(result.url)}`,
        source: "web",
        url: result.url,
        published: result.publishedDate
          ? Date.parse(result.publishedDate) || Date.now()
          : Date.now(),
        text: normalized,
      });
    }
  }
  return entries;
}
