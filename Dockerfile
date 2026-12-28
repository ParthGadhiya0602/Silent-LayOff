# Container Railway builds Stand-up Suspects from. Run exactly one replica: the game lives in the server's memory.
# Stage 1 bundles and minifies the browser code (needs the dev tools); stage 2 is the slim runtime.
FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
COPY --from=build /app/dist ./dist
ENV NODE_ENV=production PORT=3100
EXPOSE 3100
CMD ["node", "server.js"]
