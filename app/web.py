"""Serveur HTTP : dispatch API, fichiers statiques, cookies, démarrage."""
import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

from .config import PUBLIC_DIR, PORT, SESSION_COOKIE, MAX_BODY
from .state import DB
from .errors import ApiError
from .database import load_db
from .security import session_user
from .api import ROUTES

MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
        ".woff2": "font/woff2"}


class Handler(BaseHTTPRequestHandler):
    server_version = "WorkflowApp/1.0"
    session_token = None
    set_cookie = None

    # -- utilitaires --
    def log_message(self, fmt, *args):
        print(f"[{self.log_date_time_string()}] {self.address_string()} {fmt % args}")

    def _read_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            raise ApiError(413, "Corps de requête trop volumineux.")
        if length == 0:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            raise ApiError(400, "Corps JSON invalide.")

    def _parse_session(self):
        cookie = self.headers.get("Cookie") or ""
        for part in cookie.split(";"):
            if "=" in part:
                k, v = part.strip().split("=", 1)
                if k == SESSION_COOKIE:
                    self.session_token = v
        return session_user(getattr(self, "session_token", None))

    def send_json(self, status, payload):
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        if self.set_cookie:
            self.send_header("Set-Cookie", self.set_cookie)
        self.end_headers()
        self.wfile.write(data)

    def serve_static(self, path):
        if path in ("/", ""):
            path = "/index.html"
        rel = path.lstrip("/")
        file_path = (PUBLIC_DIR / rel).resolve()
        if not str(file_path).startswith(str(PUBLIC_DIR.resolve())) or not file_path.is_file():
            self.send_json(404, {"error": "Ressource introuvable."})
            return
        content = file_path.read_bytes()
        mime = MIME.get(file_path.suffix.lower(), "application/octet-stream")
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    # -- dispatch --
    def _dispatch(self):
        parsed = urlparse(self.path)
        path = parsed.path
        method = self.command
        user = self._parse_session()
        if method == "GET" and not path.startswith("/api/"):
            self.serve_static(path)
            return
        try:
            body = self._read_body() if method in ("POST", "PUT", "PATCH", "DELETE") else {}
            for m, rx, fn in ROUTES:
                if m != method:
                    continue
                match = re.match(rx, path)
                if match:
                    status, payload = fn(self, match, body, user)
                    self.send_json(status, payload)
                    return
            self.send_json(404, {"error": "Route introuvable."})
        except ApiError as e:
            self.send_json(e.status, {"error": e.message})
        except BrokenPipeError:
            pass
        except Exception as e:  # noqa: BLE001
            print("ERREUR", repr(e))
            try:
                self.send_json(500, {"error": f"Erreur interne : {e}"})
            except Exception:
                pass

    do_GET = _dispatch
    do_POST = _dispatch
    do_PUT = _dispatch
    do_PATCH = _dispatch
    do_DELETE = _dispatch


def main():
    load_db()
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"✔ Application de workflow démarrée sur http://0.0.0.0:{PORT}")
    admin_username = (os.environ.get("ADMIN_USERNAME") or "admin")
    print(f"  Compte admin : {admin_username}")
    if not os.environ.get("ADMIN_PASSWORD"):
        print("  ⚠  ADMIN_PASSWORD non défini : le mot de passe admin par défaut (admin123) est utilisé.")
        print("     En production, définissez ADMIN_PASSWORD (voir .env / docker-compose.yml).")
    if os.environ.get("SEED_DEMO", "1").lower() in ("0", "false", "no"):
        print("  SEED_DEMO=0 : base vierge (hors groupes + admin).")
    else:
        print("  Comptes de démo : claire/claire123 (rédactrice), marc/marc123 (validateur)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nArrêt du serveur.")


if __name__ == "__main__":
    main()
