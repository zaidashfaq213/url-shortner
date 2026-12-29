# syntax=docker/dockerfile:1

FROM node:22-alpine

# System Chromium + fonts/libs Puppeteer needs. Use the system browser instead
# of Puppeteer's bundled download (which does not ship an Alpine/musl build).
RUN apk add --no-cache \
    chromium \
    nss \
    freetype \
    harfbuzz \
    ca-certificates \
    ttf-freefont \
    dumb-init

ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser \
    NODE_ENV=production

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY server.js ./

# Run as the non-root user that ships with the node image.
USER node

EXPOSE 4000
# dumb-init reaps zombie Chromium processes.
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "server.js"]
