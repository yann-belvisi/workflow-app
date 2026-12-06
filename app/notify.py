"""Notifications (en base) + e-mails (SMTP, ou outbox fichier en mode démo)."""
import os
import secrets
import threading
from datetime import datetime, timezone

from .config import DATA_DIR, PORT
from .state import DB, LOCK, now_iso
from .security import new_id
from .models import find_user
from .database import save_db

# ---------------------------------------------------------------------------
# Notifications (en base + e-mail)
# ---------------------------------------------------------------------------

PENDING_EMAILS = []
PENDING_LOCK = threading.Lock()

# types de notifications : clé = préférence utilisateur
NOTIF_TYPES = ("comment", "task_assigned", "status_change")


def fiche_stakeholders(fiche):
    """Parties prenantes d'une fiche : son créateur + les utilisateurs assignés à une de ses tâches."""
    ids = {fiche.get("createdBy")}
    for t in DB.get("tasks", []):
        if t.get("ficheId") == fiche["id"] and t.get("assignedTo"):
            ids.add(t["assignedTo"])
    ids.discard(None)
    return ids


def queue_notifications(recipients, notif_type, fiche, title, message, actor_id):
    """À appeler sous LOCK : crée les notifications en base et met les e-mails en file d'attente."""
    titre = fiche.get("values", {}).get("titre", "(sans titre)")
    for uid in set(recipients):
        if not uid or uid == actor_id:
            continue
        u = find_user(uid)
        if not u:
            continue
        prefs = u.get("notifications") or {}
        if not prefs.get(notif_type, True):
            continue
        n = {"id": new_id("n"), "userId": uid, "type": notif_type, "ficheId": fiche["id"],
             "ficheTitre": titre, "title": title, "message": message,
             "read": False, "emailSent": False, "createdAt": now_iso()}
        DB["notifications"].append(n)
        if prefs.get("email") and u.get("email"):
            with PENDING_LOCK:
                PENDING_EMAILS.append((u["email"], n))


def flush_emails():
    """Envoie les e-mails en attente (à appeler HORS du LOCK pour ne pas bloquer les requêtes)."""
    with PENDING_LOCK:
        pending = PENDING_EMAILS[:]
        del PENDING_EMAILS[:]
    base_url = os.environ.get("BASE_URL", f"http://localhost:{PORT}").rstrip("/")
    for to, n in pending:
        body = f"{n['message']}\n\nFiche : {n['ficheTitre']}\nVoir l'application : {base_url}\n"
        if send_email(to, n["title"], body):
            with LOCK:
                n["emailSent"] = True
                save_db()


def send_email(to, subject, body):
    """Envoi SMTP si SMTP_HOST est défini ; sinon le mail est écrit dans data/outbox/ (mode démo)."""
    host = (os.environ.get("SMTP_HOST") or "").strip()
    if not host:
        try:
            outbox = DATA_DIR / "outbox"
            outbox.mkdir(parents=True, exist_ok=True)
            stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S") + "-" + secrets.token_hex(3)
            (outbox / f"{stamp}.eml").write_text(
                f"From: {os.environ.get('SMTP_FROM') or 'workflow-app@localhost'}\n"
                f"To: {to}\nSubject: {subject}\n\n{body}\n", encoding="utf-8")
            print(f"✉  [outbox] mail pour {to} : {subject}")
            return True
        except Exception as e:
            print(f"⚠  écriture outbox échouée : {e}")
            return False
    try:
        import smtplib
        from email.message import EmailMessage
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = os.environ.get("SMTP_FROM") or f"workflow-app@{host}"
        msg["To"] = to
        msg.set_content(body)
        port = int(os.environ.get("SMTP_PORT", "587"))
        use_tls = os.environ.get("SMTP_USE_TLS", "1") != "0"
        with smtplib.SMTP(host, port, timeout=15) as srv:
            if use_tls:
                srv.starttls()
            smtp_user = os.environ.get("SMTP_USER")
            if smtp_user:
                srv.login(smtp_user, os.environ.get("SMTP_PASSWORD", ""))
            srv.send_message(msg)
        print(f"✉  mail envoyé à {to} : {subject}")
        return True
    except Exception as e:
        print(f"⚠  envoi du mail à {to} échoué : {e}")
        return False


