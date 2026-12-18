#!/bin/sh
# The prefix script's decisions that do not talk to AWS.
set -eu

script=$(CDPATH= cd -- "$(dirname "$0")" && pwd)/preview-prefix.sh

assert() {
  if [ "$1" != "$2" ]; then
    echo "expected [$2] got [$1]" >&2
    exit 1
  fi
}

assert "$(sh "$script" --extract 'feat(citizen-portal): upload the export (#1176) AB#44811')" "1176"
assert "$(sh "$script" --extract 'Merge pull request #9 from ogcio/feat')" "9"
assert "$(sh "$script" --extract 'fix: keep the bucket unversioned AB#44811')" ""

today=$(date -u +%Y-%m-%d)
assert "$(sh "$script" --stale "$today" 14)" "no"
assert "$(sh "$script" --stale "2020-01-01" 14)" "yes"
assert "$(sh "$script" --stale "not-a-date" 14)" "yes"

# Stub aws and curl to test pagination, orphan S3 cleanup, GitHub PR state checks, and idempotent delete.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"

cat >"$tmp/bin/aws" <<'EOF'
#!/bin/sh
set -eu
echo "$*" >>"$MOCK_LOG"
case "$1 $2" in
  "cloudfront-keyvaluestore list-keys")
    if printf '%s\n' "$*" | grep -q -- '--next-token page2'; then
      printf '%s\n' '{"Items":[{"Key":"pr-99","Value":"2020-01-01"},{"Key":"pr-11","Value":"'"$TODAY"'"},{"Key":"pr-15","Value":"2020-01-01"},{"Key":"lea","Value":"2020-01-01"}]}'
    else
      printf '%s\n' '{"NextToken":"page2","Items":[{"Key":"pr-10","Value":"'"$TODAY"'"},{"Key":"pr-14","Value":"'"$TODAY"'"},{"Key":"main","Value":"'"$TODAY"'"}]}'
    fi
    ;;
  "cloudfront-keyvaluestore describe-key-value-store")
    printf '%s\n' 'etag-1'
    ;;
  "cloudfront-keyvaluestore delete-key")
    if [ "${MOCK_DELETE_NOT_FOUND:-}" = "1" ]; then
      echo "An error occurred (ResourceNotFoundException) when calling the DeleteKey operation: Key not found" >&2
      exit 254
    fi
    ;;
  "s3api list-objects-v2")
    if printf '%s\n' "$*" | grep -q -- '--continuation-token s3page2'; then
      printf '%s\n' '{"IsTruncated":false,"CommonPrefixes":[{"Prefix":"pr-13/"},{"Prefix":"pr-not-digits/"}]}'
    else
      printf '%s\n' '{"IsTruncated":true,"NextContinuationToken":"s3page2","CommonPrefixes":[{"Prefix":"pr-10/"},{"Prefix":"pr-12/"}]}'
    fi
    ;;
  "s3 rm")
    ;;
esac
EOF
chmod +x "$tmp/bin/aws"

cat >"$tmp/bin/curl" <<'EOF'
#!/bin/sh
set -eu
url=""
for arg in "$@"; do url=$arg; done
pr=${url##*/}
case "$pr" in
  10|13|99) printf '%s\n200\n' '{"state":"closed"}' ;;
  11|12)    printf '%s\n200\n' '{"state":"open"}' ;;
  14|15)    printf '%s\n500\n' '{"message":"server error"}' ;;
  *)        printf '%s\n404\n' '{"message":"not found"}' ;;
esac
EOF
chmod +x "$tmp/bin/curl"

export TODAY="$today"
export MOCK_LOG="$tmp/aws.log"

# 1. sweep paginates across pages: pr-99 and pr-15 on page 2 are stale; pr-10/pr-14/pr-11 are fresh.
: >"$MOCK_LOG"
PATH="$tmp/bin:$PATH" sh "$script" sweep arn:aws:cloudfront::123:key-value-store/abc test-bucket
for deleted in pr-99 pr-15; do
  grep -q "delete-key .*--key $deleted " "$MOCK_LOG" || { echo "sweep missed $deleted" >&2; exit 1; }
  grep -q "s3 rm s3://test-bucket/$deleted " "$MOCK_LOG" || { echo "sweep missed s3 $deleted" >&2; exit 1; }
done
# main and lea are published by the pipeline, not by a pull request: they never expire.
for kept in pr-10 pr-11 pr-14 main lea; do
  if grep -qE "delete-key .*--key $kept |s3 rm s3://test-bucket/$kept " "$MOCK_LOG"; then
    echo "sweep should have kept $kept" >&2
    exit 1
  fi
done

# 2. reconcile checks both KVS (paginated) and S3 (paginated):
#    - deletes closed PRs even if created today (pr-10) or only in S3 (pr-13)
#    - deletes stale KVS entries on GitHub API errors (pr-15)
#    - keeps open PRs in KVS+S3 (pr-11), open PRs in S3-only mid-upload (pr-12), and fresh API-error PRs (pr-14)
: >"$MOCK_LOG"
PATH="$tmp/bin:$PATH" GITHUB_TOKEN=test-token sh "$script" reconcile arn:aws:cloudfront::123:key-value-store/abc test-bucket ogcio/govie-services-messaging
for deleted in pr-10 pr-13 pr-15; do
  grep -q "s3 rm s3://test-bucket/$deleted " "$MOCK_LOG" || { echo "reconcile missed s3 $deleted" >&2; exit 1; }
done
grep -q "delete-key .*--key pr-10 " "$MOCK_LOG" || { echo "reconcile missed kvs pr-10" >&2; exit 1; }
grep -q "delete-key .*--key pr-15 " "$MOCK_LOG" || { echo "reconcile missed kvs pr-15" >&2; exit 1; }
for kept in pr-11 pr-12 pr-14 main pr-not-digits lea; do
  if grep -qE "delete-key .*--key $kept |s3 rm s3://test-bucket/$kept " "$MOCK_LOG"; then
    echo "reconcile should have kept $kept" >&2
    exit 1
  fi
done

# 3. delete succeeds idempotently on ResourceNotFoundException and still deletes S3 prefix.
: >"$MOCK_LOG"
MOCK_DELETE_NOT_FOUND=1 PATH="$tmp/bin:$PATH" sh "$script" delete arn:aws:cloudfront::123:key-value-store/abc 77 test-bucket
grep -q "s3 rm s3://test-bucket/pr-77 " "$MOCK_LOG" || { echo "delete did not remove s3 prefix after missing kvs key" >&2; exit 1; }

# 4. merged deletes the PR from SOURCE_MESSAGE and is a no-op without a PR reference.
: >"$MOCK_LOG"
PATH="$tmp/bin:$PATH" SOURCE_MESSAGE="feat(citizen-portal): preview (#10) AB#48401" sh "$script" merged arn:aws:cloudfront::123:key-value-store/abc test-bucket
grep -q "delete-key .*--key pr-10 " "$MOCK_LOG" || { echo "merged missed kvs pr-10" >&2; exit 1; }
grep -q "s3 rm s3://test-bucket/pr-10 " "$MOCK_LOG" || { echo "merged missed s3 pr-10" >&2; exit 1; }

: >"$MOCK_LOG"
PATH="$tmp/bin:$PATH" SOURCE_MESSAGE="chore: direct commit" sh "$script" merged arn:aws:cloudfront::123:key-value-store/abc test-bucket
[ ! -s "$MOCK_LOG" ] || { echo "merged without PR reference should be a no-op" >&2; exit 1; }

# 5. reconcile without GITHUB_TOKEN falls back to stale KVS deletion and keeps S3-only prefixes.
: >"$MOCK_LOG"
PATH="$tmp/bin:$PATH" GITHUB_TOKEN="" sh "$script" reconcile arn:aws:cloudfront::123:key-value-store/abc test-bucket ogcio/govie-services-messaging
for deleted in pr-99 pr-15; do
  grep -q "delete-key .*--key $deleted " "$MOCK_LOG" || { echo "reconcile without token missed stale $deleted" >&2; exit 1; }
done
for kept in pr-10 pr-11 pr-12 pr-13 pr-14 main lea; do
  if grep -q "s3 rm s3://test-bucket/$kept " "$MOCK_LOG"; then
    echo "reconcile without token should have kept $kept" >&2
    exit 1
  fi
done
for kept in main lea; do
  if grep -q "delete-key .*--key $kept " "$MOCK_LOG"; then
    echo "reconcile without token should have kept $kept" >&2
    exit 1
  fi
done

# 6. put registers a pull request as pr-<id>, or the main export by name, and refuses anything else.
: >"$MOCK_LOG"
PATH="$tmp/bin:$PATH" sh "$script" put arn:aws:cloudfront::123:key-value-store/abc 42
PATH="$tmp/bin:$PATH" sh "$script" put arn:aws:cloudfront::123:key-value-store/abc main
grep -q "put-key .*--key pr-42 " "$MOCK_LOG" || { echo "put missed pr-42" >&2; exit 1; }
grep -q "put-key .*--key main " "$MOCK_LOG" || { echo "put missed main" >&2; exit 1; }
for refused in pr-42 lea foo ../main ""; do
  : >"$MOCK_LOG"
  if PATH="$tmp/bin:$PATH" sh "$script" put arn:aws:cloudfront::123:key-value-store/abc "$refused" 2>/dev/null; then
    echo "put accepted [$refused]" >&2
    exit 1
  fi
  [ ! -s "$MOCK_LOG" ] || { echo "put [$refused] called aws" >&2; exit 1; }
done

echo ok
