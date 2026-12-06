"""Sécurité : hash scrypt des mots de passe, sessions."""
import hashlib
import hmac
import os
import secrets
from datetime import datetime, timezone

from .config import SESSION_COOKIE, SESSION_TTL
from .state import DB, LOCK, now_iso
from .models import find_user

# ---------------------------------------------------------------------------
# Mots de passe (scrypt) & sessions
# ---------------------------------------------------------------------------

def hash_password(password, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("ascii"),
                            n=2 ** 14, r=8, p=1).hex()
    return f"{salt}${digest}"


def verify_password(password, stored):
    try:
        salt, digest = stored.split("$", 1)
    except ValueError:
        return False
    candidate = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("ascii"),
                               n=2 ** 14, r=8, p=1).hex()
    return hmac.compare_digest(candidate, digest)


def new_id(prefix):
    return f"{prefix}-{secrets.token_hex(6)}"




def create_session(user_id):
    """Crée une session, renvoie le token."""
    from .database import save_db  # import local : évite le cycle security -> database -> seed -> security
    token = secrets.token_urlsafe(32)
    with LOCK:
        DB["sessions"][token] = {"userId": user_id, "createdAt": now_iso()}
        save_db()
    return token


def session_user(token):
    """Utilisateur de la session, ou None si absente/expirée."""
    if not token:
        return None
    sess = DB["sessions"].get(token)
    if not sess:
        return None
    try:
        created = datetime.fromisoformat(sess["createdAt"])
        if datetime.now(timezone.utc) - created > SESSION_TTL:
            drop_session(token)
            return None
    except ValueError:
        return None
    return find_user(sess["userId"])


def drop_session(token):
    from .database import save_db  # import local : évite le cycle d'imports
    with LOCK:
        if token in DB["sessions"]:
            del DB["sessions"][token]
            save_db()


def session_cookie(token, extra=""):
    secure = "; Secure" if os.environ.get("COOKIE_SECURE", "0") == "1" else ""
    return f"{SESSION_COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax{secure}{extra}"
