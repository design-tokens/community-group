# Keep the Node.js version in step with .nvmrc.
# Available tags: https://mcr.microsoft.com/en-us/artifact/mar/devcontainers/javascript-node/tags
FROM mcr.microsoft.com/devcontainers/javascript-node:26-trixie

# ReSpec needs a browser. Debian's Chromium also runs on Arm computers, such as
# Macs with Apple silicon.
RUN apt-get update \
    && apt-get install -y --no-install-recommends chromium fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

# Corepack installs the version of pnpm set in package.json. Node.js no longer
# comes with it, and the pnpm of the base image is in its way.
RUN npm uninstall --global pnpm \
    && npm install --global corepack \
    && corepack enable

# Use that browser, and let Corepack download pnpm without asking.
ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
