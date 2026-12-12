#!/usr/bin/env python3
"""
Local web server + HenrikDev Valorant API CORS proxy + Discord Webhook proxy + SQLite persistent DB.
Requires only Python 3 standard library (no external packages needed).
"""

import base64
import datetime
import http.cookies
import json
import os
import secrets
import socket
import sqlite3
import sys
import urllib.error
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", "5173"))
ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(ROOT_DIR, "public")
DATA_DIR = os.path.join(ROOT_DIR, "data")
DB_PATH = os.path.join(DATA_DIR, "kp_protocol.db")
ENV_PATH = os.path.join(ROOT_DIR, ".env")

HENRIK_BASE = "https://api.henrikdev.xyz"
RIOT_AUTH_URL = "https://auth.riotgames.com/authorize"
RIOT_TOKEN_URL = "https://auth.riotgames.com/token"
DISCORD_PREFIXES = (
    "https://discord.com/api/webhooks/",
    "https://discordapp.com/api/webhooks/",
)


def load_dotenv_file():
    if not os.path.exists(ENV_PATH):
        return
    try:
        with open(ENV_PATH, "r", encoding="utf-8") as fh:
            for raw_line in fh:
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                key = k.strip()
                val = v.strip().strip('"').strip("'")
                if key:
                    os.environ.setdefault(key, val)
    except Exception as exc:
        sys.stderr.write(f"[ValKP] .env okunamadı: {exc}\n")


def init_db():
    os.makedirs(DATA_DIR, exist_ok=True)
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS kv_store (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.commit()


def db_get_state():
    with sqlite3.connect(DB_PATH) as conn:
        cur = conn.execute("SELECT value FROM kv_store WHERE key = ?", ("root_state",))
        row = cur.fetchone()
        if not row:
            return None
        try:
            return json.loads(row[0])
        except Exception:
            return None


def db_set_state(state_obj: dict):
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    payload = json.dumps(state_obj, ensure_ascii=False)
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            """
            INSERT INTO kv_store (key, value, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET
                value = excluded.value,
                updated_at = excluded.updated_at
            """,
            ("root_state", payload, now_iso),
        )
        conn.commit()


class TrackerHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLIC_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlsplit(self.path)
        clean_path = parsed.path

        if clean_path == "/api/config":
            self._handle_get_config()
            return
        if clean_path == "/api/auth/rso/login":
            self._handle_rso_login(parsed.query)
            return
        if clean_path == "/api/auth/rso/callback":
            self._handle_rso_callback(parsed.query)
            return
        if clean_path.startswith("/api/henrik/"):
            self._proxy_henrik()
            return
        if clean_path == "/api/state":
            self._handle_get_state()
            return
        if clean_path == "/api/health":
            self._send_json(200, {"ok": True, "proxy": "henrikdev+discord+sqlite+supabase-config+rso"})
            return
        super().do_GET()

    def do_POST(self):
        if self.path == "/api/discord-webhook":
            self._proxy_discord_webhook()
            return
        if self.path == "/api/state":
            self._handle_post_state()
            return
        self._send_json(404, {"error": "Bilinmeyen POST uç noktası."})

    def _handle_get_state(self):
        try:
            state = db_get_state()
            self._send_json(200, {"ok": True, "state": state})
        except Exception as exc:
            self._send_json(500, {"error": f"Veritabanı okuma hatası: {exc}"})

    def _handle_post_state(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 10 * 1024 * 1024:
                self._send_json(400, {"error": "Geçersiz veri boyutu."})
                return
            raw = self.rfile.read(length)
            data = json.loads(raw.decode("utf-8"))
            if not isinstance(data, dict) or "profiles" not in data:
                self._send_json(400, {"error": "Geçersiz state formatı."})
                return
            db_set_state(data)
            self._send_json(200, {"ok": True})
        except Exception as exc:
            self._send_json(500, {"error": f"Veritabanı yazma hatası: {exc}"})

    def _proxy_henrik(self):
        api_key = self.headers.get("Authorization", "").strip()
        if not api_key:
            self._send_json(400, {"error": "API anahtarı (Authorization header) eksik."})
            return

        upstream_path = self.path[len("/api/henrik"):]
        if not upstream_path.startswith("/valorant/"):
            self._send_json(403, {"error": "Yalnızca /valorant/* uç noktalarına izin verilir."})
            return

        target_url = f"{HENRIK_BASE}{upstream_path}"
        req = urllib.request.Request(
            target_url,
            headers={
                "Authorization": api_key,
                "User-Agent": "ValKPTracker/1.0",
                "Accept": "application/json",
            },
            method="GET",
        )

        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                body = resp.read()
                self.send_response(resp.status)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                self.wfile.write(body)
        except urllib.error.HTTPError as e:
            body = e.read()
            self.send_response(e.code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Expose-Headers", "Retry-After, x-ratelimit-reset")
            for h_name in ("Retry-After", "x-ratelimit-reset"):
                val = e.headers.get(h_name) if e.headers else None
                if val:
                    self.send_header(h_name, val)
            self.end_headers()
            self.wfile.write(body or json.dumps({"error": f"HTTP {e.code}"}).encode("utf-8"))
        except Exception as exc:
            self._send_json(502, {"error": f"HenrikDev API bağlantı hatası: {exc}"})

    def _proxy_discord_webhook(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(min(length, 65536))
            data = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json(400, {"error": "Geçersiz JSON gövdesi."})
            return

        webhook_url = str(data.get("webhookUrl", "")).strip()
        payload = data.get("payload")
        if not webhook_url.startswith(DISCORD_PREFIXES) or not isinstance(payload, dict):
            self._send_json(400, {"error": "Geçerli bir Discord Webhook URL'si girilmelidir."})
            return

        req = urllib.request.Request(
            webhook_url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "User-Agent": "ValKPTracker/1.0",
            },
            method="POST",
        )

        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                self._send_json(200, {"ok": True, "status": resp.status})
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8", errors="ignore")
            self._send_json(e.code, {"error": f"Discord Webhook hatası ({e.code}): {err_body[:160]}"})
        except Exception as exc:
            self._send_json(502, {"error": f"Discord bağlantı hatası: {exc}"})

    def _get_rso_redirect_uri(self):
        explicit = os.environ.get("RIOT_RSO_REDIRECT_URI", "").strip()
        if explicit:
            return explicit
        base_url = os.environ.get("APP_BASE_URL", f"http://localhost:{PORT}").strip().rstrip("/")
        return f"{base_url}/api/auth/rso/callback"

    def _handle_get_config(self):
        supabase_url = os.environ.get("SUPABASE_URL", "").strip()
        supabase_pub_key = (
            os.environ.get("SUPABASE_PUBLISHABLE_KEY", "").strip()
            or os.environ.get("SUPABASE_ANON_KEY", "").strip()
        )
        rso_id = os.environ.get("RIOT_RSO_CLIENT_ID", "").strip()
        rso_secret = os.environ.get("RIOT_RSO_CLIENT_SECRET", "").strip()
        self._send_json(
            200,
            {
                "ok": True,
                "supabaseUrl": supabase_url,
                "supabasePublishableKey": supabase_pub_key,
                "rsoEnabled": bool(rso_id and rso_secret),
                "rsoRedirectUri": self._get_rso_redirect_uri(),
            },
        )

    def _redirect_with_cookie(self, location: str, set_cookie: str = None):
        self.send_response(302)
        self.send_header("Location", location)
        if set_cookie:
            self.send_header("Set-Cookie", set_cookie)
        self.end_headers()

    def _handle_rso_login(self, query_str: str):
        qs = urllib.parse.parse_qs(query_str)
        want_json = qs.get("format", [""])[0] == "json"
        client_id = os.environ.get("RIOT_RSO_CLIENT_ID", "").strip()
        client_secret = os.environ.get("RIOT_RSO_CLIENT_SECRET", "").strip()

        if not client_id or not client_secret:
            if want_json:
                self._send_json(
                    200,
                    {
                        "configured": False,
                        "message": "Riot Sign-On (RSO) için Riot Developer Portal onaylı RIOT_RSO_CLIENT_ID ve RIOT_RSO_CLIENT_SECRET ortam değişkenleri gereklidir.",
                    },
                )
                return
            self._redirect_with_cookie("/#rso_status=unconfigured")
            return

        state = secrets.token_urlsafe(24)
        redirect_uri = self._get_rso_redirect_uri()
        auth_params = urllib.parse.urlencode(
            {
                "client_id": client_id,
                "redirect_uri": redirect_uri,
                "response_type": "code",
                "scope": "openid offline_access",
                "state": state,
            }
        )
        cookie_val = f"rso_oauth_state={urllib.parse.quote(state)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600"
        self._redirect_with_cookie(f"{RIOT_AUTH_URL}?{auth_params}", set_cookie=cookie_val)

    def _handle_rso_callback(self, query_str: str):
        qs = urllib.parse.parse_qs(query_str)
        err_param = qs.get("error", [""])[0]
        code = qs.get("code", [""])[0]
        state = qs.get("state", [""])[0]

        clear_cookie = "rso_oauth_state=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"
        cookies = http.cookies.SimpleCookie()
        raw_cookie = self.headers.get("Cookie", "")
        if raw_cookie:
            cookies.load(raw_cookie)
        expected_state = (
            urllib.parse.unquote(cookies["rso_oauth_state"].value)
            if "rso_oauth_state" in cookies
            else ""
        )

        if err_param:
            self._redirect_with_cookie(
                f"/#rso_status=error&rso_reason={urllib.parse.quote(err_param)}",
                set_cookie=clear_cookie,
            )
            return

        if not code or not state or not expected_state or state != expected_state:
            self._redirect_with_cookie(
                "/#rso_status=error&rso_reason=invalid_state",
                set_cookie=clear_cookie,
            )
            return

        client_id = os.environ.get("RIOT_RSO_CLIENT_ID", "").strip()
        client_secret = os.environ.get("RIOT_RSO_CLIENT_SECRET", "").strip()
        if not client_id or not client_secret:
            self._redirect_with_cookie("/#rso_status=unconfigured", set_cookie=clear_cookie)
            return

        redirect_uri = self._get_rso_redirect_uri()
        account_region = os.environ.get("RIOT_RSO_ACCOUNT_REGION", "europe").strip() or "europe"

        try:
            basic_raw = f"{client_id}:{client_secret}".encode("utf-8")
            basic_b64 = base64.b64encode(basic_raw).decode("ascii")
            token_body = urllib.parse.urlencode(
                {
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": redirect_uri,
                }
            ).encode("utf-8")
            token_req = urllib.request.Request(
                RIOT_TOKEN_URL,
                data=token_body,
                headers={
                    "Authorization": f"Basic {basic_b64}",
                    "Content-Type": "application/x-www-form-urlencoded",
                    "User-Agent": "ValKPTracker/1.0",
                },
                method="POST",
            )
            with urllib.request.urlopen(token_req, timeout=15) as t_resp:
                token_json = json.loads(t_resp.read().decode("utf-8"))

            access_token = token_json.get("access_token")
            if not access_token:
                raise RuntimeError("missing_access_token")

            account = None
            regions = []
            for reg in (account_region, "europe", "americas"):
                if reg not in regions:
                    regions.append(reg)

            for reg in regions:
                acc_req = urllib.request.Request(
                    f"https://{reg}.api.riotgames.com/riot/account/v1/accounts/me",
                    headers={
                        "Authorization": f"Bearer {access_token}",
                        "User-Agent": "ValKPTracker/1.0",
                    },
                    method="GET",
                )
                try:
                    with urllib.request.urlopen(acc_req, timeout=15) as a_resp:
                        cand = json.loads(a_resp.read().decode("utf-8"))
                        if cand and cand.get("puuid"):
                            account = cand
                            break
                except urllib.error.HTTPError:
                    continue

            if not account or not account.get("puuid"):
                self._redirect_with_cookie(
                    "/#rso_status=error&rso_reason=account_lookup_failed",
                    set_cookie=clear_cookie,
                )
                return

            frag = urllib.parse.urlencode(
                {
                    "rso_status": "linked",
                    "puuid": account.get("puuid", ""),
                    "gameName": account.get("gameName", ""),
                    "tagLine": account.get("tagLine", ""),
                }
            )
            self._redirect_with_cookie(f"/#{frag}", set_cookie=clear_cookie)
        except Exception as exc:
            self._redirect_with_cookie(
                f"/#rso_status=error&rso_reason={urllib.parse.quote(str(exc)[:120])}",
                set_cookie=clear_cookie,
            )

    def _send_json(self, status: int, payload: dict):
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, format, *args):
        sys.stdout.write(f"[ValKP] {self.address_string()} - {format % args}\n")


def get_lan_ip():
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        sock.close()
        return ip
    except Exception:
        return None


def main():
    load_dotenv_file()
    host = os.environ.get("HOST", "0.0.0.0").strip() or "0.0.0.0"
    os.makedirs(PUBLIC_DIR, exist_ok=True)
    init_db()
    server = ThreadingHTTPServer((host, PORT), TrackerHandler)
    lan_ip = get_lan_ip()
    print(f"Valorant KP Takipçisi çalışıyor: http://localhost:{PORT}")
    if lan_ip and lan_ip != "127.0.0.1":
        print(f"Aynı Wi-Fi / LAN diğer cihazlar: http://{lan_ip}:{PORT}")
    print(f"Yerel SQLite veritabanı: {DB_PATH}")
    print("Durdurmak için CTRL+C tuşlarına basın.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nSunucu kapatılıyor...")
        server.server_close()


if __name__ == "__main__":
    main()
