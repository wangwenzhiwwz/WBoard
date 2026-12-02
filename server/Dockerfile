# wboard-api: zero-dependency Node sync service (no npm install needed).
FROM node:22-alpine
WORKDIR /app

COPY server/index.mjs server/store.mjs /app/server/

# Cloud sync data lives outside the image so rebuilds never wipe it.
ENV PORT=8787
ENV WBOARD_DATA_DIR=/app/server/data

EXPOSE 8787
CMD ["node", "server/index.mjs"]
