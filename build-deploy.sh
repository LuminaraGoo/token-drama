#!/usr/bin/env bash
# Builds deploy/public = Luminara's main site (already built dist) + /drama.
# Deploy from this folder so Cloudflare picks up ./functions:
#   npx wrangler pages deploy deploy/public --project-name luminarago --branch main
set -euo pipefail
SITE_DIST="${SITE_DIST:-/c/Users/alexv/Desktop/site_lumi/new/site_lumi/luminara-site/dist}"
rm -rf deploy && mkdir -p deploy/public
cp -r "$SITE_DIST"/. deploy/public/
cp -r site/drama deploy/public/drama
echo "built deploy/public ($(du -sh deploy/public | cut -f1))"
