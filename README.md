# Google Search URL Shortener

A custom URL shortener that allows users to shorten Google Search URLs. When visitors open the shortened URL, the actual Google Search page is loaded through a browser running on the VPS.

## Features

- Clean, modern responsive UI
- Google Search URL validation
- Unique random short code generation
- PostgreSQL database with Prisma ORM
- Puppeteer-based browser rendering
- Nginx reverse proxy with SSL
- Rate limiting and security headers
- PM2 process management

## Technology Stack

- **Frontend**: Next.js 16, TypeScript, Tailwind CSS
- **Backend**: Next.js API Routes
- **Database**: PostgreSQL with Prisma ORM
- **Browser Rendering**: Puppeteer with Headless Chromium
- **Web Server**: Nginx
- **Process Manager**: PM2
- **OS**: Ubuntu 24.04

## Project Structure

```
urlshortner/
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── shorten/     # URL shortening endpoint
│   │   │   └── resolve/     # URL resolution endpoint
│   │   ├── [shortCode]/     # Short URL redirect page
│   │   ├── layout.tsx
│   │   └── page.tsx         # Homepage
│   └── lib/
│       ├── prisma.ts        # Prisma client
│       └── validation.ts    # URL validation
├── browser-service/
│   ├── server.js            # Browser rendering service
│   └── package.json
├── prisma/
│   └── schema.prisma        # Database schema
├── nginx/
│   └── nginx.conf           # Nginx configuration
├── ecosystem.config.js      # PM2 configuration
└── DEPLOYMENT.md            # Deployment guide
```

## Local Development

### Prerequisites

- Node.js 20+
- PostgreSQL
- npm

### Setup

1. Install dependencies:
```bash
npm install
cd browser-service && npm install && cd ..
```

2. Setup environment variables:
```bash
cp .env.example .env
```

Edit `.env` with your database URL:
```
DATABASE_URL="postgresql://username:password@localhost:5432/urlshortener?schema=public"
```

3. Run database migrations:
```bash
npx prisma generate
npx prisma migrate dev --name init
```

4. Run development server:
```bash
npm run dev
```

5. Run browser rendering service (in separate terminal):
```bash
cd browser-service
npm run dev
```

6. Open http://localhost:3001

## Usage

1. Paste a Google Search URL (e.g., `https://www.google.com/search?q=apkgames`)
2. Click "Generate Short URL"
3. Copy the generated short URL
4. Share the short URL with others
5. When opened, it will load the actual Google Search page

## Deployment

See [DEPLOYMENT.md](./DEPLOYMENT.md) for complete deployment instructions on Ubuntu 24.04 VPS.

## Important Notes

### URL Preservation Limitation

The current implementation redirects visitors to the browser rendering service. For true URL preservation (showing the short URL in the browser address bar while displaying Google), additional work is needed:

**Options:**
1. **Proxy Mode**: Use Nginx to proxy all requests through the browser service, rewriting HTML to use absolute URLs
2. **Iframe Approach**: Display Google in an iframe (may be blocked by Google's X-Frame-Options)
3. **Browser Interception**: Use Puppeteer to intercept all network requests and proxy them through your domain

This is a complex challenge due to:
- Google's Content Security Policy
- Relative URLs in Google's HTML
- JavaScript execution context
- Cookie and session handling
- Google's anti-bot protections

### Google's Terms of Service

This implementation respects Google's automated access policies. It does not:
- Bypass CAPTCHA
- Circumvent anti-bot protections
- Attempt to access restricted content
- Use paid APIs

If Google blocks automated access, the service will fail gracefully with an error message.

## Security Features

- URL validation (only Google Search URLs allowed)
- SSRF protection (blocks private IP ranges)
- Rate limiting (via Nginx)
- Security headers (CSP, X-Frame-Options, etc.)
- Internal service protection (browser service only accessible via localhost)
- Environment variable protection
- SQL injection prevention (via Prisma)

## Performance Considerations

- Browser rendering is resource-intensive (~500MB-1GB per page)
- Concurrent page limit: 3 (configurable)
- Database indexes on shortCode and isActive
- Nginx caching for static assets
- PM2 memory limits and auto-restart

## License

MIT

## Support

For deployment issues, see [DEPLOYMENT.md](./DEPLOYMENT.md).
