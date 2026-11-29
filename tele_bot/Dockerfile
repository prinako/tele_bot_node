FROM node:26.13.0-bookworm-slim

LABEL maintainer="mail@prinako.online"
LABEL version="3.2.1"
LABEL org.opencontainers.image.source=https://github.com/prinako/tele_bot_node
LABEL org.opencontainers.image.description="A Telegram bot for organizing shared bills, tracking who has paid, and managing PIX payment details."
LABEL org.opencontainers.image.title="tele_bot_node"
LABEL org.opencontainers.image.authors="mail@prinako.online"
LABEL org.opencontainers.image.vendor="Prinako"
LABEL org.opencontainers.image.version="3.2.1"
LABEL org.opencontainers.image.documentation="https://github.com/prinako/tele_bot_node#readme"
LABEL org.opencontainers.image.licenses="MIT"

WORKDIR /app

COPY ./package.json ./package-lock.json ./
RUN npm ci --omit=dev

COPY ./src ./src

# Run as the image's unprivileged "node" user (task 5). Application files stay
# root-owned and read-only to it: the service never writes to its filesystem.
USER node

# Exec form starting Node directly, so SIGTERM from `docker stop` reaches Node
# (PID 1) and triggers its graceful shutdown handler. Under `npm start`, npm was
# PID 1. The dev overlay overrides this with `npm run dev`.
CMD ["node", "src/server.js"]