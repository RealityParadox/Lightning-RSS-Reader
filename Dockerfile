FROM node:22-alpine

WORKDIR /app
COPY server/server.js ./
COPY index.html sw.js app.webmanifest icon-192.png icon-512.png ./www/
COPY fonts ./www/fonts/
# release number in the version badge (set by the GitHub workflow): "1.2.0" on a release tag, "1.2.0+" after it,
# which becomes "v1.2.0+NN" with NN the build number from index.html. Without it (local builds), the badge stays "vNN"
ARG VERSION=
RUN if [ -n "$VERSION" ]; then \
      V="$VERSION"; case "$V" in *+) V="$V\\1";; esac; \
      sed -i "s#<small id=\"ver\">v\([0-9]*\)</small>#<small id=\"ver\" title=\"Build \\1\">v$V</small>#" www/index.html; \
    fi
RUN mkdir -p /data && chown node:node /data

ENV PORT=3000 DATA_DIR=/data NODE_ENV=production
USER node
EXPOSE 3000
VOLUME /data
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/healthz >/dev/null || exit 1
CMD ["node", "server.js"]
