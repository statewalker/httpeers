# The stacks' own files, as an image: what `deploy.sh deploy edge|umami|backup <sha>` takes them
# from. Never run; the files are copied out of it. An image, because the registry is what the
# server trusts: only this repository's workflows can write there, and the CI key can name a
# commit but send no file.
#
#   docker build -f deploy/server/Dockerfile deploy
FROM node:24-alpine AS environments
COPY env /env
RUN node /env/env.mjs caddyfiles --out /environments

FROM scratch
COPY docker-compose.yml /deploy/edge/
COPY --from=environments /environments /deploy/environments
COPY umami/compose.yml umami/backup.sh /deploy/umami/
COPY backup/compose.yml /deploy/backup/
CMD ["none"]
