#!/bin/sh
# Upload a citizen-portal static export. The bucket's default encryption applies.
# Groups come from static-export-cache-control.mjs, which mirrors the portal nginx.
set -eu

src=$1
bucket=$2
prefix=${3:-main}
staged=$(mktemp -d)
trap 'rm -rf "$staged"' EXIT

# --delete is scoped to this prefix. main is the live site, lea the citizen site with LEA,
# pr-<id> one preview.
if [ "$prefix" != main ] && [ "$prefix" != lea ] && ! printf '%s' "$prefix" | grep -Eq '^pr-[0-9]+$'; then
  echo "prefix must be main, lea or pr-<id>" >&2
  exit 1
fi

node "$(dirname "$0")/static-export-cache-control.mjs" "$src" "$staged"
aws s3 sync "$staged/all" "s3://$bucket/$prefix" --delete --only-show-errors \
  --cache-control "no-cache"
# cp, not sync: sync skips the files the no-cache upload above has just written.
aws s3 cp "$staged/immutable" "s3://$bucket/$prefix" --recursive --only-show-errors \
  --cache-control "public, max-age=31536000, immutable"
aws s3 cp "$staged/week" "s3://$bucket/$prefix" --recursive --only-show-errors \
  --cache-control "public, max-age=604800, stale-while-revalidate=86400"
