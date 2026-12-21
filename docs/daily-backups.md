# Daily Finance backups

PostgreSQL stays on the VPS. The timer streams a lightly compressed `pg_dump` without writing the dump to disk. The service writes only a date marker and a lock file. The private `finance-backups` bucket keeps the three most recently published dumps. Older files named `finance-YYYYMMDDTHHMMSSmmmZ.dump` follow the same retention policy.

## Manual VPS setup

As the user who runs the production Compose stack, install **only** these three files on the VPS:

| Repository source                   | VPS destination                                 |
| ----------------------------------- | ----------------------------------------------- |
| `scripts/vps/backup-db.sh`          | `~/.app/finance/backup-db.sh`                   |
| `deploy/vps/finance-backup.service` | `~/.config/systemd/user/finance-backup.service` |
| `deploy/vps/finance-backup.timer`   | `~/.config/systemd/user/finance-backup.timer`   |

The VPS needs Bash, `curl`, `jq`, `flock` (util-linux), GNU coreutils, `systemd --user`, `tzdata`, and Docker Compose. The PostgreSQL container already includes `pg_dump`. The service uses the existing `.env` and `docker-compose.deploy.yml` in `~/.app/finance`.

Before enabling the timer, create `~/.config/finance-backup/config.env` on the VPS with mode `600`. Set `SUPABASE_URL`, `SUPABASE_BUCKET=finance-backups`, and `SUPABASE_SERVICE_ROLE_KEY` (a JWT compatible with the Storage API). Keep these values out of Git. The VPS user needs permission to publish, move, list, and delete objects in the bucket.

To run the timer without an active login session:

```bash
loginctl enable-linger "$(id -un)"
systemctl --user daemon-reload
systemctl --user enable --now finance-backup.timer
systemctl --user list-timers finance-backup.timer
```

If the machine is off at 03:00 São Paulo time, the persistent timer catches up when the machine comes back online. To run the first backup early, use `systemctl --user start finance-backup.service`. This **uses the day's attempt**, even if it fails. Check the logs with `journalctl --user -u finance-backup.service`. Enable the timer rather than the service itself.

The temporary object `finance-in-progress.partial` is never synchronized. If a transfer is interrupted, the temporary object may remain in the bucket and will be overwritten on the next attempt. Old backups are deleted only after the new one is published. If cleanup fails, the bucket may contain more than three backups until the next successful cleanup.

## Sync backups to a local Linux machine

Local sync needs Bash, `curl`, `jq`, `flock` (util-linux), and GNU coreutils. Set up `~/.config/finance-backup/config.env` on the local machine with mode `600`, pointing to the same Supabase project and bucket. Confirm the name of the first published backup in the VPS journal. From the local repository root, run `./scripts/sync-backups.sh` and check that the same filename appears in `.backups/`.

On distributions that use systemd, install the user service from the repository root. The instance name encodes the checkout path, so the unit works wherever you cloned the repository:

```bash
unit=$(systemd-escape --path --template=finance-backup@.service "$(pwd -P)")
install -Dm644 deploy/systemd/finance-backup@.service ~/.config/systemd/user/finance-backup@.service
systemctl --user daemon-reload
systemctl --user enable --now "$unit"
journalctl --user -u "$unit" -n 15
```

If you previously installed the standalone local `finance-backup.service`, disable it with `systemctl --user disable finance-backup.service` to avoid running both. The VPS backup service and timer are separate.

The local sync only connects to Supabase. To start it at boot without logging in, enable lingering and make sure the checkout and home directory are available at boot. On a system without systemd, run the script manually or use your distribution's scheduler.

The sync downloads missing files, requires the `PGDMP` header, and removes old local copies only after downloading the required files. If the network fails, the local systemd service retries. To test a restore, use a disposable PostgreSQL database on your local machine.
