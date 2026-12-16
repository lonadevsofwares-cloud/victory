
FROM ghcr.io/puppeteer/puppeteer:26.1.0

WORKDIR /usr/src/app

COPY package*.json ./

RUN npm ci

COPY . .

CMD ["node", "--init", "server.js"]
