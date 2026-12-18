#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Assemble la version autonome (une seule page HTML) dans standalone/index.html :
   - public/index.html  (structure, en remplaçant <link>/<script> externes par du inline)
   - public/style.css   (inline dans <style>)
   - standalone/localapi.js + public/js/*.js (inline dans un seul <script>,
     la fonction api() du front est remplacée par un appel à localApi)
   - standalone_seed.json (données de départ : workflow CAL, groupes, comptes démo)
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PUB = ROOT / "public"
OUT = ROOT / "standalone" / "index.html"

html = (PUB / "index.html").read_text(encoding="utf-8")
css = (PUB / "style.css").read_text(encoding="utf-8")
seed = (ROOT / "standalone_seed.json").read_text(encoding="utf-8")
localapi = (ROOT / "standalone" / "localapi.js").read_text(encoding="utf-8")
jsonfile = (ROOT / "standalone" / "jsonfile.js").read_text(encoding="utf-8")

JS_ORDER = ["10-core.js", "20-auth.js", "30-board.js", "40-fiche.js",
            "50-admin.js", "60-notifs.js", "70-profile.js", "90-main.js"]

parts = []
for name in JS_ORDER:
    src = (PUB / "js" / name).read_text(encoding="utf-8")
    if name == "10-core.js":
        # remplace le client fetch par l'API locale (mêmes routes, mêmes erreurs)
        src = re.sub(
            r"async function api\(path, \{ method = \"GET\", body \} = \{\}\) \{.*?\n\}",
            'async function api(path, opts) { return localApi(path, opts || {}); }',
            src, count=1, flags=re.S)
        assert "localApi(path" in src, "remplacement de api() non applique"
    parts.append(f"/* ===== module {name} ===== */\n{src}")
front = "\n".join(parts)

script = (
    "/* Données de départ (workflow CAL, groupes, comptes démo) — générées depuis app/seed.py */\n"
    f"window.__SEED__ = {seed};\n\n"
    + localapi + "\n\n"
    + front + "\n\n"
    + "/* ===== module jsonfile (fichier data.json externe) ===== */\n" + jsonfile
)

# fichier data.json initial, placé à côté de index.html (source de données de la page)
seed_data = json.loads(seed)
data_json = {
    "groups": seed_data["groups"],
    "workflow": seed_data["workflow"],
    "users": [
        {"id": u["id"], "username": u["username"], "displayName": u["displayName"], "groupId": u["groupId"],
         "seedPassword": u["password"], "email": u["username"] + "@example.com",
         "notifications": {"comment": True, "task_assigned": True, "status_change": True, "email": False},
         "createdAt": "2026-01-01T00:00:00+00:00"}
        for u in seed_data["demoUsers"]
    ],
    "fiches": [], "tasks": [], "comments": [], "notifications": [], "sessions": {},
}
(ROOT / "standalone" / "data.json").write_text(
    json.dumps(data_json, ensure_ascii=False, indent=1), encoding="utf-8")

# inline CSS
html = html.replace('<link rel="stylesheet" href="/style.css" />',
                    "<style>\n" + css + "\n</style>")
# inline JS : remplace les 8 balises <script src="/js/..."> par un seul bloc
html = re.sub(r'(  <script src="/js/[^"]+"></script>\n)+',
              lambda m: "  <script>\n" + script.replace("</script>", "<\\/script>") + "\n  </script>\n",
              html)
assert "/js/" not in html, "balises script externes restantes"
assert "/style.css" not in html, "lien css externe restant"

# titre + mention version autonome
html = html.replace("<title>Workflow — Fiches</title>",
                    "<title>Workflow — Fiches (version autonome)</title>")
html = html.replace(
    "Démo — admin / admin123 · claire / claire123 (rédactrice) · marc / marc123 (validateur)",
    "Version 100 % locale (localStorage) — démo : admin / admin123 · claire / claire123 · marc / marc123")

OUT.write_text(html, encoding="utf-8")
print(f"OK {OUT} : {OUT.stat().st_size} octets")
