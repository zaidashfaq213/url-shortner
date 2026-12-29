const express = require('express');
const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const helmet = require('helmet');
const { URL } = require('url');

// Hide common headless/automation fingerprints (navigator.webdriver, etc.).
puppeteer.use(StealthPlugin());

const app = express();
const PORT = parseInt(process.env.PORT || '4000', 10);
const HOST = process.env.HOST || '127.0.0.1';
// URL of the Next.js app used to resolve short codes. In Docker this points at
// the app service (e.g. http://app:3000); locally it defaults to localhost.
const APP_INTERNAL_URL = process.env.APP_INTERNAL_URL || 'http://localhost:3001';
// Shared secret so the app's /api/resolve accepts container-to-container calls.
const INTERNAL_API_TOKEN = process.env.INTERNAL_API_TOKEN || '';
// Optional upstream proxy for rendering, e.g. a residential/mobile proxy:
//   PROXY_SERVER=http://user:pass@host:port   (or http://host:port)
// This is the most reliable way past Google's bot detection.
const PROXY_SERVER = process.env.PROXY_SERVER || '';

// Security middleware. Note: CSP from helmet would block the proxied page's
// own styles/scripts, so disable it here (this service only renders trusted,
// allow-listed Google URLs).
app.use(helmet({ contentSecurityPolicy: false }));

// Allow requests only from localhost OR carrying the shared internal token.
// In Docker the Next.js app calls this service as http://browser:4000, so the
// Host header is a service name rather than localhost.
app.use((req, res, next) => {
  const host = req.headers.host || '';
  const isLocalhost =
    host.startsWith('localhost') || host.startsWith('127.0.0.1');
  const hasValidToken =
    !!INTERNAL_API_TOKEN && req.headers['x-internal-token'] === INTERNAL_API_TOKEN;
  if (!isLocalhost && !hasValidToken) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  next();
});

// Browser pool for reuse
let browser;
const MAX_CONCURRENT_PAGES = 3;
let activePages = 0;

function proxyParts() {
  if (!PROXY_SERVER) return null;
  try {
    const u = new URL(PROXY_SERVER);
    const server = `${u.protocol}//${u.host}`; // without credentials
    return {
      server,
      username: decodeURIComponent(u.username || ''),
      password: decodeURIComponent(u.password || ''),
    };
  } catch {
    // Allow a bare host:port without a scheme.
    return { server: PROXY_SERVER, username: '', password: '' };
  }
}

async function initBrowser() {
  if (!browser) {
    const proxy = proxyParts();
    const args = [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--disable-gpu',
      '--window-size=1920,1080',
      '--lang=en-US,en',
      // Reduce automation fingerprints that Google checks for.
      '--disable-blink-features=AutomationControlled',
    ];
    if (proxy) args.push(`--proxy-server=${proxy.server}`);
    browser = await puppeteer.launch({
      headless: 'new',
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      // Persist cookies/session across renders so the server looks like a
      // returning visitor rather than a brand-new bot every time.
      userDataDir: process.env.PPTR_USER_DATA_DIR || '/tmp/pptr-profile',
      args,
    });
  }
  return browser;
}

app.get('/render/:shortCode', async (req, res) => {
  const { shortCode } = req.params;

  if (activePages >= MAX_CONCURRENT_PAGES) {
    return res.status(429).json({ error: 'Too many concurrent requests' });
  }

  activePages++;

  try {
    // Get original URL from Next.js API
    const resolveUrl = `${APP_INTERNAL_URL}/api/resolve?code=${encodeURIComponent(shortCode)}`;
    const response = await fetch(resolveUrl, {
      headers: INTERNAL_API_TOKEN
        ? { 'x-internal-token': INTERNAL_API_TOKEN }
        : {},
    });

    if (!response.ok) {
      const error = await response.json();
      return res.status(response.status).json(error);
    }

    const { originalUrl } = await response.json();

    // Validate it's a Google URL
    const parsedUrl = new URL(originalUrl);
    const allowedHosts = ['www.google.com', 'google.com', 'www.google.co.in', 'google.co.in'];
    if (!allowedHosts.includes(parsedUrl.hostname)) {
      return res.status(400).json({ error: 'Invalid destination URL' });
    }

    // SSRF protection - block private IPs
    const hostname = parsedUrl.hostname;
    if (
      hostname === 'localhost' ||
      hostname.startsWith('127.') ||
      hostname.startsWith('10.') ||
      hostname.startsWith('192.168.') ||
      hostname.startsWith('172.16.')
    ) {
      return res.status(400).json({ error: 'Blocked destination' });
    }

    const br = await initBrowser();
    const page = await br.newPage();

    try {
      // Authenticate to the proxy if one is configured with credentials.
      const proxy = proxyParts();
      if (proxy && proxy.username) {
        await page.authenticate({
          username: proxy.username,
          password: proxy.password,
        });
      }

      // Look like a normal desktop Chrome visitor.
      await page.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      );
      await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
      await page.setViewport({ width: 1366, height: 768 });

      // Pre-set Google's consent cookie so it doesn't bounce to a consent page.
      try {
        await page.setCookie(
          { name: 'CONSENT', value: 'YES+', domain: '.google.com', path: '/' },
          { name: 'CONSENT', value: 'YES+', domain: `.${parsedUrl.hostname}`, path: '/' }
        );
      } catch {}

      // Navigate to the Google Search URL
      await page.goto(originalUrl, {
        waitUntil: 'networkidle2',
        timeout: 30000,
      });

      // Small human-like pause + scroll before reading the DOM.
      try {
        await page.mouse.move(400, 300);
        await page.evaluate(() => window.scrollBy(0, 400));
        await new Promise((r) => setTimeout(r, 1200));
      } catch {}

      // Get the rendered HTML
      let html = await page.content();

      // Inject a <base> tag so the page's relative assets (and absolute ones
      // that resolve against the origin) load from Google even though the page
      // is served under the short URL. This keeps the real page rendering while
      // the short URL stays in the address bar.
      const baseHref = `${parsedUrl.origin}/`;
      const baseTag = `<base href="${baseHref}">`;
      if (/<head[^>]*>/i.test(html)) {
        html = html.replace(/<head[^>]*>/i, (m) => `${m}${baseTag}`);
      } else {
        html = `${baseTag}${html}`;
      }

      // Send the HTML as response
      res.set('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
    } finally {
      await page.close();
      activePages--;
    }
  } catch (error) {
    activePages--;
    console.error('Rendering error:', error);
    res.status(500).json({ error: 'Failed to render page' });
  }
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', activePages, maxConcurrent: MAX_CONCURRENT_PAGES });
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  if (browser) {
    await browser.close();
  }
  process.exit(0);
});

app.listen(PORT, HOST, () => {
  console.log(`Browser rendering service running on ${HOST}:${PORT}`);
});
