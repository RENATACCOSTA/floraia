# Ateliê Flora: servidor + app em uma imagem só.
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /srv
COPY plataforma/package.json plataforma/package-lock.json ./plataforma/
RUN cd plataforma && npm ci --omit=dev
COPY plataforma ./plataforma
COPY app ./app
# o banco SQLite fica num disco persistente montado em /data
ENV DB_FILE=/data/atelie.sqlite APP_DIR=/srv/app PORT=3000
EXPOSE 3000
USER node
CMD ["node", "--disable-warning=ExperimentalWarning", "plataforma/src/server.js"]
