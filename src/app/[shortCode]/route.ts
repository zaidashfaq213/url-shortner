import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  fetchSearchResults,
  renderResultsPage,
  renderSetupNeededPage,
} from '@/lib/search';

function htmlMessage(title: string, message: string, status: number) {
  const body = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
         font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#fafafa;color:#111}
    @media (prefers-color-scheme:dark){body{background:#000;color:#fafafa}}
    .box{text-align:center;padding:2rem}
    h1{font-size:1.5rem;margin:0 0 .5rem}
    p{opacity:.7;margin:0}
  </style>
</head>
<body><div class="box"><h1>${title}</h1><p>${message}</p></div></body>
</html>`;
  return new NextResponse(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

function servePage(html: string, status = 200, cache: 'hit' | 'miss') {
  return new NextResponse(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-render-cache': cache,
    },
  });
}

// Detect Google's "unusual traffic / not a robot" bot-challenge page so we
// never cache it (used only by the legacy Puppeteer fallback path).
function looksLikeBotChallenge(html: string): boolean {
  return /unusual traffic|not a robot|\/sorry\/|our systems have detected|recaptcha|id="captcha/i.test(
    html
  );
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ shortCode: string }> }
) {
  const { shortCode } = await params;

  const record = await prisma.shortUrl.findUnique({ where: { shortCode } });

  if (!record || !record.isActive) {
    return htmlMessage(
      'URL Not Found',
      "The shortened URL you're looking for doesn't exist or has expired.",
      404
    );
  }

  if (record.expiresAt && new Date() > record.expiresAt) {
    await prisma.shortUrl.update({
      where: { id: record.id },
      data: { isActive: false },
    });
    return htmlMessage('URL Expired', 'This shortened URL has expired.', 410);
  }

  // Cache hit: serve the snapshot captured on the first successful render.
  // Served inline (no redirect) so the short URL stays in the address bar.
  if (record.renderedHtml) {
    return servePage(record.renderedHtml, 200, 'hit');
  }

  // Extract the search query from the stored Google Search URL.
  let query = '';
  try {
    query = new URL(record.originalUrl).searchParams.get('q') ?? '';
  } catch {}

  // ---- Approach A (recommended / supported): SERP API ----
  // Render Google-powered results on OUR page. No redirect, no CAPTCHA, the
  // short URL stays in the address bar. Enabled by setting SERP_API_KEY.
  if (process.env.SERP_API_KEY) {
    if (!query) {
      return htmlMessage(
        'Invalid link',
        'This short link does not contain a search query.',
        400
      );
    }
    try {
      const data = await fetchSearchResults(query);
      if (!data) {
        return servePage(renderSetupNeededPage(query), 200, 'miss');
      }
      const html = renderResultsPage(data);
      // Cache so repeat visits (and all link recipients) are served instantly
      // and we make at most one API call per link.
      await prisma.shortUrl.update({
        where: { id: record.id },
        data: { renderedHtml: html, renderedAt: new Date() },
      });
      return servePage(html, 200, 'miss');
    } catch {
      return htmlMessage(
        'Search temporarily unavailable',
        'Could not fetch results right now. Please try again shortly.',
        502
      );
    }
  }

  // ---- Approach B (legacy fallback): Puppeteer render of the real page ----
  // Kept to preserve the original architecture. Note: rendering google.com
  // from a server IP usually hits Google's bot challenge (CAPTCHA).
  const browserServiceUrl =
    process.env.BROWSER_SERVICE_URL ?? 'http://localhost:4000';
  const internalToken = process.env.INTERNAL_API_TOKEN;

  try {
    const rendered = await fetch(
      `${browserServiceUrl}/render/${encodeURIComponent(shortCode)}`,
      {
        headers: internalToken ? { 'x-internal-token': internalToken } : {},
        signal: AbortSignal.timeout(40000),
      }
    );

    const html = await rendered.text();

    if (rendered.ok && !looksLikeBotChallenge(html)) {
      await prisma.shortUrl.update({
        where: { id: record.id },
        data: { renderedHtml: html, renderedAt: new Date() },
      });
      return servePage(html, 200, 'miss');
    }

    // Blocked/failed render. Optional redirect fallback (changes the address
    // bar to the real URL). Disabled with FALLBACK_REDIRECT=false.
    if (process.env.FALLBACK_REDIRECT !== 'false') {
      return NextResponse.redirect(record.originalUrl, 307);
    }
    return servePage(html, rendered.status || 200, 'miss');
  } catch {
    if (process.env.FALLBACK_REDIRECT !== 'false') {
      return NextResponse.redirect(record.originalUrl, 307);
    }
    return htmlMessage(
      'Unable to load page',
      'The destination page could not be rendered right now. Please try again.',
      502
    );
  }
}
