# Lightweight: the worker connects to REMOTE Browserbase browsers over CDP, so no
# local browser binary is needed — just Node + playwright-core.
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY src ./src
CMD ["node", "src/index.mjs"]
