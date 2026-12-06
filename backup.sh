#!/usr/bin/env bash
# Sauvegarde de la base SQLite (volume Docker 'workflow-data') vers ./backups/
# Usage (sur le VPS) :  ./backup.sh        (cron conseillé : 0 3 * * * /opt/workflow-app/backup.sh)
set -euo pipefail

cd "$(dirname "$0")"
mkdir -p backups
STAMP=$(date +%Y%m%d_%H%M%S)

# Sauvegarde propre via l'API backup de SQLite (pas de copie à chaud du fichier)
docker compose exec -T workflow python3 -c \
  "import sqlite3; s=sqlite3.connect('/app/data/app.db'); d=sqlite3.connect('/app/data/_backup.db'); s.backup(d); d.close(); s.close()"
docker cp "workflow:/app/data/_backup.db" "backups/app-${STAMP}.db"
docker compose exec -T workflow rm -f /app/data/_backup.db

echo "✔ Sauvegarde écrite : backups/app-${STAMP}.db ($(wc -c < "backups/app-${STAMP}.db") octets)"
# Garder uniquement les 30 dernières sauvegardes
ls -1t backups/app-*.db 2>/dev/null | tail -n +31 | xargs -r rm --
