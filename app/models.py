"""Modèles & règles métier : accès données, habilitations (groupes), sérialisation publique."""
import re

from .state import DB, now_iso
from .errors import ApiError


def default_notifications():
    return {"comment": True, "task_assigned": True, "status_change": True, "email": False}


def find_group(group_id):
    return next((r for r in DB["groups"] if r["id"] == group_id), None)


def find_user(user_id):
    return next((u for u in DB["users"] if u["id"] == user_id), None)


def public_user(u):
    group = find_group(u["groupId"])
    return {"id": u["id"], "username": u["username"], "displayName": u["displayName"],
            "groupId": u["groupId"], "groupName": group["name"] if group else None,
            "groupLabel": group["label"] if group else None, "createdAt": u.get("createdAt"),
            "email": u.get("email"),
            "notifications": u.get("notifications") or default_notifications()}


def has_perm(user, perm):
    group = find_group(user["groupId"])
    if not group:
        return False
    return bool(group["permissions"].get("admin") or group["permissions"].get(perm))


def group_name(user):
    group = find_group(user["groupId"])
    return group["name"] if group else None


def can_edit_field(user, field):
    """Un champ est modifiable par l'admin ou par les groupes listés dans editableBy."""
    if has_perm(user, "admin"):
        return True
    editable_by = field.get("editableBy", [])
    return "*" in editable_by or group_name(user) in editable_by


def require_user(user):
    if not user:
        raise ApiError(401, "Authentification requise")
    return user


def require_perm(user, perm, label):
    require_user(user)
    if not has_perm(user, perm):
        raise ApiError(403, f"Habilitation insuffisante : « {label} » est réservé aux groupes autorisés.")
    return user


def field_map():
    return {f["key"]: f for f in DB["workflow"]["fields"]}


def stage_map():
    return {s["id"]: s for s in DB["workflow"]["stages"]}


def coerce_value(field, value):
    t = field.get("type", "text")
    if value is None:
        return None
    if t == "number":
        try:
            return float(value) if "." in str(value) else int(value)
        except (TypeError, ValueError):
            raise ApiError(400, f"Le champ « {field['label']} » doit être un nombre.")
    if t == "checkbox":
        return bool(value)
    if t == "select":
        if value in (None, ""):
            return None
        options = field.get("options", [])
        if options and str(value) not in options:
            raise ApiError(400, f"Valeur invalide pour « {field['label']} ».")
        return str(value)
    return str(value)


def add_history(fiche, user, action, **extra):
    fiche.setdefault("history", []).append(
        {"at": now_iso(), "by": user["id"], "action": action, **extra})


def fiche_counts():
    counts = {}
    for t in DB["tasks"]:
        c = counts.setdefault(t["ficheId"], {"tasks": 0, "tasksDone": 0, "comments": 0})
        c["tasks"] += 1
        if t["status"] == "done":
            c["tasksDone"] += 1
    for c in DB["comments"]:
        counts.setdefault(c["ficheId"], {"tasks": 0, "tasksDone": 0, "comments": 0})["comments"] += 1
    return counts


def public_fiche(f):
    counts = fiche_counts().get(f["id"], {"tasks": 0, "tasksDone": 0, "comments": 0})
    creator = find_user(f["createdBy"])
    owner = find_user(f.get("ownerId"))
    interests = f.get("interests", [])
    interest_names = [{"id": uid, "name": u["displayName"]} for uid in interests
                      if (u := find_user(uid))]
    return {**f, "counts": counts,
            "createdByName": creator["displayName"] if creator else "?",
            "ownerName": owner["displayName"] if owner else (creator["displayName"] if creator else "?"),
            "interestCount": len(interests), "interestNames": interest_names}


def public_task(t):
    assignee = find_user(t.get("assignedTo"))
    creator = find_user(t.get("createdBy"))
    return {**t, "assignedToName": assignee["displayName"] if assignee else None,
            "createdByName": creator["displayName"] if creator else "?"}


def public_comment(c):
    author = find_user(c.get("authorId"))
    return {**c, "authorName": author["displayName"] if author else "?",
            "authorGroup": (find_group(author["groupId"])["label"] if author and find_group(author["groupId"]) else "")}


def workflow_public():
    stages = sorted(DB["workflow"]["stages"], key=lambda s: s.get("order", 0))
    return {"stages": stages, "fields": DB["workflow"]["fields"]}


