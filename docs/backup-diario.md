# Backup diário do Finance

O PostgreSQL continua na VPS. O timer gera um `pg_dump` por streaming, com compressão leve, sem gravar o dump no disco. O serviço grava apenas um marcador de data e um arquivo de bloqueio. O bucket privado `finance-backups` guarda os três dumps publicados mais recentes. Os arquivos antigos no padrão `finance-AAAAMMDDTHHMMSSmmmZ.dump` participam da mesma retenção.

## Instalação manual na VPS

Como o usuário que já executa o Compose de produção, disponibilize **somente** estes três arquivos na VPS:

| Origem no repositório               | Destino na VPS                                  |
| ----------------------------------- | ----------------------------------------------- |
| `scripts/vps/backup-db.sh`          | `~/.app/finance/backup-db.sh`                   |
| `deploy/vps/finance-backup.service` | `~/.config/systemd/user/finance-backup.service` |
| `deploy/vps/finance-backup.timer`   | `~/.config/systemd/user/finance-backup.timer`   |

No Arch e na VPS: Bash, `curl`, `jq`, `flock` (util-linux), GNU coreutils e `systemd --user`. Na VPS também são necessários `tzdata` e Docker Compose. O `pg_dump` já está no contêiner PostgreSQL. O serviço usa o `.env` e o `docker-compose.deploy.yml` existentes em `~/.app/finance`.

Antes de habilitar, prepare `~/.config/finance-backup/config.env` na VPS com permissão `600`, no mesmo formato da configuração existente no Arch: `SUPABASE_URL`, `SUPABASE_BUCKET=finance-backups` e `SUPABASE_SERVICE_ROLE_KEY` (JWT compatível com a API de Storage). Mantenha os valores fora do Git. O usuário da VPS precisa conseguir publicar, mover, listar e excluir objetos no bucket.

Para o timer funcionar sem login:

```bash
loginctl enable-linger "$(id -un)"
systemctl --user daemon-reload
systemctl --user enable --now finance-backup.timer
systemctl --user list-timers finance-backup.timer
```

Se a máquina estiver desligada às 03:00 de São Paulo, o timer persistente recupera a execução perdida ao voltar. Para antecipar a primeira execução: `systemctl --user start finance-backup.service`. Ela **consome a tentativa do dia**, inclusive se falhar. Consulte `journalctl --user -u finance-backup.service`. Não habilite o serviço diretamente.

O nome provisório `finance-in-progress.partial` nunca é sincronizado. Se a transferência cair, um objeto provisório pode permanecer no bucket e será sobrescrito na próxima tentativa. Os antigos só são excluídos após publicar o novo. Se a limpeza falhar, pode haver mais de três até a próxima limpeza bem-sucedida.

## Troca no Arch, depois do primeiro backup confirmado

O script antigo do Arch foi removido. Se a unidade instalada ainda o chama, ela precisa ser substituída pela versão abaixo. Na raiz do repositório, após confirmar no journal da VPS o nome do primeiro backup publicado, faça uma sincronização manual e confira que o mesmo nome apareceu em `.backups/`. Depois instale a unidade atualizada:

```bash
./scripts/sync-backups.sh
install -Dm644 deploy/systemd/finance-backup.service ~/.config/systemd/user/finance-backup.service
systemctl --user daemon-reload
systemctl --user enable finance-backup.service
systemctl --user start finance-backup.service
journalctl --user -u finance-backup.service -n 15
```

O serviço atualizado só consulta o Supabase. Uma instalação nova do Arch precisa de `linger` para iniciar sem login e da pasta pessoal acessível no boot.

Execute `./scripts/sync-backups.sh` a qualquer momento para atualizar as cópias locais. A sincronização baixa arquivos ausentes, exige o cabeçalho `PGDMP` e só remove cópias locais antigas após obter os arquivos desejados. Em caso de falha de rede, o serviço local tenta novamente. Um teste de restauração, quando desejado, deve usar um banco descartável **no Arch**.
