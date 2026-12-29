# Google Search URL Shortener - Deployment Guide

## Prerequisites

- Ubuntu 24.04 VPS
- Domain name configured with DNS
- At least 2GB RAM (4GB recommended)
- 20GB disk space

## Phase 1: System Setup

### 1. Update System
```bash
sudo apt update && sudo apt upgrade -y
```

### 2. Install Node.js (v20+)
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node --version
npm --version
```

### 3. Install PostgreSQL
```bash
sudo apt install -y postgresql postgresql-contrib
sudo systemctl start postgresql
sudo systemctl enable postgresql
```

### 4. Create Database
```bash
sudo -u postgres psql
```
```sql
CREATE DATABASE urlshortener;
CREATE USER urlshortener_user WITH PASSWORD 'your_secure_password';
GRANT ALL PRIVILEGES ON DATABASE urlshortener TO urlshortener_user;
\q
```

### 5. Install Nginx
```bash
sudo apt install -y nginx
sudo systemctl start nginx
sudo systemctl enable nginx
```

### 6. Install PM2
```bash
sudo npm install -g pm2
pm2 startup
```

### 7. Install Chromium and Dependencies
```bash
sudo apt install -y chromium-browser
sudo apt install -y libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2
```

### 8. Install SSL with Let's Encrypt
```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com
```

## Phase 2: Application Setup

### 1. Clone/Upload Project
```bash
cd /var/www
sudo mkdir urlshortner
sudo chown $USER:$USER urlshortner
cd urlshortner
# Upload your project files here
```

### 2. Install Dependencies
```bash
npm install
cd browser-service
npm install
cd ..
```

### 3. Setup Environment Variables
```bash
cp .env.example .env
nano .env
```
Update with your values:
```
DATABASE_URL="postgresql://urlshortener_user:your_secure_password@localhost:5432/urlshortener?schema=public"
NEXT_PUBLIC_APP_URL="https://yourdomain.com"
BROWSER_SERVICE_URL="http://localhost:4000"
```

### 4. Run Database Migrations
```bash
npx prisma generate
npx prisma migrate dev --name init
```

### 5. Build Next.js Application
```bash
npm run build
```

## Phase 3: Configure Nginx

### 1. Copy Nginx Config
```bash
sudo cp nginx/nginx.conf /etc/nginx/sites-available/urlshortener
sudo nano /etc/nginx/sites-available/urlshortener
```
Replace `yourdomain.com` with your actual domain.

### 2. Enable Site
```bash
sudo ln -s /etc/nginx/sites-available/urlshortner /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

## Phase 4: Configure PM2

### 1. Update Ecosystem Config
```bash
nano ecosystem.config.js
```
Update paths to match your installation:
```
cwd: '/var/www/urlshortner'
```

### 2. Create Logs Directory
```bash
mkdir -p logs
```

### 3. Start Applications
```bash
pm2 start ecosystem.config.js
pm2 save
pm2 list
```

## Phase 5: Security Hardening

### 1. Configure Firewall
```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

### 2. Restrict PostgreSQL
```bash
sudo nano /etc/postgresql/*/main/pg_hba.conf
```
Ensure only local connections are allowed.

### 3. Set File Permissions
```bash
chmod 600 .env
```

## Phase 6: Testing

### 1. Test Next.js App
```bash
curl http://localhost:3001
```

### 2. Test Browser Service
```bash
curl http://localhost:4000/health
```

### 3. Test URL Shortening
Visit `https://yourdomain.com` and test with a Google Search URL.

### 4. Test Short URL Resolution
Visit the generated short URL and verify it loads Google Search.

## Phase 7: Monitoring

### View PM2 Logs
```bash
pm2 logs
pm2 logs urlshortener-nextjs
pm2 logs browser-rendering-service
```

### Monitor Resources
```bash
pm2 monit
```

### View Nginx Logs
```bash
sudo tail -f /var/log/nginx/access.log
sudo tail -f /var/log/nginx/error.log
```

## Troubleshooting

### Browser Service Issues
- Check if Chromium is installed: `chromium-browser --version`
- Verify no sandbox issues: Add `--no-sandbox` to puppeteer args if needed
- Check memory: Browser service needs ~500MB-1GB

### Database Issues
- Check PostgreSQL status: `sudo systemctl status postgresql`
- Verify connection string in .env
- Check logs: `pm2 logs urlshortener-nextjs`

### Nginx Issues
- Test config: `sudo nginx -t`
- Check status: `sudo systemctl status nginx`
- View logs: `sudo tail -f /var/log/nginx/error.log`

### SSL Issues
- Renew certificate: `sudo certbot renew`
- Test renewal: `sudo certbot renew --dry-run`

## Important Notes

1. **Google's Terms of Service**: Review Google's automated access policies. This implementation may need adjustments based on Google's restrictions.

2. **Resource Usage**: Monitor VPS resources closely. Browser rendering is resource-intensive.

3. **Rate Limiting**: Adjust rate limits in Nginx config based on your VPS capacity.

4. **Browser Pool**: The browser service limits concurrent pages to 3. Adjust `MAX_CONCURRENT_PAGES` in `browser-service/server.js` based on available RAM.

5. **URL Preservation**: The current implementation redirects to the browser service. For true URL preservation (showing short URL in address bar while displaying Google), you'll need a more sophisticated proxy setup or iframe approach with additional browser interception.

## Maintenance

### Renew SSL (Auto-renewal is configured by certbot)
```bash
sudo certbot renew
```

### Update Application
```bash
cd /var/www/urlshortner
git pull  # or upload new files
npm install
npx prisma migrate deploy
npm run build
pm2 restart urlshortener-nextjs
```

### Backup Database
```bash
sudo -u postgres pg_dump urlshortener > backup.sql
```

### Restore Database
```bash
sudo -u postgres psql urlshortener < backup.sql
```

## Performance Optimization

1. Enable caching in Nginx for static assets
2. Consider Redis for session management if scaling
3. Use CDN for static assets
4. Implement database connection pooling
5. Monitor and adjust browser pool size
