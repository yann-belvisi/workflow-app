"""Persistance JSON : le fichier data/db.json est la source de vérité.

Le dictionnaire DB reste le modèle en mémoire ; save_db() l'écrit intégralement
dans le fichier JSON (écriture atomique : fichier temporaire + os.replace).
Une ancienne base SQLite (app.db) est importée une seule fois si présente.
"""
import json
import os
import secrets
from datetime import datetime, timezone

from .config import DATA_DIR, DB_FILE, DB_SQLITE
from .state import DB, LOCK, now_iso
from .models import add_history, default_notifications
from . import models, seed


# ---------------------------------------------------------------------------
# Persistance JSON (fichier data/db.json)
# ---------------------------------------------------------------------------

def save_db():
    """Persiste l'état complet dans le fichier JSON (appelé sous LOCK)."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = DB_FILE.with_name(DB_FILE.name + ".tmp")
    tmp.write_text(json.dumps(DB, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, DB_FILE)


def _import_sqlite_once():
    """Import one-time de l'ancienne base SQLite (app.db) vers le fichier JSON."""
    import sqlite3
    conn = sqlite3.connect(str(DB_SQLITE))
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    tables = {r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if "meta" not in tables:
        return False
    if not cur.execute("SELECT value FROM meta WHERE key='initialized'").fetchone():
        return False
    DB["groups"] = [{"id": r["id"], "name": r["name"], "label": r["label"],
                     "permissions": json.loads(r["permissions"] or "{}")}
                    for r in cur.execute("SELECT * FROM groups")]
    DB["users"] = [{"id": r["id"], "username": r["username"], "displayName": r["display_name"],
                    "groupId": r["group_id"], "passwordHash": r["password_hash"], "email": r["email"],
                    "notifications": json.loads(r["notifications"] or "{}"), "createdAt": r["created_at"]}
                   for r in cur.execute("SELECT * FROM users")]
    wf = cur.execute("SELECT stages, fields FROM workflow WHERE id=1").fetchone()
    DB["workflow"] = {"stages": json.loads(wf["stages"]) if wf else [],
                      "fields": json.loads(wf["fields"]) if wf else []}
    DB["fiches"] = [{"id": r["id"], "stageId": r["stage_id"], "ownerId": r["owner_id"],
                     "createdBy": r["created_by"], "values": json.loads(r["vals"] or "{}"),
                     "history": json.loads(r["history"] or "[]"),
                     "interests": json.loads(r["interests"] or "[]"),
                     "createdAt": r["created_at"], "updatedAt": r["updated_at"]}
                    for r in cur.execute("SELECT * FROM fiches")]
    DB["tasks"] = [{"id": r["id"], "ficheId": r["fiche_id"], "title": r["title"],
                    "assignedTo": r["assigned_to"], "status": r["status"], "dueDate": r["due_date"],
                    "createdBy": r["created_by"], "createdAt": r["created_at"]}
                   for r in cur.execute("SELECT * FROM tasks")]
    DB["comments"] = [{"id": r["id"], "ficheId": r["fiche_id"], "authorId": r["author_id"],
                       "text": r["text"], "createdAt": r["created_at"]}
                      for r in cur.execute("SELECT * FROM comments")]
    DB["notifications"] = [{"id": r["id"], "userId": r["user_id"], "type": r["type"],
                            "ficheId": r["fiche_id"], "ficheTitre": r["fiche_titre"],
                            "title": r["title"], "message": r["message"], "read": bool(r["is_read"]),
                            "emailSent": bool(r["email_sent"]), "createdAt": r["created_at"]}
                           for r in cur.execute("SELECT * FROM notifications")]
    DB["sessions"] = {r["token"]: {"userId": r["user_id"], "createdAt": r["created_at"]}
                      for r in cur.execute("SELECT * FROM sessions")}
    conn.close()
    save_db()
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S")
    os.replace(DB_SQLITE, DB_SQLITE.with_name(f"app.db.imported-{stamp}"))
    print(f"✔ Ancienne base SQLite importée dans {DB_FILE.name}, renommée en app.db.imported-{stamp}")
    return True


def load_db():
    """Charge la base depuis le fichier JSON ; importe une ancienne SQLite si besoin ; sinon seed."""
    with LOCK:
        if DB_FILE.exists():
            DB.update(json.loads(DB_FILE.read_text(encoding="utf-8")))
            migrate()
        elif DB_SQLITE.exists() and _import_sqlite_once():
            migrate()
        else:
            seed()
            save_db()


def first_stage_id():
    stages = sorted(DB["workflow"].get("stages", []), key=lambda s: s.get("order", 0))
    return stages[0]["id"] if stages else None


def reassign_orphan_fiches():
    """Rattache les fiches dont l'étape a été supprimée du workflow à la première étape."""
    stage_ids = {s["id"] for s in DB["workflow"].get("stages", [])}
    fallback = first_stage_id()
    changed = False
    for f in DB.get("fiches", []):
        if f.get("stageId") not in stage_ids and fallback:
            old = f.get("stageId")
            f["stageId"] = fallback
            f["updatedAt"] = now_iso()
            add_history(f, {"id": None}, "move", frm=old, to=fallback,
                        note="étape supprimée du workflow")
            changed = True
    return changed


def migrate():
    """Complète les anciennes bases (e-mail / préférences de notifications / table notifications / étapes orphelines)."""
    changed = False
    if "groups" not in DB:
        DB["groups"] = []
        changed = True
    # conversion des anciens "roles" en "groups" (chaque utilisateur est rattaché à un groupe)
    if "roles" in DB:
        name_map = {"admin": "admin", "redacteur": "Correspondant", "validateur": "Comité Sélection"}
        id_map = {"role-admin": "g-admin", "role-redacteur": "g-correspondant", "role-validateur": "g-comite"}
        new_groups = []
        for r in DB["roles"]:
            new_name = name_map.get(r["name"], r["name"])
            gid = id_map.get(r["id"]) or ("g-" + secrets.token_hex(4))
            id_map[r["id"]] = gid
            new_groups.append({"id": gid, "name": new_name, "label": r.get("label") or new_name,
                               "permissions": r.get("permissions", {})})
        DB["groups"] = new_groups
        del DB["roles"]
        changed = True
        group_ids = {g["id"] for g in new_groups}
        default_gid = next((g["id"] for g in new_groups if g["name"] == "Correspondant"), None) or \
                      (new_groups[0]["id"] if new_groups else None)
        for u in DB.get("users", []):
            old_rid = u.pop("roleId", None)
            gid = id_map.get(old_rid)
            if gid not in group_ids:
                gid = default_gid
            u["groupId"] = gid
            changed = True
        for f in DB["workflow"].get("fields", []):
            f["editableBy"] = [name_map.get(x, x) for x in f.get("editableBy", [])]
    # garantit la présence des 5 groupes officiels
    existing_group_names = {g["name"] for g in DB.get("groups", [])}
    for g in seed.official_groups():
        if g["name"] not in existing_group_names:
            DB["groups"].append(dict(g))
            changed = True
    # propriétaire des fiches (par défaut : le créateur)
    for fiche in DB.get("fiches", []):
        if "ownerId" not in fiche:
            fiche["ownerId"] = fiche.get("createdBy")
            changed = True
    if "notifications" not in DB:
        DB["notifications"] = []
        changed = True
    for u in DB.get("users", []):
        if "email" not in u:
            u["email"] = None
            changed = True
        if "notifications" not in u:
            u["notifications"] = default_notifications()
            changed = True
    if reassign_orphan_fiches():
        changed = True
    # nettoyage des valeurs des fiches : champs supprimés du formulaire ou valeur select hors options
    field_defs = {f["key"]: f for f in DB["workflow"].get("fields", [])}
    for fiche in DB.get("fiches", []):
        fiche.setdefault("interests", [])
        vals = fiche.setdefault("values", {})
        for k in list(vals.keys()):
            fld = field_defs.get(k)
            if fld is None or (fld.get("type") == "select" and fld.get("options")
                               and vals[k] not in fld["options"]):
                del vals[k]
                changed = True
        # remplit les valeurs par défaut des champs manquants
        for fld in field_defs.values():
            if fld["key"] not in vals and fld.get("default") is not None:
                vals[fld["key"]] = fld["default"]
                changed = True
    if changed:
        save_db()
