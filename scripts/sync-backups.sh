#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "${FINANCE_BACKUP_CONFIG:-$HOME/.config/finance-backup/config.env}"
directory="${FINANCE_BACKUP_DIR:-$here/../.backups}"
bucket=${SUPABASE_BUCKET:?}
base="${SUPABASE_URL%/}/storage/v1/object"
: "${SUPABASE_SERVICE_ROLE_KEY:?}"
[[ $bucket =~ ^[a-zA-Z0-9_-]+$ ]] || exit 1
pattern='^finance-[0-9]{8}T[0-9]{9}Z\.dump$'

request() {
  curl --disable --silent --show-error --fail --proto '=https' --connect-timeout 20 \
    --location --max-redirs 0 --header @<(printf 'apikey: %s\nAuthorization: Bearer %s\n' \
      "$SUPABASE_SERVICE_ROLE_KEY" "$SUPABASE_SERVICE_ROLE_KEY") "$@"
}

mkdir -p -- "$directory"
exec 9>"$directory/.finance-backup.lock"
flock 9
partial=
trap 'if [[ -n $partial ]]; then rm -f -- "$partial"; fi' EXIT

declare -A wanted=()
files=()
offset=0
while :; do
  query=$(jq -nc --argjson offset "$offset" \
    '{prefix:"",limit:100,offset:$offset,sortBy:{column:"name",order:"desc"}}')
  page=$(request -H 'Content-Type: application/json' --data "$query" "$base/list/$bucket")
  count=$(jq -er 'if type == "array" then length else error("listagem inválida") end' <<< "$page")
  matches=$(jq -r '.[] | select(.id and (.name | test("^finance-[0-9]{8}T[0-9]{9}Z\\.dump\\z"))) |
    [.name, (.metadata.size | tonumber)] | @tsv' <<< "$page")
  while IFS=$'\t' read -r name size; do
    [[ -n $name ]] || continue
    wanted["$name"]=$size
    files+=("$name")
    (( ${#files[@]} < 3 )) || break
  done <<< "$matches"
  (( ${#files[@]} < 3 && count == 100 )) || break
  offset=$((offset + count))
done
if (( ${#files[@]} == 0 )); then
  echo "Nenhum backup remoto encontrado; cópias locais preservadas." >&2
  exit 1
fi

valid() {
  [[ -f $1 && $(stat -c %s -- "$1") == "$2" && $(head -c 5 -- "$1") == PGDMP ]]
}

for name in "${files[@]}"; do
  dest="$directory/$name"
  valid "$dest" "${wanted[$name]}" && continue
  partial=$(mktemp -- "$directory/.download-XXXXXX")
  request "$base/$bucket/$name" > "$partial"
  if ! valid "$partial" "${wanted[$name]}"; then
    echo "Download incompleto ou dump inválido: $name" >&2
    exit 1
  fi
  mv -fT -- "$partial" "$dest"
  partial=
done

# Se o bucket tiver menos de três, preserve as cópias locais mais recentes que faltam nele.
export LC_ALL=C
shopt -s nullglob
local_files=("$directory"/finance-*.dump)
remaining=$((3 - ${#files[@]}))
for ((i=${#local_files[@]} - 1; i >= 0; i--)); do
  path=${local_files[i]}
  name=${path##*/}
  [[ -f $path && $name =~ $pattern && ! ${wanted[$name]+yes} ]] || continue
  if (( remaining > 0 )); then
    remaining=$((remaining - 1))
  else
    rm -- "$path"
  fi
done
printf 'Backups sincronizados: %s\n' "${files[*]}"
