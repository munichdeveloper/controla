# Eigenständiges Frontend-Image (ohne Backend), z. B. für app.controla.dev auf Coolify.
# NEXT_PUBLIC_* wird beim Build fest eingebaut, daher als Build-Argument.
ARG NODE_VERSION=24.22.0

FROM node:${NODE_VERSION}-bookworm-slim AS builder
ARG NPM_VERSION=11.9.0
RUN npm install --global npm@${NPM_VERSION}
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_BACKEND_BASE_URL=/api
# Rewrites (/api/:path* -> BACKEND_URL) werden beim Build festgelegt.
ARG BACKEND_URL=http://localhost:8081/api
ENV BACKEND_URL=${BACKEND_URL}
ENV NEXT_PUBLIC_BACKEND_BASE_URL=${NEXT_PUBLIC_BACKEND_BASE_URL}
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:${NODE_VERSION}-bookworm-slim
WORKDIR /app
LABEL org.opencontainers.image.source="https://github.com/munichdeveloper/controla" \
      org.opencontainers.image.licenses="Apache-2.0"
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
CMD ["node", "server.js"]
