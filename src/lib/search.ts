// Google-powered search results via a supported SERP API provider.
//
// Background: Google's own Custom Search JSON API is closed to new customers
// and is shutting down on 2027-01-01, so it is not a viable path for a new
// project. A SERP API provider returns Google results as JSON (handling the
// scraping/CAPTCHA on their side) which we render on our own masked page.
//
// Default provider: Serper.dev (instant free trial). Configure with:
//   SERP_API_KEY=<your key>
//   SERP_PROVIDER=serper   (default; "serpapi" also supported)

export interface SearchResult {
  title: string;
  link: string;
  displayLink: string;
  snippet: string;
}

export interface SearchResponse {
  query: string;
  results: SearchResult[];
  provider: string;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// Returns results, or null when no API key is configured (caller shows setup
// guidance). Throws on provider/network errors.
export async function fetchSearchResults(
  query: string
): Promise<SearchResponse | null> {
  const key = process.env.SERP_API_KEY;
  if (!key) return null;

  const provider = (process.env.SERP_PROVIDER || 'serper').toLowerCase();

  if (provider === 'serpapi') {
    const url = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(
      query
    )}&api_key=${encodeURIComponent(key)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`SerpApi responded ${res.status}`);
    const data = await res.json();
    const organic = Array.isArray(data.organic_results)
      ? data.organic_results
      : [];
    return {
      query,
      provider: 'serpapi',
      results: organic.map(
        (o: { title?: string; link?: string; snippet?: string }) => ({
          title: String(o.title ?? ''),
          link: String(o.link ?? ''),
          displayLink: hostOf(String(o.link ?? '')),
          snippet: String(o.snippet ?? ''),
        })
      ),
    };
  }

  // Default: Serper.dev
  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Serper responded ${res.status}`);
  const data = await res.json();
  const organic = Array.isArray(data.organic) ? data.organic : [];
  return {
    query,
    provider: 'serper',
    results: organic.map(
      (o: { title?: string; link?: string; snippet?: string }) => ({
        title: String(o.title ?? ''),
        link: String(o.link ?? ''),
        displayLink: hostOf(String(o.link ?? '')),
        snippet: String(o.snippet ?? ''),
      })
    ),
  };
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Renders a clean, Google-style results page. Served inline under the short
// URL (no redirect), so the address bar stays on the short link.
export function renderResultsPage(data: SearchResponse): string {
  const items = data.results
    .map(
      (r) => `
      <div class="result">
        <div class="url">${esc(r.displayLink)}</div>
        <a class="title" href="${esc(r.link)}" rel="noopener noreferrer" target="_blank">${esc(
          r.title
        )}</a>
        <div class="snippet">${esc(r.snippet)}</div>
      </div>`
    )
    .join('');

  const empty = data.results.length === 0
    ? '<p class="empty">No results found.</p>'
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(data.query)} - Search</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body { margin:0; font-family: Arial, system-ui, sans-serif; background:#fff; color:#202124; }
    @media (prefers-color-scheme: dark){ body{ background:#202124; color:#e8eaed; } }
    header { border-bottom:1px solid #dadce0; padding:16px 20px; position:sticky; top:0; background:inherit; }
    @media (prefers-color-scheme: dark){ header{ border-color:#3c4043; } }
    .brand { font-size:20px; font-weight:700; color:#4285f4; }
    .query-box { margin-top:10px; max-width:640px; border:1px solid #dadce0; border-radius:24px; padding:10px 18px; color:#5f6368; }
    @media (prefers-color-scheme: dark){ .query-box{ border-color:#5f6368; color:#9aa0a6; } }
    main { max-width:680px; padding:20px; }
    .result { margin-bottom:26px; }
    .url { font-size:13px; color:#5f6368; }
    @media (prefers-color-scheme: dark){ .url{ color:#9aa0a6; } }
    .title { display:block; font-size:20px; color:#1a0dab; text-decoration:none; margin:3px 0; }
    .title:hover { text-decoration:underline; }
    @media (prefers-color-scheme: dark){ .title{ color:#8ab4f8; } }
    .snippet { font-size:14px; line-height:1.58; color:#4d5156; }
    @media (prefers-color-scheme: dark){ .snippet{ color:#bdc1c6; } }
    .empty { color:#5f6368; }
    footer { max-width:680px; padding:0 20px 30px; font-size:12px; color:#70757a; }
  </style>
</head>
<body>
  <header>
    <div class="brand">Search</div>
    <div class="query-box">${esc(data.query)}</div>
  </header>
  <main>
    ${items}
    ${empty}
  </main>
  <footer>Google-powered results via ${esc(data.provider)}. Results may differ from google.com.</footer>
</body>
</html>`;
}

// Setup guidance page shown when no SERP API key is configured.
export function renderSetupNeededPage(query: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Search results</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
         font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#fafafa;color:#202124;padding:24px}
    @media (prefers-color-scheme:dark){body{background:#202124;color:#e8eaed}}
    .box{max-width:520px;text-align:center}
    h1{font-size:1.3rem;margin:0 0 .5rem}
    code{background:#eee;padding:2px 6px;border-radius:4px}
    @media (prefers-color-scheme:dark){code{background:#3c4043}}
    p{opacity:.8;line-height:1.6}
  </style>
</head>
<body>
  <div class="box">
    <h1>Search provider not configured</h1>
    <p>This short link is ready, but no search API key is set yet.
       Set <code>SERP_API_KEY</code> (e.g. a Serper.dev key) and the
       Google-powered results for <b>${esc(query)}</b> will render here.</p>
  </div>
</body>
</html>`;
}
