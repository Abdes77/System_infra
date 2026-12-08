# The production PDF renderer: Gotenberg, printing the HTML of packages/server/src/adapters/pdf.ts
# (docs/design/part-10.md sections 2.10, 2.11 and 4.1).
#
# Built and run by the owner as a private service with no public address and no outbound network
# (docs/design/part-10.md section 8); the worker reaches it at PDF_RENDERER_URL with
# PDF_RENDERER_AUTH. Check the tag and every flag below against the Gotenberg documentation of
# the pinned version before building (https://gotenberg.dev/docs/8.x/configuration).
#
# Pinned to the newest 8.x release: Gotenberg 9 moved `pdfa` and `embeds` into `stages`, and the
# adapter sends the Gotenberg 8 form.
#
# Basic authentication reads GOTENBERG_API_BASIC_AUTH_USERNAME and
# GOTENBERG_API_BASIC_AUTH_PASSWORD from the container's environment at run time; they are never
# written in this file.
#
#   docker build -t erp-pdf-renderer tools/print
FROM gotenberg/gotenberg:8.40.0

# The fonts of the documents (Noto Sans and Noto Sans Arabic), installed as root.
USER root
RUN apt-get update \
  && apt-get install -y --no-install-recommends fonts-noto-core \
  && rm -rf /var/lib/apt/lists/*
# Back to the image's own user (gotenberg, UID 1001).
USER gotenberg

# Scripts off; only Gotenberg's own temporary files may load; any other request goes to a proxy
# that does not exist (the same dead proxy as tools/print/renderer.mjs); no downloads, no
# webhooks, no LibreOffice routes; 30 seconds per request; basic authentication on.
CMD ["gotenberg", \
  "--chromium-disable-javascript=true", \
  "--chromium-allow-list=^file:///tmp/.*", \
  "--chromium-proxy-server=http://127.0.0.1:9", \
  "--api-timeout=30s", \
  "--api-disable-download-from=true", \
  "--webhook-disable=true", \
  "--libreoffice-disable-routes=true", \
  "--api-enable-basic-auth=true"]
