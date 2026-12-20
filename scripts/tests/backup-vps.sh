#!/usr/bin/env bash
# Teste offline: docker e curl só manipulam dados fictícios.
set -euo pipefail
script="$(dirname "$0")/../vps/backup-db.sh"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export PATH="$tmp:$PATH" calls="$tmp/calls" SUPABASE_URL=https://unused.invalid
export SUPABASE_BUCKET=finance-backups SUPABASE_SERVICE_ROLE_KEY=fake
cat > "$tmp/docker" <<'EOF'
#!/bin/bash
echo dump >> "$calls"
printf PGDMP
exit "${dump_status:-0}"
EOF
cat > "$tmp/curl" <<'EOF'
#!/bin/bash
case "${!#}" in
  */finance-in-progress.partial)
    [[ $(cat) == PGDMP ]] || exit 1
    exit "${upload_status:-0}";;
  */move) echo move >> "$calls";;
  */list/*) jq -nc '[range(4;0;-1) | {id:.,name:"finance-2020010\(.)T030000001Z.dump"}]';;
  */finance-20200101T030000001Z.dump) echo prune >> "$calls";;
  *) exit 2;;
esac
EOF
chmod +x "$tmp/docker" "$tmp/curl"
bash "$script" "$tmp/success"
bash "$script" "$tmp/success"
[[ $(cat "$calls") == $'dump\nmove\nprune' ]]
for failure in dump_status upload_status; do
  : > "$calls"
  if env "$failure=1" bash "$script" "$tmp/$failure"; then exit 1; fi
  bash "$script" "$tmp/$failure"
  [[ $(cat "$calls") == dump ]]
done
