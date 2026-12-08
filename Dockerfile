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
# 1.2025.10, not 1.2026.x: from 1.2026.0 the ALLOWLIST security profile lets `!include ../x`
# read files outside plantuml.allowlist.path (packages/viewer/test/plantuml.test.ts checks it).
ARG PLANTUML_VERSION=1.2025.10
ARG PLANTUML_SHA256=4a01ea09b317180fb8e7eef712dfdca725409d2ee1919e4b5adfe9d8362b6fe5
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
# Any user may run the image (pre-commit runs it as the caller's uid, with no home):
# Chromium needs a writable home and, without user namespaces, no sandbox.
ENV PLANTUML_JAR=/opt/plantuml.jar \
    ARCHTRAIL_BROWSER=/usr/bin/chromium \
    ARCHTRAIL_BROWSER_NO_SANDBOX=1 \
    HOME=/tmp \
    # `archtrail` on the PATH, for CI systems that run a script in the image (GitLab CI).
    PATH=/opt/archtrail/node_modules/.bin:$PATH
ENTRYPOINT ["node", "/opt/archtrail/node_modules/@archtrail/cli/dist/bin.js"]
CMD ["--help"]
