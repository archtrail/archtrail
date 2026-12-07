# archtrail with everything it renders with: Java and PlantUML (with Graphviz), and
# Chromium for Mermaid. Runs in any CI, whatever the project's language:
#   docker run --rm -v "$PWD:/work" -w /work ghcr.io/archtrail/archtrail build
#
# Built from the npm packages packed in this repository (scripts/package.mjs), so the
# image runs exactly what npm users install.

FROM node:24-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm build \
 && for p in core hub viewer cli; do (cd packages/$p && pnpm pack --pack-destination /packs); done \
 && mkdir /app && cd /app && echo '{"private":true}' > package.json \
 && npm install --omit=dev --no-audit --no-fund --no-save /packs/*.tgz

FROM node:24-bookworm-slim
ARG PLANTUML_VERSION=1.2024.8
ARG PLANTUML_SHA256=b88519d2f37c089a470ee7044ec011a72d130e70a61f7fcaa424179f1c1f4641
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      default-jre-headless graphviz chromium fonts-dejavu-core git ca-certificates curl \
 && curl -sSfL -o /opt/plantuml.jar \
      "https://github.com/plantuml/plantuml/releases/download/v${PLANTUML_VERSION}/plantuml-${PLANTUML_VERSION}.jar" \
 && echo "${PLANTUML_SHA256}  /opt/plantuml.jar" | sha256sum -c - \
 && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/* \
 # The workspace is mounted from the host and owned by another user; git must still read
 # its history for the per-diagram version history.
 && git config --system safe.directory '*'

COPY --from=build /app /opt/archtrail
ENV PLANTUML_JAR=/opt/plantuml.jar \
    ARCHTRAIL_BROWSER=/usr/bin/chromium
ENTRYPOINT ["node", "/opt/archtrail/node_modules/@archtrail/cli/dist/bin.js"]
CMD ["--help"]
