#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Application de workflow de fiches — point d'entrée.

Architecture en modules (package `app/`) :
  app/config.py    chemins, port, constantes
  app/state.py     état global en mémoire + verrou + horloge
  app/errors.py    erreur API (HTTP)
  app/database.py  persistance JSON (data/db.json, source de vérité) + migrations
  app/security.py  mots de passe (scrypt) & sessions
  app/models.py    accès données & règles de droits (groupes, champs, fiches)
  app/seed.py      données de démo + définitions par défaut (groupes, workflow CAL)
  app/notify.py    notifications en base + e-mails (SMTP ou outbox)
  app/api.py       routes & handlers de l'API REST
  app/web.py       serveur HTTP, fichiers statiques, dispatch

Lancement :  python3 server.py   puis ouvrir http://localhost:3000
"""

import sys

# Console Windows (cp1252) : éviter tout UnicodeEncodeError sur les prints
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from app.web import main

if __name__ == "__main__":
    main()
