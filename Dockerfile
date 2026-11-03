# BatoReads — runs on any Docker host (Fly.io, Cloud Run, Railway, a VPS…).
# The SQLite database lives on the /data volume so it survives redeploys.
# On first boot the bundled database (owner + shelf + demo readers + likes +
# announcement) is copied onto the volume, so the site comes up fully seeded.
FROM node:20-alpine

WORKDIR /app

# Install dependencies first (layer cache)
COPY package.json ./
RUN npm install

# App + build (DOCKER_BUILD skips the "standalone" output — we serve with next start)
COPY . .
ENV DOCKER_BUILD=1
RUN npx prisma generate && npx next build

ENV NODE_ENV=production
ENV DATABASE_URL=file:/data/custom.db
# AUTH_SECRET must be passed at runtime: -e AUTH_SECRET="$(openssl rand -hex 32)"
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

EXPOSE 3000
VOLUME /data

# First boot: bring the bundled db to the volume (if the volume is empty),
# make sure the schema is in sync, then serve.
CMD ["sh", "-c", "[ -f /data/custom.db ] || cp db/custom.db /data/custom.db; npx prisma db push --skip-generate && npx next start -H 0.0.0.0 -p 3000"]
