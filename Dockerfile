# Lightweight Alpine image for TrueNAS SCALE (zero native SQLite compilation needed on Node 22)
# NOTE: .dockerignore excludes data/, *.sqlite*, *.db, attachments/, and .env so runtime data
# is NEVER baked into this image and stays safely in /mnt/big/big/TruenasApps/ComDC/data.
FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --legacy-peer-deps || npm install --legacy-peer-deps; else npm install --legacy-peer-deps; fi
COPY . .
RUN mkdir -p /app/public && npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ARG RELAYNAS_BUILD_SHA=local
ARG RELAYNAS_BUILD_DATE=
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data
ENV DB_PATH=/data/db/relaynas.sqlite
ENV ATTACHMENTS_DIR=/data/attachments
ENV RELAYNAS_BUILD_SHA=${RELAYNAS_BUILD_SHA}
ENV RELAYNAS_BUILD_DATE=${RELAYNAS_BUILD_DATE}
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --legacy-peer-deps || npm install --omit=dev --legacy-peer-deps; else npm install --omit=dev --legacy-peer-deps; fi
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public ./public
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src ./src
COPY --from=builder /app/tsconfig.json ./tsconfig.json
RUN mkdir -p /data /data/db /data/attachments /data/attachments/icons /data/attachments/reactions
VOLUME ["/data"]
EXPOSE 3000
CMD ["./node_modules/.bin/tsx", "server.ts"]
