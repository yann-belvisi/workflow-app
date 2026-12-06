"""Persistance SQLite : schéma, sauvegarde complète, chargement, migration."""
import json
import os
import secrets
import sqlite3
from datetime import datetime, timezone

from .config import DATA_DIR, DB_FILE, DB_SQLITE
from .state import DB, LOCK, now_iso
from .models import add_history, default_notifications
from . import models, seed

CONN = None

# ---------------------------------------------------------------------------
# Persistance SQLite (le dictionnaire DB reste le modèle en mémoire ; save_db()
# le persiste intégralement en SQLite dans une transaction)
# ---------------------------------------------------------------------------

CONN = None

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY, name TEXT UNIQUE, label TEXT, permissions TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, username TEXT UNIQUE, display_name TEXT, group_id TEXT,
  password_hash TEXT, email TEXT, notifications TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS workflow (
  id INTEGER PRIMARY KEY CHECK (id = 1), stages TEXT NOT NULL, fields TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS fiches (
  id TEXT PRIMARY KEY, stage_id TEXT, owner_id TEXT, created_by TEXT,
  vals TEXT NOT NULL, history TEXT NOT NULL, interests TEXT NOT NULL DEFAULT '[]',
  created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, fiche_id TEXT, title TEXT, assigned_to TEXT, status TEXT,
  due_date TEXT, created_by TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY, fiche_id TEXT, author_id TEXT, text TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, user_id TEXT, type TEXT, fiche_id TEXT, fiche_titre TEXT,
  title TEXT, message TEXT, is_read INTEGER, email_sent INTEGER, created_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id TEXT, created_at TEXT
);
"""


def get_conn():
    global CONN
    if CONN is None:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        CONN = sqlite3.connect(str(DB_SQLITE), check_same_thread=False)
        CONN.row_factory = sqlite3.Row
        with CONN:
            CONN.executescript(SCHEMA)
    return CONN


def _j(obj):
    return json.dumps(obj, ensure_ascii=False)


def save_db():
    """Persiste l'état complet en SQLite (appelé sous LOCK)."""
    conn = get_conn()
    with conn:  # transaction
        conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('initialized', '1')")
        conn.execute("DELETE FROM groups")
        conn.executemany("INSERT INTO groups (id, name, label, permissions) VALUES (?,?,?,?)",
                         [(g["id"], g["name"], g.get("label", ""), _j(g.get("permissions", {})))
                          for g in DB.get("groups", [])])
        conn.execute("DELETE FROM users")
        conn.executemany(
            "INSERT INTO users (id, username, display_name, group_id, password_hash, email, notifications, created_at)"
            " VALUES (?,?,?,?,?,?,?,?)",
            [(u["id"], u["username"], u.get("displayName", ""), u.get("groupId"), u.get("passwordHash", ""),
              u.get("email"), _j(u.get("notifications", {})), u.get("createdAt")) for u in DB.get("users", [])])
        conn.execute("DELETE FROM workflow")
        conn.execute("INSERT INTO workflow (id, stages, fields) VALUES (1, ?, ?)",
                     (_j(DB["workflow"].get("stages", [])), _j(DB["workflow"].get("fields", []))))
        conn.execute("DELETE FROM fiches")
        conn.executemany(
            "INSERT INTO fiches (id, stage_id, owner_id, created_by, vals, history, interests, created_at, updated_at)"
            " VALUES (?,?,?,?,?,?,?,?,?)",
            [(f["id"], f.get("stageId"), f.get("ownerId"), f.get("createdBy"), _j(f.get("values", {})),
              _j(f.get("history", [])), _j(f.get("interests", [])), f.get("createdAt"), f.get("updatedAt"))
             for f in DB.get("fiches", [])])
        conn.execute("DELETE FROM tasks")
        conn.executemany("INSERT INTO tasks VALUES (?,?,?,?,?,?,?,?)",
                         [(t["id"], t.get("ficheId"), t.get("title"), t.get("assignedTo"), t.get("status"),
                           t.get("dueDate"), t.get("createdBy"), t.get("createdAt")) for t in DB.get("tasks", [])])
        conn.execute("DELETE FROM comments")
        conn.executemany("INSERT INTO comments VALUES (?,?,?,?,?)",
                         [(c["id"], c.get("ficheId"), c.get("authorId"), c.get("text"), c.get("createdAt"))
                          for c in DB.get("comments", [])])
        conn.execute("DELETE FROM notifications")
        conn.executemany("INSERT INTO notifications VALUES (?,?,?,?,?,?,?,?,?,?)",
                         [(n["id"], n.get("userId"), n.get("type"), n.get("ficheId"), n.get("ficheTitre"),
                           n.get("title"), n.get("message"), 1 if n.get("read") else 0,
                           1 if n.get("emailSent") else 0, n.get("createdAt")) for n in DB.get("notifications", [])])
        conn.execute("DELETE FROM sessions")
        conn.executemany("INSERT INTO sessions VALUES (?,?,?)",
                         [(t, s.get("userId"), s.get("createdAt")) for t, s in DB.get("sessions", {}).items()])


def load_db():
    """Charge la base : SQLite si initialisée, sinon import one-time de l'ancien db.json, sinon seed."""
    with LOCK:
        if DB_SQLITE.exists():
            conn = get_conn()
            cur = conn.cursor()
            initialized = cur.execute("SELECT value FROM meta WHERE key='initialized'").fetchone()
            if initialized:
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
                migrate()
                return
        if DB_FILE.exists():
            # import one-time de l'ancien fichier JSON vers SQLite
            DB.update(json.loads(DB_FILE.read_text(encoding="utf-8")))
            save_db()
            stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S")
            os.replace(DB_FILE, DB_FILE.with_name(f"db.json.imported-{stamp}"))
            print(f"✔ Ancien db.json importé dans SQLite ({DB_SQLITE.name}), renommé en db.json.imported-{stamp}")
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


