#!/bin/sh
# Register, reconcile, or remove citizen-portal preview prefixes.
# The key value store is what the viewer-request function checks; the bucket
# prefix is the export itself. A closed or merged pull request is removed when
# the cleanup pipeline runs or on the next dev build. A preview whose GitHub
# state cannot be fetched is removed once its KVS entry is older than STALE_DAYS.
# Only pr-<id> keys are cleaned up: main, the uat export without LEA, stays until removed by hand.
set -eu

STALE_DAYS=14
DEFAULT_REPO=ogcio/govie-services-messaging
region=us-east-1

tmp_files=""
cleanup_tmp() {
  for f in $tmp_files; do
    rm -f "$f"
  done
}
trap cleanup_tmp EXIT

make_tmp() {
  f=$(mktemp)
  tmp_files="$tmp_files $f"
  printf '%s' "$f"
}

epoch_of() {
  date -u -d "$1" +%s 2>/dev/null || date -u -j -f "%Y-%m-%d" "$1" +%s 2>/dev/null
}

extract_merged_pr() {
  printf '%s\n' "$1" | sed -n \
    -e 's/.*Merge pull request #\([0-9][0-9]*\).*/\1/p' \
    -e 's/.*(#\([0-9][0-9]*\)).*/\1/p' | head -n 1
}

is_stale() {
  then=$(epoch_of "$1") || return 0
  now=$(date -u +%s)
  [ $((now - then)) -gt $(($2 * 86400)) ]
}

kvs() {
  aws cloudfront-keyvaluestore "$@" --region "$region"
}

etag() {
  kvs describe-key-value-store --kvs-arn "$1" --query ETag --output text
}

put_key() {
  arn=$1
  key=$2
  n=0
  while [ "$n" -lt 5 ]; do
    if kvs put-key --kvs-arn "$arn" --key "$key" --value "$(date -u +%Y-%m-%d)" --if-match "$(etag "$arn")"; then
      return 0
    fi
    n=$((n + 1))
  done
  return 1
}

delete_key() {
  arn=$1
  key=$2
  err=$(make_tmp)
  n=0
  while [ "$n" -lt 5 ]; do
    if kvs delete-key --kvs-arn "$arn" --key "$key" --if-match "$(etag "$arn")" 2>"$err"; then
      return 0
    fi
    if grep -qiE 'not found|ResourceNotFoundException' "$err"; then
      return 0
    fi
    n=$((n + 1))
  done
  cat "$err" >&2
  return 1
}

delete_s3_prefix() {
  bucket=$1
  pr=$2
  aws s3 rm "s3://$bucket/pr-$pr" --recursive --only-show-errors
}

delete_prefix() {
  arn=$1
  pr=$2
  bucket=$3
  case $pr in
    ''|*[!0-9]*) echo "pull request number must be digits" >&2; return 1 ;;
  esac
  delete_key "$arn" "pr-$pr"
  delete_s3_prefix "$bucket" "$pr"
}

list_kvs_keys() {
  arn=$1
  token=""
  while :; do
    if [ -n "$token" ]; then
      page=$(kvs list-keys --kvs-arn "$arn" --max-results 50 --next-token "$token" --output json)
    else
      page=$(kvs list-keys --kvs-arn "$arn" --max-results 50 --output json)
    fi
    printf '%s' "$page" | python3 -c '
import json, sys
for item in json.load(sys.stdin).get("Items") or []:
    print(item["Key"] + "\t" + item["Value"])
'
    token=$(printf '%s' "$page" | python3 -c 'import json, sys; print(json.load(sys.stdin).get("NextToken") or "")')
    [ -n "$token" ] || break
  done
}

list_s3_pr_prefixes() {
  bucket=$1
  token=""
  while :; do
    if [ -n "$token" ]; then
      page=$(aws s3api list-objects-v2 --bucket "$bucket" --prefix pr- --delimiter / --continuation-token "$token" --output json)
    else
      page=$(aws s3api list-objects-v2 --bucket "$bucket" --prefix pr- --delimiter / --output json)
    fi
    printf '%s' "$page" | python3 -c '
import json, sys
for entry in json.load(sys.stdin).get("CommonPrefixes") or []:
    prefix = entry.get("Prefix", "").rstrip("/")
    if prefix.startswith("pr-") and prefix[3:].isdigit():
        print(prefix)
'
    token=$(printf '%s' "$page" | python3 -c '
import json, sys
data = json.load(sys.stdin)
print(data.get("NextContinuationToken") or "" if data.get("IsTruncated") else "")
')
    [ -n "$token" ] || break
  done
}

github_pr_state() {
  repo=$1
  pr=$2
  if [ -z "${GITHUB_TOKEN:-}" ]; then
    echo "unknown"
    return 0
  fi
  resp=$(curl -sS -w '\n%{http_code}' \
    -H "Authorization: Bearer $GITHUB_TOKEN" \
    -H "Accept: application/vnd.github+json" \
    -H "X-GitHub-Api-Version: 2022-11-28" \
    "https://api.github.com/repos/$repo/pulls/$pr" 2>/dev/null) || {
    echo "unknown"
    return 0
  }
  code=$(printf '%s\n' "$resp" | sed -n '$p')
  body=$(printf '%s\n' "$resp" | sed '$d')
  if [ "$code" != "200" ]; then
    echo "unknown"
    return 0
  fi
  printf '%s' "$body" | python3 -c 'import json, sys; print(json.load(sys.stdin).get("state") or "unknown")' 2>/dev/null || echo "unknown"
}

sweep_kvs() {
  arn=$1
  bucket=$2
  tmp=$(make_tmp)
  list_kvs_keys "$arn" >"$tmp"
  while IFS=$(printf '\t') read -r key value; do
    case $key in
      pr-[0-9]*) ;;
      *) continue ;;
    esac
    pr=${key#pr-}
    case $pr in
      ''|*[!0-9]*) continue ;;
    esac
    if is_stale "$value" "$STALE_DAYS"; then
      delete_prefix "$arn" "$pr" "$bucket" </dev/null
    fi
  done <"$tmp"
}

reconcile_previews() {
  arn=$1
  bucket=$2
  repo=$3
  tmp_kvs=$(make_tmp)
  tmp_s3=$(make_tmp)
  seen=$(make_tmp)

  list_kvs_keys "$arn" >"$tmp_kvs"
  while IFS=$(printf '\t') read -r key value; do
    case $key in
      pr-[0-9]*) ;;
      *) continue ;;
    esac
    pr=${key#pr-}
    case $pr in
      ''|*[!0-9]*) continue ;;
    esac
    printf '%s\n' "$key" >>"$seen"
    state=$(github_pr_state "$repo" "$pr")
    case $state in
      closed)
        delete_prefix "$arn" "$pr" "$bucket" </dev/null
        ;;
      open)
        ;;
      *)
        if is_stale "$value" "$STALE_DAYS"; then
          delete_prefix "$arn" "$pr" "$bucket" </dev/null
        fi
        ;;
    esac
  done <"$tmp_kvs"

  list_s3_pr_prefixes "$bucket" >"$tmp_s3"
  while IFS= read -r prefix; do
    [ -n "$prefix" ] || continue
    if grep -qx "$prefix" "$seen"; then
      continue
    fi
    pr=${prefix#pr-}
    state=$(github_pr_state "$repo" "$pr")
    if [ "$state" = "closed" ]; then
      delete_s3_prefix "$bucket" "$pr" </dev/null
    fi
  done <"$tmp_s3"
}

case ${1:-} in
  --extract)
    extract_merged_pr "$2"
    ;;
  --stale)
    if is_stale "$2" "$3"; then echo yes; else echo no; fi
    ;;
  put)
    case $3 in
      main) put_key "$2" main ;;
      ''|*[!0-9]*) echo "put takes a pull request number or main" >&2; exit 1 ;;
      *) put_key "$2" "pr-$3" ;;
    esac
    ;;
  delete)
    delete_prefix "$2" "$3" "$4"
    ;;
  sweep)
    sweep_kvs "$2" "$3"
    ;;
  merged)
    pr=$(extract_merged_pr "${SOURCE_MESSAGE:-}")
    if [ -n "$pr" ]; then
      delete_prefix "$2" "$pr" "$3"
    fi
    ;;
  reconcile)
    reconcile_previews "$2" "$3" "${4:-${GITHUB_REPOSITORY:-$DEFAULT_REPO}}"
    ;;
  *)
    echo "usage: preview-prefix.sh put|delete|sweep|merged|reconcile ..." >&2
    exit 1
    ;;
esac
