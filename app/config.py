"""Configuration : chemins, port, constantes."""
import os
from datetime import timedelta
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DIR = BASE_DIR / "public"
DATA_DIR = BASE_DIR / "data"
DB_FILE = DATA_DIR / "db.json"
DB_SQLITE = DATA_DIR / "app.db"
PORT = int(os.environ.get("PORT", "3000"))
SESSION_COOKIE = "sid"
SESSION_TTL = timedelta(days=7)
MAX_BODY = 5 * 1024 * 1024
