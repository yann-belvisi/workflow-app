"""État global partagé (modèle en mémoire) + verrou + horloge."""
import threading
from datetime import datetime, timezone

LOCK = threading.RLock()

# ---------------------------------------------------------------------------
# Persistance (JSON atomique)
# ---------------------------------------------------------------------------

DB = {"groups": [], "users": [], "workflow": {"stages": [], "fields": []},
      "fiches": [], "tasks": [], "comments": [], "notifications": [], "sessions": {}}


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


