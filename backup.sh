#!/usr/bin/env bash
# Sauvegarde de la base JSON (volume Docker 'workflow-data') vers ./backups/
# Usage (sur le VPS) :  ./backup.sh        (cron conseillé : 0 3 * * * /opt/workflow-app/backup.sh)
set -euo pipefail

cd "$(dirname "$0")"
mkdir -p backups
STAMP=$(date +%Y%m%d_%H%M%S)

# Le fichier data/db.json est écrit de façon atomique (tmp + renommage) :
# une simple copie est donc sûre et cohérente.
docker cp "workflow:/app/data/db.json" "backups/app-${STAMP}.json"

echo "✔ Sauvegarde écrite : backups/app-${STAMP}.json ($(wc -c < "backups/app-${STAMP}.json") octets)"

# Garder uniquement les 30 dernières sauvegardes
ls -1t backups/app-*.json 2>/dev/null | tail -n +31 | xargs -r rm --
