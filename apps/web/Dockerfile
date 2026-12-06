# Builds the app and serves it with `vite preview`, which also runs the /api/* proxies.
# Build from the repo root: docker build -f apps/web/Dockerfile .
FROM node:24-slim

ENV CI=true COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# Codex uses the system trust store. Give the slim image the same public roots Node uses.
RUN mkdir -p /etc/ssl/certs && node -p 'require("node:tls").rootCertificates.join("\n")' > /etc/ssl/certs/ca-certificates.crt
RUN corepack enable && npm install --global @openai/codex@0.174.0 && codex --version
# Keep the subscription login on the existing private library volume across pod restarts.
ENV CODEX_HOME=/app/library/.codex
# Takes the sound out of a post's video for transcription (vite.transcribe.ts). One static binary
# of 140 MB; Debian's ffmpeg package would add 480 MB.
COPY --from=mwader/static-ffmpeg:8.0 /ffmpeg /usr/local/bin/ffmpeg
WORKDIR /app
RUN chown node:node /app
RUN mkdir /app/preparations && chown node:node /app/preparations
RUN mkdir /app/library && chown node:node /app/library
USER node

COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
# pnpm-workspace.yaml names these, so the install fails without them.
COPY --chown=node:node patches patches/
COPY --chown=node:node apps/web/package.json apps/web/
COPY --chown=node:node packages/practice/package.json packages/practice/
COPY --chown=node:node packages/tokens/package.json packages/tokens/
COPY --chown=node:node packages/ui/package.json packages/ui/
RUN pnpm install --frozen-lockfile --filter @readaloud/web...

COPY --chown=node:node . .

ARG VITE_API_BASE=/api/vs
ARG VITE_TTS_PROVIDER=openai
ARG VITE_DEFAULT_ENGINE=kittentts
ARG VITE_OPENAI_BASE=
ARG VITE_OPENAI_TTS_MODEL=gpt-4o-mini-tts
ARG VITE_PATOIS_MODEL=gpt-4.1-mini
ARG VITE_VISUAL_MODEL=muse-spark-1.3-contributor
ARG VITE_FISH_BASE=
ARG VITE_FISH_TTS_MODEL=s2.1-pro
ARG VITE_PHONON_BASE=
ARG VITE_PHONON_TTS_MODEL=gradium/phonon-31m-en
RUN pnpm --filter @readaloud/web build
# The web server prepares Phonon audio with the model the bundle was built for.
ENV VITE_PHONON_TTS_MODEL=$VITE_PHONON_TTS_MODEL

WORKDIR /app/apps/web
EXPOSE 4173
CMD ["sh", "-c", "mkdir -p -m 700 \"$CODEX_HOME\" && exec node_modules/.bin/vite preview --host 0.0.0.0 --port 4173 --strictPort"]
