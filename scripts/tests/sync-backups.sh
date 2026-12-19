#!/usr/bin/env bash
set -euo pipefail
script="$(dirname "$0")/../sync-backups.sh"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export PATH="$tmp:$PATH" FINANCE_BACKUP_CONFIG="$tmp/config.env" FINANCE_BACKUP_DIR="$tmp/backups"
cat > "$FINANCE_BACKUP_CONFIG" <<'EOF'
SUPABASE_URL=https://unused.invalid
SUPABASE_BUCKET=finance-backups
SUPABASE_SERVICE_ROLE_KEY=fake
EOF
cat > "$tmp/curl" <<'EOF'
#!/bin/bash
case "${!#}" in
  */list/*) jq -nc --argjson count "${remote_count:-3}" \
    '[range(3;3-$count;-1) | {id:.,name:"finance-2020010\(.)T030000001Z.dump",metadata:{size:5}}]';;
  *.dump) printf PGDMP; exit "${download_status:-0}";;
  *) exit 2;;
esac
EOF
printf '#!/bin/bash\nexit 99\n' > "$tmp/python3"
chmod +x "$tmp/curl" "$tmp/python3"
mkdir "$FINANCE_BACKUP_DIR"
old="$FINANCE_BACKUP_DIR/finance-20190101T030000001Z.dump"
printf PGDMP > "$old"
if download_status=1 bash "$script"; then exit 1; fi
[[ -f $old ]]
bash "$script"
[[ ! -e $old ]]
download_status=1 bash "$script"
newest="$FINANCE_BACKUP_DIR/finance-20200103T030000001Z.dump"
printf wrong > "$newest"
remote_count=1 bash "$script"
[[ $(<"$newest") == PGDMP ]]
files=("$FINANCE_BACKUP_DIR"/*.dump)
[[ ${#files[@]} == 3 ]]
