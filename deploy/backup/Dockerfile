# The backup image: restic (encrypted, deduplicated snapshots), rclone (copies a bucket over S3)
# and PostgreSQL's own client tools, with the two scripts of this directory.
#
# ASSEMBLED FROM PINNED IMAGES; only git is a package, from the base image's own Alpine: restic and rclone are single static
# binaries, copied from their vendors' images. pg_dump must be at least as new as the servers it
# dumps (Umami's PostgreSQL and the LLM appliance's, both 16), so the base is PostgreSQL's image;
# raise it together with theirs.
FROM restic/restic:0.18.1@sha256:39d9072fb5651c80d75c7a811612eb60b4c06b32ffe87c2e9f3c7222e1797e76 AS restic
FROM rclone/rclone:1.71.2@sha256:3103526c506266a9ecdf064efe99bf3677d92ef6407af124d8c56b4f49cbaa51 AS rclone

FROM postgres:16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93
RUN apk add --no-cache git
COPY --from=restic /usr/bin/restic /usr/local/bin/restic
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
COPY lib.sh history.sh repos.sh backup.sh restore.sh /usr/local/lib/backup/
RUN chmod 755 /usr/local/lib/backup/*.sh \
  && ln -s /usr/local/lib/backup/backup.sh /usr/local/bin/backup \
  && ln -s /usr/local/lib/backup/restore.sh /usr/local/bin/restore
ENTRYPOINT ["backup"]
CMD ["daemon"]
