"""API REST : routes et handlers (auth, profil, notifications, fiches, tâches, commentaires, admin)."""
import os
import re

from .config import PORT, SESSION_COOKIE
from .state import DB, LOCK, now_iso
from .errors import ApiError
from .models import *
from .database import save_db, reassign_orphan_fiches
from .security import hash_password, verify_password, new_id, create_session, session_cookie, drop_session
from .notify import queue_notifications, flush_emails, NOTIF_TYPES, fiche_stakeholders
from .seed import ALL_PERMS

# ---------------------------------------------------------------------------
# API : auth & session
# ---------------------------------------------------------------------------

def api_login(h, m, body, user):
    username = (body.get("username") or "").strip().lower()
    password = body.get("password") or ""
    u = next((u for u in DB["users"] if u["username"] == username), None)
    if not u or not verify_password(password, u["passwordHash"]):
        raise ApiError(401, "Identifiants invalides.")
    token = create_session(u["id"])
    h.set_cookie = session_cookie(token)
    group = find_group(u["groupId"])
    return 200, {"user": public_user(u), "group": group,
                 "permissions": group["permissions"], "workflow": workflow_public()}


def api_logout(h, m, body, user):
    drop_session(h.session_token)
    h.set_cookie = session_cookie("", "; Max-Age=0")
    return 200, {"ok": True}


def api_me(h, m, body, user):
    require_user(user)
    group = find_group(user["groupId"])
    return 200, {"user": public_user(user), "group": group,
                 "permissions": group["permissions"], "workflow": workflow_public(),
                 "users": [public_user(u) for u in DB["users"]]}


# ---------------------------------------------------------------------------
# API : profil utilisateur (modifiable par l'utilisateur lui-même)
# ---------------------------------------------------------------------------

def api_update_profile(h, m, body, user):
    require_user(user)
    with LOCK:
        if "username" in body:
            new_username = (body.get("username") or "").strip().lower()
            if not re.fullmatch(r"[a-z0-9_.-]{3,32}", new_username):
                raise ApiError(400, "Nom d'utilisateur invalide (3-32 car. : lettres, chiffres, _ . -).")
            if any(u["username"] == new_username and u["id"] != user["id"] for u in DB["users"]):
                raise ApiError(409, "Ce nom d'utilisateur est déjà pris.")
            user["username"] = new_username
        if "email" in body:
            email = (body.get("email") or "").strip()
            if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
                raise ApiError(400, "Adresse e-mail invalide.")
            user["email"] = email or None
        if "notifications" in body:
            prefs = user.setdefault("notifications", default_notifications())
            for k in NOTIF_TYPES + ("email",):
                if k in (body["notifications"] or {}):
                    prefs[k] = bool(body["notifications"][k])
        save_db()
    return 200, {"user": public_user(user)}


# ---------------------------------------------------------------------------
# API : notifications
# ---------------------------------------------------------------------------

def api_list_notifications(h, m, body, user):
    require_user(user)
    notifs = [n for n in DB["notifications"] if n["userId"] == user["id"]]
    notifs.sort(key=lambda n: n["createdAt"], reverse=True)
    unread = sum(1 for n in notifs if not n["read"])
    return 200, {"notifications": notifs[:200], "unread": unread}


def api_read_notifications(h, m, body, user):
    require_user(user)
    nid = (body or {}).get("id")
    with LOCK:
        for n in DB["notifications"]:
            if n["userId"] == user["id"] and (nid is None or n["id"] == nid):
                n["read"] = True
        save_db()
    return 200, {"ok": True}


# ---------------------------------------------------------------------------
# API : workflow & fiches
# ---------------------------------------------------------------------------

def api_get_fiches(h, m, body, user):
    require_user(user)
    return 200, {"fiches": [public_fiche(f) for f in DB["fiches"]]}


def api_create_fiche(h, m, body, user):
    require_perm(user, "canCreateFiche", "Créer une fiche")
    fields = field_map()
    values = {}
    incoming = body.get("values") or {}
    forbidden = []
    for key, value in incoming.items():
        field = fields.get(key)
        if not field:
            raise ApiError(400, f"Champ inconnu : « {key} ».")
        if not can_edit_field(user, field):
            forbidden.append(field["label"])
        else:
            values[key] = coerce_value(field, value)
    if forbidden:
        raise ApiError(403, "Vous ne pouvez pas renseigner : " + ", ".join(forbidden) + ".")
    for field in DB["workflow"]["fields"]:
        if field.get("required") and not values.get(field["key"]):
            raise ApiError(400, f"Le champ « {field['label']} » est obligatoire.")
        if field["key"] not in values and field.get("default") is not None:
            values[field["key"]] = field["default"]
    stages = sorted(DB["workflow"]["stages"], key=lambda s: s.get("order", 0))
    if not stages:
        raise ApiError(400, "Aucun étape n'est définie dans le workflow.")
    # propriétaire : le créateur par défaut, ou un utilisateur désigné (admin ou soi-même)
    owner_id = user["id"]
    if body.get("ownerId"):
        if body["ownerId"] != user["id"] and not has_perm(user, "admin"):
            raise ApiError(403, "Seul l'admin peut attribuer une fiche à un autre utilisateur à la création.")
        if not find_user(body["ownerId"]):
            raise ApiError(400, "Propriétaire inconnu.")
        owner_id = body["ownerId"]
    fiche = {"id": new_id("f"), "stageId": stages[0]["id"], "values": values,
             "createdBy": user["id"], "ownerId": owner_id,
             "createdAt": now_iso(), "updatedAt": now_iso(),
             "history": []}
    with LOCK:
        add_history(fiche, user, "create", to=fiche["stageId"])
        DB["fiches"].append(fiche)
        save_db()
    return 201, {"fiche": public_fiche(fiche)}


def get_fiche_or_404(fiche_id):
    fiche = next((f for f in DB["fiches"] if f["id"] == fiche_id), None)
    if not fiche:
        raise ApiError(404, "Fiche introuvable.")
    return fiche


def api_get_fiche(h, m, body, user):
    require_user(user)
    fiche = get_fiche_or_404(m.group(1))
    tasks = [public_task(t) for t in DB["tasks"] if t["ficheId"] == fiche["id"]]
    comments = [public_comment(c) for c in DB["comments"] if c["ficheId"] == fiche["id"]]
    tasks.sort(key=lambda t: t["createdAt"])
    comments.sort(key=lambda c: c["createdAt"])
    return 200, {"fiche": public_fiche(fiche), "tasks": tasks, "comments": comments}


def api_update_fiche(h, m, body, user):
    require_user(user)
    fiche = get_fiche_or_404(m.group(1))
    fields = field_map()
    incoming = (body.get("values") or {})
    forbidden = []
    updates = {}
    for key, value in incoming.items():
        field = fields.get(key)
        if not field:
            raise ApiError(400, f"Champ inconnu : « {key} ».")
        if not can_edit_field(user, field):
            forbidden.append(field["label"])
        else:
            updates[key] = coerce_value(field, value)
    if forbidden:
        raise ApiError(403, "Modification non autorisée de : " + ", ".join(forbidden) + ".")
    # changement de propriétaire : admin, ou le propriétaire actuel
    owner_change = None
    if "ownerId" in body:
        if not (has_perm(user, "admin") or fiche.get("ownerId") == user["id"]):
            raise ApiError(403, "Seul l'admin ou le propriétaire actuel peut transférer la fiche.")
        new_owner = body["ownerId"] or None
        if new_owner and not find_user(new_owner):
            raise ApiError(400, "Propriétaire inconnu.")
        owner_change = new_owner or fiche.get("createdBy")
        if owner_change == fiche.get("ownerId"):
            owner_change = None
    if not updates and owner_change is None:
        raise ApiError(400, "Aucun champ à mettre à jour.")
    with LOCK:
        if updates:
            fiche["values"].update(updates)
            add_history(fiche, user, "update", fields=list(updates.keys()))
        if owner_change is not None:
            old_owner = fiche.get("ownerId")
            fiche["ownerId"] = owner_change
            add_history(fiche, user, "owner", frm=old_owner, to=owner_change)
        fiche["updatedAt"] = now_iso()
        save_db()
    return 200, {"fiche": public_fiche(fiche)}


def api_move_fiche(h, m, body, user):
    require_perm(user, "canChangeStatus", "Changer le statut de la fiche")
    fiche = get_fiche_or_404(m.group(1))
    target_id = body.get("stageId")
    stages = stage_map()
    if target_id not in stages:
        raise ApiError(400, "Étape inconnue.")
    if target_id == fiche["stageId"]:
        return 200, {"fiche": public_fiche(fiche)}
    current = stages.get(fiche["stageId"])
    allowed = current.get("next") if current else None  # étape inconnue -> toutes transitions
    if allowed is not None and target_id not in allowed:
        raise ApiError(403, f"Transition « {current['name']} → {stages[target_id]['name']} » non autorisée par le workflow.")
    with LOCK:
        old = fiche["stageId"]
        fiche["stageId"] = target_id
        fiche["updatedAt"] = now_iso()
        add_history(fiche, user, "move", frm=old, to=target_id)
        titre = fiche["values"].get("titre", "(sans titre)")
        queue_notifications(
            fiche_stakeholders(fiche), "status_change", fiche,
            f"Changement de statut : « {titre} »",
            f"{user['displayName']} a déplacé « {titre} » de « {stages.get(old, {}).get('name', old)} » vers « {stages[target_id]['name']} »",
            user["id"])
        save_db()
    flush_emails()
    return 200, {"fiche": public_fiche(fiche)}


def api_toggle_interest(h, m, body, user):
    """Tout utilisateur connecté peut signifier (ou retirer) son intérêt pour une fiche."""
    require_user(user)
    fiche = get_fiche_or_404(m.group(1))
    interested = bool((body or {}).get("interested"))
    with LOCK:
        lst = fiche.setdefault("interests", [])
        if interested and user["id"] not in lst:
            lst.append(user["id"])
            add_history(fiche, user, "interest")
        elif not interested and user["id"] in lst:
            lst.remove(user["id"])
            add_history(fiche, user, "uninterest")
        fiche["updatedAt"] = now_iso()
        save_db()
    return 200, {"fiche": public_fiche(fiche)}


def api_delete_fiche(h, m, body, user):
    require_perm(user, "canDeleteFiche", "Supprimer une fiche")
    fiche = get_fiche_or_404(m.group(1))
    with LOCK:
        DB["fiches"] = [f for f in DB["fiches"] if f["id"] != fiche["id"]]
        DB["tasks"] = [t for t in DB["tasks"] if t["ficheId"] != fiche["id"]]
        DB["comments"] = [c for c in DB["comments"] if c["ficheId"] != fiche["id"]]
        save_db()
    return 200, {"ok": True}


# ---------------------------------------------------------------------------
# API : tâches
# ---------------------------------------------------------------------------

def get_task_or_404(task_id):
    task = next((t for t in DB["tasks"] if t["id"] == task_id), None)
    if not task:
        raise ApiError(404, "Tâche introuvable.")
    return task


def api_create_task(h, m, body, user):
    require_perm(user, "canManageTasks", "Gérer les tâches")
    fiche = get_fiche_or_404(m.group(1))
    title = (body.get("title") or "").strip()
    if not title:
        raise ApiError(400, "Le titre de la tâche est obligatoire.")
    assigned = body.get("assignedTo")
    if assigned and not find_user(assigned):
        raise ApiError(400, "Utilisateur assigné inconnu.")
    task = {"id": new_id("t"), "ficheId": fiche["id"], "title": title,
            "assignedTo": assigned or None, "status": "todo",
            "dueDate": body.get("dueDate") or None,
            "createdBy": user["id"], "createdAt": now_iso()}
    with LOCK:
        DB["tasks"].append(task)
        fiche["updatedAt"] = now_iso()
        if assigned and assigned != user["id"]:
            titre = fiche["values"].get("titre", "(sans titre)")
            queue_notifications(
                [assigned], "task_assigned", fiche,
                f"Nouvelle tâche sur « {titre} »",
                f"{user['displayName']} vous a assigné la tâche « {title} » sur la fiche « {titre} »",
                user["id"])
        save_db()
    flush_emails()
    return 201, {"task": public_task(task)}


def api_update_task(h, m, body, user):
    require_user(user)
    task = get_task_or_404(m.group(1))
    allowed_all = has_perm(user, "canManageTasks")
    is_assignee = task.get("assignedTo") == user["id"]
    if not (allowed_all or is_assignee):
        raise ApiError(403, "Vous ne pouvez pas modifier cette tâche.")
    if not allowed_all and any(k != "status" for k in body):
        raise ApiError(403, "En tant qu'assigné, vous ne pouvez modifier que le statut de la tâche.")
    old_assignee = task.get("assignedTo")
    with LOCK:
        if allowed_all:
            if "title" in body:
                task["title"] = str(body["title"]).strip() or task["title"]
            if "assignedTo" in body:
                if body["assignedTo"] and not find_user(body["assignedTo"]):
                    raise ApiError(400, "Utilisateur assigné inconnu.")
                task["assignedTo"] = body["assignedTo"] or None
            if "dueDate" in body:
                task["dueDate"] = body["dueDate"] or None
        if "status" in body:
            if body["status"] not in ("todo", "done"):
                raise ApiError(400, "Statut invalide (todo|done).")
            task["status"] = body["status"]
        new_assignee = task.get("assignedTo")
        if new_assignee and new_assignee != old_assignee and new_assignee != user["id"]:
            fiche = next((f for f in DB["fiches"] if f["id"] == task["ficheId"]), None)
            if fiche:
                titre = fiche["values"].get("titre", "(sans titre)")
                queue_notifications(
                    [new_assignee], "task_assigned", fiche,
                    f"Tâche réassignée sur « {titre} »",
                    f"{user['displayName']} vous a assigné la tâche « {task['title']} » sur la fiche « {titre} »",
                    user["id"])
        save_db()
    flush_emails()
    return 200, {"task": public_task(task)}


def api_delete_task(h, m, body, user):
    require_perm(user, "canManageTasks", "Gérer les tâches")
    task = get_task_or_404(m.group(1))
    with LOCK:
        DB["tasks"] = [t for t in DB["tasks"] if t["id"] != task["id"]]
        save_db()
    return 200, {"ok": True}


# ---------------------------------------------------------------------------
# API : commentaires
# ---------------------------------------------------------------------------

def api_create_comment(h, m, body, user):
    require_perm(user, "canComment", "Commenter une fiche")
    fiche = get_fiche_or_404(m.group(1))
    text = (body.get("text") or "").strip()
    if not text:
        raise ApiError(400, "Le commentaire ne peut pas être vide.")
    comment = {"id": new_id("c"), "ficheId": fiche["id"], "authorId": user["id"],
               "text": text, "createdAt": now_iso()}
    with LOCK:
        DB["comments"].append(comment)
        fiche["updatedAt"] = now_iso()
        titre = fiche["values"].get("titre", "(sans titre)")
        queue_notifications(
            fiche_stakeholders(fiche), "comment", fiche,
            f"Nouveau commentaire sur « {titre} »",
            f"{user['displayName']} a commenté « {titre} » : « {text[:140]} »",
            user["id"])
        save_db()
    flush_emails()
    return 201, {"comment": public_comment(comment)}


def api_delete_comment(h, m, body, user):
    require_user(user)
    comment = next((c for c in DB["comments"] if c["id"] == m.group(1)), None)
    if not comment:
        raise ApiError(404, "Commentaire introuvable.")
    if comment["authorId"] != user["id"] and not has_perm(user, "admin"):
        raise ApiError(403, "Vous ne pouvez supprimer que vos propres commentaires.")
    with LOCK:
        DB["comments"] = [c for c in DB["comments"] if c["id"] != comment["id"]]
        save_db()
    return 200, {"ok": True}


# ---------------------------------------------------------------------------
# API : administration (utilisateurs, groupes, workflow)
# ---------------------------------------------------------------------------

def api_list_users(h, m, body, user):
    require_perm(user, "canManageUsers", "Gérer les utilisateurs")
    return 200, {"users": [public_user(u) for u in DB["users"]], "groups": DB["groups"]}


def api_create_user(h, m, body, user):
    require_perm(user, "canManageUsers", "Gérer les utilisateurs")
    username = (body.get("username") or "").strip().lower()
    password = body.get("password") or ""
    display = (body.get("displayName") or "").strip() or username
    group_id = body.get("groupId")
    if not re.fullmatch(r"[a-z0-9_.-]{3,32}", username):
        raise ApiError(400, "Nom d'utilisateur invalide (3-32 car. : lettres, chiffres, _ . -).")
    if len(password) < 4:
        raise ApiError(400, "Le mot de passe doit faire au moins 4 caractères.")
    if not group_id:
        raise ApiError(400, "Chaque utilisateur doit être rattaché à un groupe.")
    if not find_group(group_id):
        raise ApiError(400, "Groupe inconnu.")
    if any(u["username"] == username for u in DB["users"]):
        raise ApiError(409, "Ce nom d'utilisateur existe déjà.")
    u = {"id": new_id("u"), "username": username, "displayName": display,
         "groupId": group_id, "passwordHash": hash_password(password), "createdAt": now_iso()}
    with LOCK:
        DB["users"].append(u)
        save_db()
    return 201, {"user": public_user(u)}


def api_update_user(h, m, body, user):
    require_perm(user, "canManageUsers", "Gérer les utilisateurs")
    target = next((u for u in DB["users"] if u["id"] == m.group(1)), None)
    if not target:
        raise ApiError(404, "Utilisateur introuvable.")
    with LOCK:
        if "displayName" in body:
            target["displayName"] = (body["displayName"] or "").strip() or target["displayName"]
        if "groupId" in body:
            if not find_group(body["groupId"]):
                raise ApiError(400, "Groupe inconnu.")
            target["groupId"] = body["groupId"]
        if body.get("password"):
            if len(body["password"]) < 4:
                raise ApiError(400, "Le mot de passe doit faire au moins 4 caractères.")
            target["passwordHash"] = hash_password(body["password"])
        save_db()
    return 200, {"user": public_user(target)}


def api_delete_user(h, m, body, user):
    require_perm(user, "canManageUsers", "Gérer les utilisateurs")
    target = next((u for u in DB["users"] if u["id"] == m.group(1)), None)
    if not target:
        raise ApiError(404, "Utilisateur introuvable.")
    if target["id"] == user["id"]:
        raise ApiError(400, "Vous ne pouvez pas supprimer votre propre compte.")
    with LOCK:
        DB["users"] = [u for u in DB["users"] if u["id"] != target["id"]]
        DB["sessions"] = {t: s for t, s in DB["sessions"].items() if s["userId"] != target["id"]}
        save_db()
    return 200, {"ok": True}


def api_list_groups(h, m, body, user):
    require_perm(user, "canManageUsers", "Gérer les groupes")
    return 200, {"groups": DB["groups"],
                 "usage": {r["id"]: sum(1 for u in DB["users"] if u["groupId"] == r["id"]) for r in DB["groups"]}}


def _validate_group_payload(body, existing=None):
    name = (body.get("name") or "").strip().lower()
    label = (body.get("label") or "").strip() or name
    if existing is None and not re.fullmatch(r"[a-z0-9_-]{2,32}", name):
        raise ApiError(400, "Nom de rôle invalide (2-32 car. : lettres, chiffres, _ -).")
    if existing is None and any(r["name"] == name for r in DB["groups"]):
        raise ApiError(409, "Ce rôle existe déjà.")
    perms = {p: bool((body.get("permissions") or {}).get(p)) for p in ALL_PERMS}
    perms["admin"] = bool((body.get("permissions") or {}).get("admin"))
    return name, label, perms


def api_create_group(h, m, body, user):
    require_perm(user, "canManageUsers", "Gérer les groupes")
    name, label, perms = _validate_group_payload(body)
    group = {"id": new_id("group"), "name": name, "label": label, "permissions": perms}
    with LOCK:
        DB["groups"].append(group)
        save_db()
    return 201, {"group": group}


def api_update_group(h, m, body, user):
    require_perm(user, "canManageUsers", "Gérer les groupes")
    group = next((r for r in DB["groups"] if r["id"] == m.group(1)), None)
    if not group:
        raise ApiError(404, "Rôle introuvable.")
    with LOCK:
        if "label" in body:
            group["label"] = (body["label"] or "").strip() or group["label"]
        if "permissions" in body:
            for p in ALL_PERMS + ["admin"]:
                if p in body["permissions"]:
                    group["permissions"][p] = bool(body["permissions"][p])
        save_db()
    return 200, {"group": group}


def api_delete_group(h, m, body, user):
    require_perm(user, "canManageUsers", "Gérer les groupes")
    group = next((r for r in DB["groups"] if r["id"] == m.group(1)), None)
    if not group:
        raise ApiError(404, "Rôle introuvable.")
    if group["name"] == "admin":
        raise ApiError(400, "Le rôle admin ne peut pas être supprimé.")
    if any(u["groupId"] == group["id"] for u in DB["users"]):
        raise ApiError(409, "Ce rôle est encore attribué à des utilisateurs.")
    with LOCK:
        DB["groups"] = [r for r in DB["groups"] if r["id"] != group["id"]]
        save_db()
    return 200, {"ok": True}


def api_get_workflow_admin(h, m, body, user):
    require_perm(user, "canEditWorkflow", "Modifier le workflow")
    return 200, {"workflow": workflow_public(), "groups": DB["groups"]}


def api_put_workflow(h, m, body, user):
    require_perm(user, "canEditWorkflow", "Modifier le workflow")
    wf = body.get("workflow") or {}
    stages = wf.get("stages") or []
    fields = wf.get("fields") or []
    if not stages:
        raise ApiError(400, "Le workflow doit contenir au moins une étape.")
    if not fields:
        raise ApiError(400, "Le workflow doit contenir au moins un champ.")
    stage_ids = [s.get("id") for s in stages]
    if len(set(stage_ids)) != len(stage_ids):
        raise ApiError(400, "Identifiants d'étapes en double.")
    names = [s.get("name") for s in stages]
    if len(set(names)) != len(names):
        raise ApiError(400, "Noms d'étapes en double.")
    for s in stages:
        for nxt in s.get("next") or []:
            if nxt not in stage_ids:
                raise ApiError(400, f"Transition vers une étape inconnue : {nxt}")
    group_names = {r["name"] for r in DB["groups"]} | {"*"}
    keys = [f.get("key") for f in fields]
    if len(set(keys)) != len(keys):
        raise ApiError(400, "Clés de champs en double.")
    for f in fields:
        if not re.fullmatch(r"[a-zA-Z0-9_]{2,40}", f.get("key") or ""):
            raise ApiError(400, f"Clé de champ invalide : {f.get('key')}")
        if f.get("type") not in ("text", "textarea", "number", "select", "date", "checkbox"):
            raise ApiError(400, f"Type de champ invalide pour « {f['key']} ».")
        if f.get("type") == "select" and not f.get("options"):
            raise ApiError(400, f"Le champ select « {f['key']} » doit avoir des options.")
        if f.get("section") is not None and not isinstance(f["section"], str):
            raise ApiError(400, f"Section invalide pour « {f['key']} » (chaîne attendue).")
        for r in f.get("editableBy") or []:
            if r not in group_names:
                raise ApiError(400, f"Groupe inconnu dans editableBy de « {f['key']} » : {r}")
    # next = null (absent) signifie « toutes les transitions autorisées » ; [] signifie « aucune »
    new_stages = []
    for i, s in enumerate(stages):
        nxt = s.get("next", None)
        new_stages.append({"id": s["id"], "name": s["name"], "order": int(s.get("order", i)),
                           "next": None if nxt is None else list(nxt)})
    new_fields = [{"key": f["key"], "label": f.get("label") or f["key"], "type": f["type"],
                   "required": bool(f.get("required")), "editableBy": f.get("editableBy") or [],
                   "showOnCard": bool(f.get("showOnCard")),
                   "options": f.get("options") or [], "default": f.get("default"),
                   "section": (f.get("section") or None)}
                  for f in fields]
    with LOCK:
        DB["workflow"] = {"stages": new_stages, "fields": new_fields}
        reassign_orphan_fiches()
        save_db()
    return 200, {"workflow": workflow_public()}


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

ROUTES = [
    ("POST", r"^/api/login$", api_login),
    ("POST", r"^/api/logout$", api_logout),
    ("GET", r"^/api/me$", api_me),
    ("PATCH", r"^/api/profile$", api_update_profile),
    ("GET", r"^/api/notifications$", api_list_notifications),
    ("POST", r"^/api/notifications/read$", api_read_notifications),
    ("GET", r"^/api/fiches$", api_get_fiches),
    ("POST", r"^/api/fiches$", api_create_fiche),
    ("GET", r"^/api/fiches/([^/]+)$", api_get_fiche),
    ("PATCH", r"^/api/fiches/([^/]+)$", api_update_fiche),
    ("POST", r"^/api/fiches/([^/]+)/move$", api_move_fiche),
    ("POST", r"^/api/fiches/([^/]+)/interest$", api_toggle_interest),
    ("DELETE", r"^/api/fiches/([^/]+)$", api_delete_fiche),
    ("POST", r"^/api/fiches/([^/]+)/tasks$", api_create_task),
    ("PATCH", r"^/api/tasks/([^/]+)$", api_update_task),
    ("DELETE", r"^/api/tasks/([^/]+)$", api_delete_task),
    ("POST", r"^/api/fiches/([^/]+)/comments$", api_create_comment),
    ("DELETE", r"^/api/comments/([^/]+)$", api_delete_comment),
    ("GET", r"^/api/admin/users$", api_list_users),
    ("POST", r"^/api/admin/users$", api_create_user),
    ("PATCH", r"^/api/admin/users/([^/]+)$", api_update_user),
    ("DELETE", r"^/api/admin/users/([^/]+)$", api_delete_user),
    ("GET", r"^/api/admin/groups$", api_list_groups),
    ("POST", r"^/api/admin/groups$", api_create_group),
    ("PATCH", r"^/api/admin/groups/([^/]+)$", api_update_group),
    ("DELETE", r"^/api/admin/groups/([^/]+)$", api_delete_group),
    # alias rétrocompatibles (ancien nom "roles")
    ("GET", r"^/api/admin/roles$", api_list_groups),
    ("POST", r"^/api/admin/roles$", api_create_group),
    ("PATCH", r"^/api/admin/roles/([^/]+)$", api_update_group),
    ("DELETE", r"^/api/admin/roles/([^/]+)$", api_delete_group),
    ("GET", r"^/api/admin/workflow$", api_get_workflow_admin),
    ("PUT", r"^/api/admin/workflow$", api_put_workflow),
]

