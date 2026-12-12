FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY web ./web
COPY tgcloud ./tgcloud

ENV PORT=3000
EXPOSE 3000

USER node
CMD ["node", "server/index.js"]
