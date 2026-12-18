#!/bin/sh
# The upload script's prefix check and aws calls, against a stubbed aws.
set -eu

script=$(CDPATH= cd -- "$(dirname "$0")" && pwd)/sync-static-export.sh

assert() {
  if [ "$1" != "$2" ]; then
    printf 'expected [%s] got [%s]\n' "$2" "$1" >&2
    exit 1
  fi
}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/out/_next/static/chunks"
echo page >"$tmp/out/index.html"
echo js >"$tmp/out/_next/static/chunks/main.js"

cat >"$tmp/bin/aws" <<'EOF'
#!/bin/sh
echo "$1 $2 ${4:-} $5 $6" >>"$MOCK_LOG"
EOF
chmod +x "$tmp/bin/aws"
export PATH="$tmp/bin:$PATH" MOCK_LOG="$tmp/aws.log"

for prefix in foo pr-x main/../lea; do
  if sh "$script" "$tmp/out" bucket "$prefix" 2>/dev/null; then
    echo "accepted prefix $prefix" >&2
    exit 1
  fi
done
assert "$(cat "$MOCK_LOG" 2>/dev/null)" ""

for prefix in main lea pr-12; do
  : >"$MOCK_LOG"
  sh "$script" "$tmp/out" bucket "$prefix"
  # Header groups are copied, not synced: sync skips files the no-cache upload just wrote.
  assert "$(cat "$MOCK_LOG")" "s3 sync s3://bucket/$prefix --delete --only-show-errors
s3 cp s3://bucket/$prefix --recursive --only-show-errors
s3 cp s3://bucket/$prefix --recursive --only-show-errors"
done

echo ok
