#!/usr/bin/env bash
# Déploiement de la workflow-app sur le VPS (à exécuter SUR le VPS, dans le dossier de l'app).
# Prérequis : Docker + plugin compose installés, fichier .env renseigné (voir .env.example).
set -euo pipefail

cd "$(dirname "$0")"

echo "==> Construction de l'image Docker..."
docker compose build

echo "==> (Re)création du conteneur..."
docker compose up -d

echo "==> État du déploiement :"
docker compose ps
echo
docker logs --tail 15 workflow
echo
echo "✔ Application disponible (voir le port dans docker-compose.yml / .env)."
