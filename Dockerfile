# Image de l'application de workflow (pur Python stdlib -> image légère)
FROM python:3.12-slim

LABEL org.opencontainers.image.title="workflow-app" \
      org.opencontainers.image.description="Application de workflow de fiches (Kanban, habilitations, tâches, commentaires)"

# Pas de .pyc, logs stdout directs
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=3000

WORKDIR /app

# Copie du code uniquement (data/ est exclu via .dockerignore et persisté via un volume)
COPY server.py ./
COPY public ./public

# Utilisateur non-root + dossier de données persistant
RUN useradd --create-home --uid 1000 appuser \
    && mkdir -p /app/data \
    && chown -R appuser:appuser /app
USER appuser

VOLUME ["/app/data"]

EXPOSE 3000

# Sonde de santé : la page d'accueil répond 200 sans authentification
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python3 -c "import os,urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/' % os.environ.get('PORT','3000'), timeout=4)" || exit 1

CMD ["python3", "server.py"]
