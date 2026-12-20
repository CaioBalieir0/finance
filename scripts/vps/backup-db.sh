#!/usr/bin/env bash
set -euo pipefail
umask 077
state=${1:?Informe o diretório de estado}
bucket=${SUPABASE_BUCKET:?}
base="${SUPABASE_URL%/}/storage/v1/object"
: "${SUPABASE_SERVICE_ROLE_KEY:?}"
[[ $bucket =~ ^[a-zA-Z0-9_-]+$ ]] || exit 1

request() {
  curl --disable --silent --show-error --fail --proto '=https' --connect-timeout 20 \
    --location --max-redirs 0 --header @<(printf 'apikey: %s\nAuthorization: Bearer %s\n' \
      "$SUPABASE_SERVICE_ROLE_KEY" "$SUPABASE_SERVICE_ROLE_KEY") "$@"
}

mkdir -p "$state"
exec 9>"$state/.finance-backup.lock"
flock 9
day=$(TZ=America/Sao_Paulo date +%F)
if [[ -f $state/last-attempt && $(<"$state/last-attempt") == "$day" ]]; then
  echo "Tentativa diária já registrada: $day"
  exit 0
fi
printf '%s\n' "$day" > "$state/last-attempt.tmp"
mv "$state/last-attempt.tmp" "$state/last-attempt"

name=$(date -u +finance-%Y%m%dT%H%M%S%3NZ.dump)
staging=finance-in-progress.partial
# --upload-file - transmite stdin; --data-binary @- pode armazená-lo em memória.
if ! docker compose --env-file .env -f docker-compose.deploy.yml exec -T postgres sh -ec \
  'exec pg_dump -Fc -Z 1 -p "$(sed -n "4p" "$PGDATA/postmaster.pid")" -U "$POSTGRES_USER" -d "$POSTGRES_DB"' |
  request -X POST --upload-file - -H 'Content-Type: application/octet-stream' \
    -H 'x-upsert: true' "$base/$bucket/$staging" >/dev/null; then
  echo "Falha no pg_dump ou no upload; backup não publicado." >&2
  exit 1
fi

# pipefail impede a publicação mesmo se apenas o produtor falhar.
move=$(jq -nc --arg bucket "$bucket" --arg src "$staging" --arg dst "$name" \
  '{bucketId:$bucket,sourceKey:$src,destinationKey:$dst}')
request -H 'Content-Type: application/json' --data "$move" "$base/move" >/dev/null

# Não exclua nada enquanto ainda estiver paginando a listagem.
offset=0
files=()
while :; do
  query=$(jq -nc --argjson offset "$offset" \
    '{prefix:"",limit:100,offset:$offset,sortBy:{column:"name",order:"desc"}}')
  page=$(request -H 'Content-Type: application/json' --data "$query" "$base/list/$bucket")
  count=$(jq -er 'if type == "array" then length else error("listagem inválida") end' <<< "$page")
  matches=$(jq -r '.[] | select(.id and (.name | test("^finance-[0-9]{8}T[0-9]{9}Z\\.dump\\z"))) | .name' <<< "$page")
  if [[ -n $matches ]]; then
    mapfile -t -O "${#files[@]}" files <<< "$matches"
  fi
  (( count == 100 )) || break
  offset=$((offset + count))
done
for old in "${files[@]:3}"; do
  request -X DELETE "$base/$bucket/$old" >/dev/null
done
echo "Backup publicado: $name"
