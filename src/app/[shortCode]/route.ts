import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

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
// never cache it (otherwise every visitor would be served the captcha).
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

  // 1) Cache hit: serve the snapshot captured on the first successful render.
  //    Google is NOT contacted again, so every recipient of the link gets the
  //    real page with no bot challenge.
  if (record.renderedHtml) {
    return servePage(record.renderedHtml, 200, 'hit');
  }

  // 2) Cache miss: render once via the Puppeteer service (from the VPS IP),
  //    served inline so the short URL stays in the address bar.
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

    // Good render: cache it and serve inline (short URL stays in the bar).
    if (rendered.ok && !looksLikeBotChallenge(html)) {
      await prisma.shortUrl.update({
        where: { id: record.id },
        data: { renderedHtml: html, renderedAt: new Date() },
      });
      return servePage(html, 200, 'miss');
    }

    // Server-side render was blocked (Google bot challenge) or failed. Fall
    // back to sending the visitor's own browser straight to the original URL:
    // from a normal residential browser Google loads without a challenge, so
    // the user still sees the real results. (Address bar becomes the real URL
    // in this fallback.) Disable with FALLBACK_REDIRECT=false.
    if (process.env.FALLBACK_REDIRECT !== 'false') {
      return NextResponse.redirect(record.originalUrl, 307);
    }
    return servePage(html, rendered.status || 200, 'miss');
  } catch {
    // Rendering service unreachable/timed out — still get the user to the page.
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
