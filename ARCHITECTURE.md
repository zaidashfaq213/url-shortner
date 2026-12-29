# Architecture Documentation

## System Architecture

```
User Browser
    |
    v
Nginx (Port 80/443)
    |
    +----> Next.js App (Port 3001)
    |         |
    |         +----> Frontend (React)
    |         +----> API Routes
    |         +----> PostgreSQL
    |
    +----> Browser Rendering Service (Port 4000) - Internal Only
              |
              +----> Puppeteer
                      |
                      +----> Headless Chromium
                              |
                              +----> Google Search
```

## Flow Explanation

### URL Shortening Flow

1. User visits homepage
2. Enters Google Search URL
3. Frontend validates URL format
4. POST to `/api/shorten`
5. Backend validates URL (must be Google Search)
6. Generates unique 8-character short code using nanoid
7. Saves to PostgreSQL
8. Returns short URL to user

### URL Resolution Flow

1. User visits short URL (e.g., `https://domain.com/a8Kx92`)
2. Next.js route `[shortCode]/page.tsx` handles request
3. Fetches original URL from database
4. Redirects to browser rendering service: `http://localhost:4000/render/a8Kx92`
5. Browser service:
   - Validates short code via internal API
   - Launches/reuses Puppeteer browser
   - Navigates to original Google Search URL
   - Renders page content
   - Returns HTML to user

## Key Components

### 1. Next.js Application (Port 3001)

**Frontend:**
- `src/app/page.tsx` - Homepage with URL input
- Tailwind CSS for styling
- Client-side form handling

**Backend API:**
- `src/app/api/shorten/route.ts` - Creates short URLs
- `src/app/api/resolve/route.ts` - Resolves short codes (internal only)
- Zod validation for input
- Prisma for database operations

**Database:**
- PostgreSQL with Prisma ORM
- Model: ShortUrl (id, originalUrl, shortCode, timestamps, expiresAt, isActive)
- Indexes on shortCode and isActive

### 2. Browser Rendering Service (Port 4000)

**Server:**
- Express.js server
- Puppeteer for browser automation
- Helmet for security headers
- Browser pooling (max 3 concurrent pages)

**Features:**
- SSRF protection (blocks private IPs)
- Only accepts requests from localhost
- Rate limiting via Nginx
- Graceful shutdown handling
- Health check endpoint

### 3. Nginx Reverse Proxy

**Configuration:**
- SSL/TLS with Let's Encrypt
- Rate limiting (10 req/s for API, 30 req/s general)
- Security headers
- Proxy headers for correct IP forwarding
- Static file caching
- Internal service protection

## Security Layers

### 1. URL Validation
- Only Google Search URLs allowed
- Hostname validation (google.com, www.google.com, etc.)
- Path validation (must start with /search)

### 2. SSRF Protection
- Blocks localhost, 127.x.x.x, 10.x.x.x, 192.168.x.x, 172.16.x.x
- Validates redirects
- Only allows approved Google domains

### 3. Network Security
- Browser service only accessible via localhost
- Nginx rate limiting
- Firewall rules (UFW)
- Internal ports not exposed

### 4. Application Security
- Zod schema validation
- Prepared statements (Prisma)
- Environment variables for secrets
- Security headers (CSP, X-Frame-Options, etc.)

## Important Limitations

### URL Preservation Challenge

**Current Implementation:**
The browser rendering service returns the Google Search HTML, but the user's browser address bar will show the browser service URL after redirect.

**Why This Happens:**
1. When user visits `https://domain.com/a8Kx92`, Next.js redirects to `http://localhost:4000/render/a8Kx92`
2. Browser service renders Google and returns HTML
3. The address bar shows the final URL that served the content

**Why True URL Preservation is Difficult:**

1. **Relative URLs**: Google's HTML contains many relative URLs (`/images`, `/search`, etc.) that would break if served from your domain
2. **JavaScript Execution**: Google's JavaScript expects to run on google.com domain
3. **Cookies**: Google uses domain-specific cookies
4. **CSP**: Google's Content Security Policy restricts where content can load from
5. **X-Frame-Options**: Google blocks iframe embedding
6. **Form Submissions**: Search forms would submit to google.com
7. **Asset Loading**: Images, CSS, JS from google.com domain
8. **Anti-Bot**: Google detects and blocks automated access

**Possible Solutions (Not Implemented):**

1. **Full Proxy with URL Rewriting**:
   - Intercept all network requests
   - Rewrite HTML to use absolute URLs pointing to your proxy
   - Proxy all assets through your domain
   - Handle JavaScript, cookies, sessions
   - Very complex, may break due to Google's protections

2. **Browser Extension**:
   - Install extension on user's browser
   - Extension intercepts requests
   - Not feasible for public service

3. **Iframe with Proxy**:
   - Google blocks via X-Frame-Options
   - Would still have relative URL issues

**Current Compromise:**
The service provides the functionality of loading Google Search through the VPS network, but does not preserve the short URL in the address bar. This is a known limitation acknowledged in the requirements.

## Resource Management

### Browser Pool
- Max concurrent pages: 3
- Memory per page: ~500MB
- Total browser memory: ~1GB
- Browser instance reused across requests
- Pages closed after each request

### Database
- Connection pooling via Prisma
- Indexes on frequently queried fields
- Automatic cleanup of expired URLs

### Next.js
- Server-side rendering
- Static asset caching via Nginx
- API route caching (not implemented yet)

## Performance Considerations

### Bottlenecks
1. **Browser Rendering**: Puppeteer page load takes 5-30 seconds
2. **Network**: VPS outbound bandwidth to Google
3. **Memory**: Browser instances consume significant RAM
4. **Concurrent Requests**: Limited by browser pool

### Optimizations
1. Browser pooling (reuse instances)
2. Nginx caching for static assets
3. Database indexes
4. Rate limiting to prevent overload
5. Memory limits with PM2 auto-restart

## Google's Terms of Service

This implementation:
- Does not bypass CAPTCHA
- Does not circumvent anti-bot protections
- Does not use scraping
- Does not access restricted content
- Respects rate limits
- Fails gracefully if blocked

**Note**: Google may block automated access. If blocked, the service will return an error message rather than attempting to bypass protections.

## Monitoring

### PM2
- Process monitoring
- Auto-restart on crash
- Memory limits
- Log aggregation

### Nginx
- Access logs
- Error logs
- Rate limiting metrics

### Application
- Error logging to console
- PM2 log files
- Database query logs (if enabled)

## Scaling Considerations

### Vertical Scaling
- Increase RAM for more browser instances
- Faster CPU for quicker page loads
- More disk space for logs

### Horizontal Scaling
- Load balancer with multiple Next.js instances
- Separate browser service instances
- Database read replicas
- Redis for session/cache

### Not Recommended for This Use Case
- Google's protections make scaling difficult
- Browser rendering is inherently resource-intensive
- URL preservation limitation affects user experience

## Alternative Approaches

If URL preservation is critical, consider:

1. **Google Custom Search API**: Official API, paid, requires API key
2. **DuckDuckGo/Bing**: May have different restrictions
3. **Own Search Engine**: Build using search APIs (Algolia, etc.)
4. **Accept Redirect**: Simply redirect to Google (simplest, no browser needed)

## Deployment Checklist

- [ ] VPS with 2GB+ RAM
- [ ] Domain configured
- [ ] SSL certificate installed
- [ ] PostgreSQL configured
- [ ] Node.js 20+ installed
- [ ] Chromium installed
- [ ] PM2 configured
- [ ] Nginx configured
- [ ] Firewall rules set
- [ ] Environment variables set
- [ ] Database migrations run
- [ ] Next.js built
- [ ] Services started
- [ ] Monitoring configured
- [ ] Backup strategy in place
