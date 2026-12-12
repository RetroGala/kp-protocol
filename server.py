#!/usr/bin/env python3
"""
Local web server + HenrikDev Valorant API CORS proxy + Discord Webhook proxy + SQLite persistent DB.
Requires only Python 3 standard library (no external packages needed).
"""

import base64
import datetime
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
        if clean_path.startswith("/api/henrik/"):
            self._proxy_henrik()
            return
        if clean_path == "/api/state":
            self._handle_get_state()
            return
        if clean_path == "/api/health":
            self._send_json(200, {"ok": True, "proxy": "henrikdev+discord+sqlite+supabase-config"})
            return
        super().do_GET()

    def do_POST(self):
        if self.path == "/api/discord-webhook":
            self._proxy_discord_webhook()
            return
        if self.path == "/api/discord-image":
            self._proxy_discord_image()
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
        user_key = self.headers.get("Authorization", "").strip()
        server_key = os.environ.get("HENRIK_API_KEY", "").strip()
        api_key = user_key or server_key
        if not api_key:
            self._send_json(400, {
                "error": "HenrikDev API anahtarı eksik.",
                "code": "SERVER_KEY_NOT_CONFIGURED",
            })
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

    def _proxy_discord_image(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 8 * 1024 * 1024:
                self._send_json(413 if length > 8 * 1024 * 1024 else 400, {"error": "Geçersiz veya çok büyük görsel boyutu."})
                return
            data = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
            webhook_url = str(data.get("webhookUrl", "")).strip()
            raw = base64.b64decode(data.get("dataBase64", ""), validate=True)
        except Exception:
            self._send_json(400, {"error": "Geçersiz istek gövdesi."})
            return
        if not webhook_url.startswith(DISCORD_PREFIXES) or not raw or len(raw) > 6 * 1024 * 1024:
            self._send_json(400 if len(raw) <= 6 * 1024 * 1024 else 413, {"error": "Geçerli bir Discord Webhook URL'si ve ≤6 MB görsel girilmelidir."})
            return

        filename = "".join(c if (c.isalnum() or c in "._-") else "_" for c in str(data.get("filename") or "kp-card.png"))
        boundary = "----kp" + secrets.token_hex(12)
        payload_json = json.dumps({
            "username": "KP // PROTOCOL",
            "content": str(data.get("content", "")),
            "attachments": [{"id": 0, "filename": filename}],
        })
        body = (
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"payload_json\"\r\n"
            f"Content-Type: application/json\r\n\r\n{payload_json}\r\n"
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"files[0]\"; filename=\"{filename}\"\r\n"
            f"Content-Type: image/png\r\n\r\n"
        ).encode("utf-8") + raw + f"\r\n--{boundary}--\r\n".encode("utf-8")

        req = urllib.request.Request(
            webhook_url,
            data=body,
            headers={
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "User-Agent": "ValKPTracker/1.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=20):
                self._send_json(200, {"ok": True})
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8", "ignore")
            self._send_json(e.code, {"error": f"Discord Webhook hatası ({e.code}): {err_body[:160]}"})
        except Exception as exc:
            self._send_json(502, {"error": f"Discord bağlantı hatası: {exc}"})

    def _handle_get_config(self):
        supabase_url = os.environ.get("SUPABASE_URL", "").strip()
        supabase_pub_key = (
            os.environ.get("SUPABASE_PUBLISHABLE_KEY", "").strip()
            or os.environ.get("SUPABASE_ANON_KEY", "").strip()
        )
        has_server_henrik_key = bool(os.environ.get("HENRIK_API_KEY", "").strip())
        self._send_json(
            200,
            {
                "ok": True,
                "supabaseUrl": supabase_url,
                "supabasePublishableKey": supabase_pub_key,
                "hasServerHenrikKey": has_server_henrik_key,
            },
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
