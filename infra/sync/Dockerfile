FROM node:24-alpine
WORKDIR /app
COPY service/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && mkdir /data && chown node:node /data
COPY --chown=node:node service/account.mjs service/enrollment.mjs service/server.mjs ./
USER node
ENV SYNC_BIND=0.0.0.0
EXPOSE 8080
CMD ["node", "server.mjs"]
