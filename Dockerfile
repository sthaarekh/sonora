FROM node:24-bookworm-slim
WORKDIR /srv
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates openssl && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npx prisma generate && npm run build && npm prune --omit=dev --ignore-scripts && mkdir -p .data/files && chown -R node:node .data
USER node
EXPOSE 3000
CMD ["npm","start"]
