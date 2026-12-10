#!/usr/bin/env python3
"""NashMax account and auth API. Python 3 standard library only.

    python3 server/auth_server.py                       # dev mode on http://127.0.0.1:8788
    python3 server/auth_server.py --port 8788 --db /path/auth.sqlite3

Storage is one SQLite file. Passwords are hashed with scrypt (per-user salt). Access tokens are
HS256 JWTs (15 minutes) checked against a live session row, so sign-out takes effect at once.
Refresh tokens rotate on every use; replaying a spent refresh token revokes its session.

Modes (NASHMAX_AUTH_MODE):
  dev          default. Email is not sent: each message lands in the dev outbox
               (GET /api/auth/dev/outbox) and its code is echoed in the response as `dev`, so every
               flow can be tried at once. OAuth providers without credentials use a clearly labelled
               sandbox consent page served by this server instead of the real provider.
  production   requires NASHMAX_AUTH_SECRET and NASHMAX_SMTP_HOST. No outbox, no echoed codes, no
               sandbox providers: a provider without credentials is simply unavailable.

Environment:
  NASHMAX_AUTH_SECRET        HMAC key for tokens and codes (dev: generated and kept in the database)
  NASHMAX_AUTH_DB            SQLite path (default server/data/auth.sqlite3)
  NASHMAX_SITE_URL           Site base for email links and OAuth returns (default https://nashmax.com)
  NASHMAX_AUTH_PUBLIC_URL    This server's public base, used for OAuth redirect URIs
                             (default http://<host>:<port>)
  NASHMAX_AUTH_ORIGINS       Extra allowed browser origins, comma separated (e.g. a GitHub Pages origin)
  NASHMAX_SMTP_HOST / _PORT / _USER / _PASSWORD / _FROM / _STARTTLS (1 default)
  NASHMAX_<PROVIDER>_CLIENT_ID / _CLIENT_SECRET for GOOGLE, DISCORD, TWITCH, APPLE
      Twitch reuses the site's twitchClientId when NASHMAX_TWITCH_CLIENT_ID is unset.
      Apple: _CLIENT_ID is the Services ID; _CLIENT_SECRET is the ES256 client-secret JWT you
      generate from your .p8 key (valid up to six months).
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import html
import ipaddress
import json
import os
import re
import secrets
import smtplib
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from email.message import EmailMessage
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# ----------------------------------------------------------------------------- constants

ACCESS_TTL = 15 * 60
REFRESH_TTL_WEB = 30 * 24 * 3600
REFRESH_TTL_MAC = 90 * 24 * 3600
ROTATION_GRACE = 15                    # a second tab racing the same refresh gets "rotated", not a revoke
CODE_TTL = {"verify": 24 * 3600, "magic": 15 * 60, "reset": 30 * 60}
CODE_ATTEMPTS = 5
DESKTOP_CODE_TTL = 120
DESKTOP_REDIRECT = "nashmax://auth/callback"
# NashMax Capture desktop apps: session client -> (OS name in the session label, session kind, default device label)
DESKTOP_APPS = {
    "mac": ("macOS", "NashMax Capture for Mac", "Mac"),
    "windows": ("Windows", "NashMax Capture for Windows", "Windows PC"),
}
OAUTH_STATE_TTL = 10 * 60
HANDOFF_TTL = 60
MAX_BODY = 64 * 1024
SITE_TWITCH_CLIENT_ID = "cnx9e8dm11n5wtz0dvs862qng5h018"   # docs/assets/config.js twitchClientId

RIOT_REGIONS = {
    "NA": "North America", "EUW": "Europe West", "EUNE": "Europe Nordic & East", "KR": "Korea",
    "JP": "Japan", "BR": "Brazil", "LAN": "Latin America North", "LAS": "Latin America South",
    "OCE": "Oceania", "TR": "Türkiye", "RU": "Russia", "ME": "Middle East", "SEA": "Southeast Asia",
    "TW": "Taiwan", "VN": "Vietnam",
}

PROVIDERS = {
    "google": {
        "name": "Google", "pkce": True, "scope": "openid email profile",
        "authorize": "https://accounts.google.com/o/oauth2/v2/auth",
        "token": "https://oauth2.googleapis.com/token",
        "userinfo": "https://openidconnect.googleapis.com/v1/userinfo",
        "extra": {"prompt": "select_account"},
    },
    "discord": {
        "name": "Discord", "pkce": True, "scope": "identify email",
        "authorize": "https://discord.com/oauth2/authorize",
        "token": "https://discord.com/api/oauth2/token",
        "userinfo": "https://discord.com/api/users/@me",
        "extra": {"prompt": "none"},
    },
    "twitch": {
        "name": "Twitch", "pkce": False, "scope": "user:read:email",
        "authorize": "https://id.twitch.tv/oauth2/authorize",
        "token": "https://id.twitch.tv/oauth2/token",
        "userinfo": "https://api.twitch.tv/helix/users",
        "extra": {},
    },
    "apple": {
        "name": "Apple", "pkce": True, "scope": "name email",
        "authorize": "https://appleid.apple.com/auth/authorize",
        "token": "https://appleid.apple.com/auth/token",
        "userinfo": None,                     # identity comes from the id_token
        "extra": {"response_mode": "form_post"},
    },
}

COMMON_PASSWORDS = {
    "password", "password1", "password12", "password123", "1234567890", "12345678910", "qwertyuiop",
    "iloveyou12", "letmein123", "welcome123", "admin12345", "passw0rd12", "qwerty1234", "abc1234567",
    "1q2w3e4r5t", "teamfighttactics", "nashmax123", "tftpassword", "football12", "baseball12",
}

EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")
RIOT_RE = re.compile(r"^(?P<name>[^#]{3,16})#(?P<tag>[A-Za-z0-9]{2,5})$")


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, field: str | None = None, **extra):
        super().__init__(message)
        self.status, self.code, self.message, self.field, self.extra = status, code, message, field, extra


# ----------------------------------------------------------------------------- helpers

def now() -> int:
    return int(time.time())


def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def b64u_dec(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def sha256_hex(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def norm_email(raw) -> str:
    e = str(raw or "").strip().lower()
    if not EMAIL_RE.match(e) or len(e) > 254:
        raise ApiError(400, "invalid_email", "Enter a valid email address.", "email")
    return e


def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    n, r, p = 2 ** 14, 8, 1
    dk = hashlib.scrypt(pw.encode(), salt=salt, n=n, r=r, p=p, dklen=32)
    return f"scrypt${n}${r}${p}${b64u(salt)}${b64u(dk)}"


def check_password(pw: str, stored: str | None) -> bool:
    if not stored:
        # spend the same time either way so a missing account is not visible from timing
        hashlib.scrypt(b"x", salt=b"0" * 16, n=2 ** 14, r=8, p=1, dklen=32)
        return False
    try:
        _, n, r, p, salt, dk = stored.split("$")
        got = hashlib.scrypt(pw.encode(), salt=b64u_dec(salt), n=int(n), r=int(r), p=int(p), dklen=32)
        return hmac.compare_digest(got, b64u_dec(dk))
    except (ValueError, TypeError):
        return False


def password_problem(pw, email: str | None = None) -> str | None:
    if not isinstance(pw, str) or not pw:
        return "Choose a password."
    if len(pw) < 10:
        return "Use at least 10 characters."
    if len(pw) > 200:
        return "Use 200 characters or fewer."
    if pw.lower() in COMMON_PASSWORDS or len(set(pw)) < 4:
        return "That password is too easy to guess. Try a short phrase of unrelated words."
    if email:
        local = email.split("@")[0].lower()
        if len(local) >= 4 and local in pw.lower():
            return "Leave your email name out of the password."
    classes = sum(bool(re.search(p, pw)) for p in (r"[a-z]", r"[A-Z]", r"[0-9]", r"[^A-Za-z0-9]"))
    if len(pw) < 16 and classes < 2:
        return "Mix letters with numbers or symbols, or use 16+ characters."
    return None


def desktop_platform(body, default: str | None = "mac") -> str | None:
    """Which NashMax Capture build is asking: "platform" or "client" of "mac" | "windows" (a few aliases accepted).
    Returns `default` when neither names a desktop app (older Mac builds send nothing, so desktop routes default to "mac")."""
    body = body or {}
    for key in ("platform", "client"):
        v = str(body.get(key) or "").strip().lower()
        if v in ("mac", "macos", "darwin", "osx"):
            return "mac"
        if v in ("windows", "win", "win32", "win64"):
            return "windows"
    return default


def desktop_label(platform: str, device: str) -> str:
    return f"NashMax Capture ({DESKTOP_APPS[platform][0]}) · {device}"


def initials(name: str, email: str | None) -> str:
    parts = [p for p in re.split(r"[\s._-]+", name or "") if p]
    if len(parts) >= 2:
        return (parts[0][0] + parts[1][0]).upper()
    if parts:
        return parts[0][:2].upper()
    return (email or "?")[:2].upper()


def avatar_hue(seed: str) -> int:
    return int(hashlib.sha256(seed.encode()).hexdigest()[:4], 16) % 360


def parse_riot(raw_id, raw_region):
    rid = str(raw_id or "").strip()
    if not rid:
        return None, None, None
    m = RIOT_RE.match(rid)
    if not m:
        raise ApiError(400, "invalid_riot_id", "Riot ID looks like Name#TAG: 3–16 characters, then # and a 2–5 letter tag.", "riot_id")
    region = str(raw_region or "").strip().upper()
    if region not in RIOT_REGIONS:
        raise ApiError(400, "invalid_region", "Choose your Riot region.", "riot_region")
    return m.group("name").strip(), m.group("tag").upper(), region


# ----------------------------------------------------------------------------- config

class Config:
    def __init__(self, args):
        self.mode = os.environ.get("NASHMAX_AUTH_MODE", "dev").strip().lower()
        if self.mode not in ("dev", "production"):
            sys.exit("NASHMAX_AUTH_MODE must be dev or production")
        self.dev = self.mode == "dev"
        self.host, self.port = args.host, args.port
        self.db_path = args.db or os.environ.get("NASHMAX_AUTH_DB") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "auth.sqlite3")
        self.site_url = os.environ.get("NASHMAX_SITE_URL", "https://nashmax.com").rstrip("/")
        self.public_url = os.environ.get("NASHMAX_AUTH_PUBLIC_URL", f"http://{'127.0.0.1' if self.host in ('0.0.0.0', '::') else self.host}:{self.port}").rstrip("/")
        self.extra_origins = {o.strip().rstrip("/") for o in os.environ.get("NASHMAX_AUTH_ORIGINS", "").split(",") if o.strip()}
        self.smtp = {
            "host": os.environ.get("NASHMAX_SMTP_HOST", ""),
            "port": int(os.environ.get("NASHMAX_SMTP_PORT", "587")),
            "user": os.environ.get("NASHMAX_SMTP_USER", ""),
            "password": os.environ.get("NASHMAX_SMTP_PASSWORD", ""),
            "from": os.environ.get("NASHMAX_SMTP_FROM", "NashMax <account@nashmax.com>"),
            "starttls": os.environ.get("NASHMAX_SMTP_STARTTLS", "1") != "0",
        }
        self.secret_env = os.environ.get("NASHMAX_AUTH_SECRET", "")
        self.providers = {}
        for key in PROVIDERS:
            cid = os.environ.get(f"NASHMAX_{key.upper()}_CLIENT_ID", "") or (SITE_TWITCH_CLIENT_ID if key == "twitch" else "")
            secret = os.environ.get(f"NASHMAX_{key.upper()}_CLIENT_SECRET", "")
            live = bool(cid and secret)
            self.providers[key] = {"client_id": cid, "client_secret": secret,
                                   "status": "live" if live else ("sandbox" if self.dev else "off")}
        if not self.dev:
            missing = [n for n, v in (("NASHMAX_AUTH_SECRET", self.secret_env), ("NASHMAX_SMTP_HOST", self.smtp["host"])) if not v]
            if missing:
                sys.exit("production mode needs " + ", ".join(missing))


# ----------------------------------------------------------------------------- database

SCHEMA = """
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE, email_verified INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT, display_name TEXT NOT NULL, riot_name TEXT, riot_tag TEXT, riot_region TEXT,
  plan TEXT NOT NULL DEFAULT 'free', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client TEXT NOT NULL, device_label TEXT NOT NULL, user_agent TEXT, ip TEXT,
  refresh_hash TEXT NOT NULL, prev_refresh_hash TEXT, rotated_at INTEGER,
  created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS codes (
  id TEXT PRIMARY KEY, email TEXT NOT NULL, user_id TEXT, purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL, token_hash TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER);
CREATE INDEX IF NOT EXISTS codes_email ON codes(email, purpose);
CREATE TABLE IF NOT EXISTS identities (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL, subject TEXT NOT NULL, username TEXT, email TEXT, sandbox INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, UNIQUE (provider, subject), UNIQUE (user_id, provider));
CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY, provider TEXT NOT NULL, verifier TEXT NOT NULL, nonce TEXT NOT NULL,
  mode TEXT NOT NULL, user_id TEXT, return_to TEXT NOT NULL, client TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS handoffs (
  code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, client TEXT NOT NULL, label TEXT NOT NULL,
  provider TEXT NOT NULL, created_at INTEGER NOT NULL, used_at INTEGER);
CREATE TABLE IF NOT EXISTS desktop_codes (
  code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge TEXT NOT NULL, state TEXT NOT NULL, redirect_uri TEXT NOT NULL, device_label TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'mac',
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT, to_email TEXT NOT NULL, purpose TEXT NOT NULL, subject TEXT NOT NULL,
  body TEXT NOT NULL, code TEXT, link TEXT, created_at INTEGER NOT NULL);
"""


class Store:
    def __init__(self, path: str):
        self.path = path
        os.makedirs(os.path.dirname(os.path.abspath(path)) or ".", exist_ok=True)
        with self.conn() as c:
            c.executescript(SCHEMA)
            # databases made before the Windows app have no desktop_codes.platform: every code there was a Mac's
            if "platform" not in {r["name"] for r in c.execute("PRAGMA table_info(desktop_codes)")}:
                c.execute("ALTER TABLE desktop_codes ADD COLUMN platform TEXT NOT NULL DEFAULT 'mac'")

    def conn(self) -> sqlite3.Connection:
        c = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        c.row_factory = sqlite3.Row
        c.execute("PRAGMA foreign_keys = ON")
        c.execute("PRAGMA busy_timeout = 5000")
        return c

    def secret(self, env_secret: str) -> bytes:
        if env_secret:
            return env_secret.encode()
        with self.conn() as c:
            row = c.execute("SELECT v FROM settings WHERE k='secret'").fetchone()
            if row:
                return row["v"].encode()
            s = secrets.token_urlsafe(48)
            c.execute("INSERT INTO settings (k, v) VALUES ('secret', ?)", (s,))
            return s.encode()


# ----------------------------------------------------------------------------- rate limiting

class RateLimiter:
    def __init__(self):
        self.lock = threading.Lock()
        self.hits: dict[str, list[float]] = {}

    def check(self, key: str, limit: int, window: int, message: str):
        t = time.time()
        with self.lock:
            q = [x for x in self.hits.get(key, []) if t - x < window]
            if len(q) >= limit:
                retry = int(window - (t - q[0])) + 1
                self.hits[key] = q
                raise ApiError(429, "rate_limited", message.format(minutes=max(1, round(retry / 60))), retry_after=retry)
            q.append(t)
            self.hits[key] = q

    def clear(self, key: str):
        with self.lock:
            self.hits.pop(key, None)


# ----------------------------------------------------------------------------- the service

class Auth:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.store = Store(cfg.db_path)
        self.secret = self.store.secret(cfg.secret_env)
        self.rl = RateLimiter()

    # --- tokens
    def jwt(self, payload: dict) -> str:
        head = b64u(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
        body = b64u(json.dumps(payload, separators=(",", ":")).encode())
        sig = b64u(hmac.new(self.secret, f"{head}.{body}".encode(), hashlib.sha256).digest())
        return f"{head}.{body}.{sig}"

    def jwt_verify(self, token: str) -> dict | None:
        try:
            head, body, sig = token.split(".")
            want = b64u(hmac.new(self.secret, f"{head}.{body}".encode(), hashlib.sha256).digest())
            if not hmac.compare_digest(want, sig):
                return None
            if json.loads(b64u_dec(head)).get("alg") != "HS256":
                return None
            p = json.loads(b64u_dec(body))
            if p.get("iss") != "nashmax" or p.get("aud") != "nashmax" or int(p.get("exp", 0)) < now():
                return None
            return p
        except (ValueError, json.JSONDecodeError):
            return None

    def keyed(self, *parts: str) -> str:
        return hmac.new(self.secret, ":".join(parts).encode(), hashlib.sha256).hexdigest()

    # --- users
    def user_json(self, c, u) -> dict:
        ids = c.execute("SELECT provider, username, email, sandbox, created_at FROM identities WHERE user_id=? ORDER BY created_at", (u["id"],)).fetchall()
        riot = None
        if u["riot_name"]:
            riot = {"game_name": u["riot_name"], "tag_line": u["riot_tag"], "region": u["riot_region"],
                    "region_name": RIOT_REGIONS.get(u["riot_region"], u["riot_region"]),
                    "riot_id": f"{u['riot_name']}#{u['riot_tag']}", "verified": False}
        return {
            "id": u["id"], "email": u["email"], "email_verified": bool(u["email_verified"]),
            "display_name": u["display_name"], "initials": initials(u["display_name"], u["email"]),
            "avatar_hue": avatar_hue(u["id"]), "riot": riot,
            "plan": {"tier": u["plan"], "name": {"free": "Free"}.get(u["plan"], u["plan"].title())},
            "has_password": bool(u["password_hash"]),
            "connections": [{"provider": i["provider"], "username": i["username"], "email": i["email"],
                             "sandbox": bool(i["sandbox"]), "linked_at": i["created_at"]} for i in ids],
            "created_at": u["created_at"],
        }

    def get_user(self, c, uid):
        u = c.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        if not u:
            raise ApiError(401, "unauthorized", "Your session ended. Sign in again.")
        return u

    def create_user(self, c, email, display_name, password_hash=None, verified=False, riot=(None, None, None)):
        uid = "u_" + uuid.uuid4().hex[:20]
        t = now()
        c.execute("INSERT INTO users (id, email, email_verified, password_hash, display_name, riot_name, riot_tag, riot_region, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                  (uid, email, int(verified), password_hash, display_name, riot[0], riot[1], riot[2], t, t))
        return self.get_user(c, uid)

    # --- sessions
    def new_session(self, c, uid, client, label, req) -> dict:
        sid = "s_" + uuid.uuid4().hex[:20]
        secret = secrets.token_urlsafe(32)
        t = now()
        ttl = REFRESH_TTL_MAC if client in DESKTOP_APPS else REFRESH_TTL_WEB
        c.execute("INSERT INTO sessions (id, user_id, client, device_label, user_agent, ip, refresh_hash, created_at, last_seen, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                  (sid, uid, client, label[:80], (req.headers.get("User-Agent") or "")[:300], req.client_ip, sha256_hex(secret), t, t, t + ttl))
        return self.tokens(c, uid, sid, secret, client)

    def tokens(self, c, uid, sid, secret, client) -> dict:
        t = now()
        access = self.jwt({"iss": "nashmax", "aud": "nashmax", "sub": uid, "sid": sid, "cli": client, "iat": t, "exp": t + ACCESS_TTL})
        return {"access_token": access, "token_type": "Bearer", "expires_in": ACCESS_TTL,
                "refresh_token": f"nmr_{sid}.{secret}", "session_id": sid,
                "user": self.user_json(c, self.get_user(c, uid))}

    def web_label(self, req, body) -> tuple[str, str]:
        plat = desktop_platform(body, None)
        if plat:
            dev = re.sub(r"[\x00-\x1f]", "", str(body.get("device_label") or "")).strip()[:40] or DESKTOP_APPS[plat][2]
            return plat, desktop_label(plat, dev)
        ua = req.headers.get("User-Agent") or ""
        browser = next((n for k, n in (("Edg/", "Edge"), ("OPR/", "Opera"), ("Firefox/", "Firefox"), ("Chrome/", "Chrome"), ("Safari/", "Safari")) if k in ua), "Web browser")
        osname = next((n for k, n in (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Mac OS X", "macOS"), ("Windows", "Windows"), ("Linux", "Linux")) if k in ua), "")
        return "web", f"{browser} on {osname}" if osname else browser

    def auth(self, c, req) -> tuple:
        h = req.headers.get("Authorization") or ""
        if not h.startswith("Bearer "):
            raise ApiError(401, "unauthorized", "Sign in to continue.")
        p = self.jwt_verify(h[7:].strip())
        if not p:
            raise ApiError(401, "token_expired", "Your session expired. Refreshing…")
        s = c.execute("SELECT * FROM sessions WHERE id=? AND user_id=?", (p["sid"], p["sub"])).fetchone()
        if not s or s["revoked_at"] or s["expires_at"] < now():
            raise ApiError(401, "session_revoked", "This session was signed out. Sign in again.")
        if now() - s["last_seen"] > 60:
            c.execute("UPDATE sessions SET last_seen=?, ip=? WHERE id=?", (now(), req.client_ip, s["id"]))
        return self.get_user(c, p["sub"]), s

    # --- email
    def send(self, c, to, purpose, subject, text, code=None, link=None) -> dict | None:
        c.execute("DELETE FROM outbox WHERE created_at < ?", (now() - 24 * 3600,))
        if self.cfg.dev:
            c.execute("INSERT INTO outbox (to_email, purpose, subject, body, code, link, created_at) VALUES (?,?,?,?,?,?,?)",
                      (to, purpose, subject, text, code, link, now()))
            return {"to": to, "purpose": purpose, "code": code, "link": link,
                    "note": "Dev mode: email is not sent. The code is shown here and in GET /api/auth/dev/outbox."}
        msg = EmailMessage()
        msg["From"], msg["To"], msg["Subject"] = self.cfg.smtp["from"], to, subject
        msg.set_content(text)
        s = self.cfg.smtp
        try:
            with smtplib.SMTP(s["host"], s["port"], timeout=15) as smtp:
                if s["starttls"]:
                    smtp.starttls()
                if s["user"]:
                    smtp.login(s["user"], s["password"])
                smtp.send_message(msg)
        except (OSError, smtplib.SMTPException) as e:
            print(f"smtp error: {e}", file=sys.stderr)
            raise ApiError(502, "email_failed", "We couldn't send the email just now. Try again in a minute.")
        return None

    def site_base(self, req) -> str:
        o = (req.headers.get("Origin") or "").rstrip("/")
        return o if o and self.origin_ok(o) and o != "null" else self.cfg.site_url

    def issue_code(self, c, req, email, purpose, uid=None) -> dict | None:
        c.execute("UPDATE codes SET used_at=? WHERE email=? AND purpose=? AND used_at IS NULL", (now(), email, purpose))
        code = f"{secrets.randbelow(10 ** 6):06d}"
        token = secrets.token_urlsafe(24)
        c.execute("INSERT INTO codes (id, email, user_id, purpose, code_hash, token_hash, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)",
                  ("c_" + uuid.uuid4().hex[:20], email, uid, purpose, self.keyed(purpose, email, code), sha256_hex(token), now(), now() + CODE_TTL[purpose]))
        q = urllib.parse.urlencode({"flow": purpose, "email": email, "token": token})
        link = f"{self.site_base(req)}/account/?{q}"
        mins = CODE_TTL[purpose] // 60
        copy = {
            "verify": ("Confirm your NashMax email", f"Your NashMax confirmation code is {code}.\n\nOr open this link:\n{link}\n\nIt works for 24 hours."),
            "magic": ("Your NashMax sign-in code", f"Your NashMax sign-in code is {code}.\n\nOr open this link to sign in:\n{link}\n\nIt works for {mins} minutes. If you didn't ask for it, ignore this email."),
            "reset": ("Reset your NashMax password", f"Your NashMax password reset code is {code}.\n\nOr open this link to choose a new password:\n{link}\n\nIt works for {mins} minutes. If you didn't ask for it, your password stays as it is."),
        }[purpose]
        return self.send(c, email, purpose, copy[0], copy[1], code, link)

    def use_code(self, c, purpose, email=None, code=None, token=None):
        """Returns the code row once, or raises. Codes allow CODE_ATTEMPTS wrong guesses."""
        t = now()
        if token:
            row = c.execute("SELECT * FROM codes WHERE token_hash=? AND purpose=?", (sha256_hex(str(token)), purpose)).fetchone()
        else:
            email = norm_email(email)
            code = re.sub(r"\D", "", str(code or ""))
            if len(code) != 6:
                raise ApiError(400, "invalid_code", "Enter the 6-digit code from the email.", "code")
            row = c.execute("SELECT * FROM codes WHERE email=? AND purpose=? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1", (email, purpose)).fetchone()
            if row and not hmac.compare_digest(row["code_hash"], self.keyed(purpose, email, code)):
                attempts = row["attempts"] + 1
                c.execute("UPDATE codes SET attempts=?, used_at=CASE WHEN ? >= ? THEN ? ELSE used_at END WHERE id=?",
                          (attempts, attempts, CODE_ATTEMPTS, t, row["id"]))
                left = CODE_ATTEMPTS - attempts
                raise ApiError(400, "invalid_code", f"That code doesn't match. {left} {'try' if left == 1 else 'tries'} left." if left > 0 else "Too many wrong codes. Ask for a new one.", "code")
        if not row or row["used_at"] or row["expires_at"] < t:
            raise ApiError(400, "code_expired", "That code or link has expired or was already used. Ask for a new one.", "code")
        c.execute("UPDATE codes SET used_at=? WHERE id=?", (t, row["id"]))
        return row

    # --- origins
    def origin_ok(self, origin: str) -> bool:
        if not origin:
            return False
        if origin == "null":
            return self.cfg.dev            # pages opened from disk
        if origin.rstrip("/") in self.cfg.extra_origins:
            return True
        try:
            u = urllib.parse.urlsplit(origin)
        except ValueError:
            return False
        host = (u.hostname or "").lower()
        if u.scheme == "https" and (host == "nashmax.com" or host.endswith(".nashmax.com") or host.endswith(".ts.net")):
            return True
        if u.scheme in ("http", "https"):
            if host in ("localhost", "127.0.0.1", "::1"):
                return True
            try:
                if ipaddress.ip_address(host) in ipaddress.ip_network("100.64.0.0/10"):
                    return True        # Tailscale
            except ValueError:
                pass
        return False

    def safe_return(self, url: str) -> str:
        try:
            u = urllib.parse.urlsplit(str(url or ""))
        except ValueError:
            u = None
        if u and u.scheme and u.netloc and self.origin_ok(f"{u.scheme}://{u.netloc}"):
            return urllib.parse.urlunsplit((u.scheme, u.netloc, u.path, u.query, ""))
        return self.cfg.site_url + "/account/"


# ----------------------------------------------------------------------------- routes

class Routes:
    def __init__(self, a: Auth):
        self.a = a
        self.table = [
            ("GET", r"/api/auth/health", self.health),
            ("POST", r"/api/auth/register", self.register),
            ("POST", r"/api/auth/login", self.login),
            ("POST", r"/api/auth/magic/request", self.magic_request),
            ("POST", r"/api/auth/magic/verify", self.magic_verify),
            ("POST", r"/api/auth/verify-email", self.verify_email),
            ("POST", r"/api/auth/verify-email/resend", self.verify_resend),
            ("POST", r"/api/auth/password/forgot", self.forgot),
            ("POST", r"/api/auth/password/reset", self.reset),
            ("POST", r"/api/auth/password/change", self.change_password),
            ("POST", r"/api/auth/refresh", self.refresh),
            ("POST", r"/api/auth/logout", self.logout),
            ("POST", r"/api/auth/logout-all", self.logout_all),
            ("GET", r"/api/auth/me", self.me),
            ("PATCH", r"/api/auth/me", self.me_patch),
            ("DELETE", r"/api/auth/me", self.me_delete),
            ("GET", r"/api/auth/sessions", self.sessions),
            ("DELETE", r"/api/auth/sessions/(?P<sid>[A-Za-z0-9_]+)", self.session_revoke),
            ("GET", r"/api/auth/connections", self.connections),
            ("POST", r"/api/auth/connections", self.connection_add),
            ("DELETE", r"/api/auth/connections/(?P<provider>[a-z]+)", self.connection_remove),
            ("POST", r"/api/auth/oauth/(?P<provider>[a-z]+)/start", self.oauth_start),
            ("GET", r"/api/auth/oauth/(?P<provider>[a-z]+)/callback", self.oauth_callback),
            ("POST", r"/api/auth/oauth/(?P<provider>[a-z]+)/callback", self.oauth_callback),
            ("GET", r"/api/auth/oauth/sandbox", self.sandbox_page),
            ("POST", r"/api/auth/oauth/sandbox", self.sandbox_submit),
            ("POST", r"/api/auth/oauth/complete", self.oauth_complete),
            ("POST", r"/api/auth/desktop/authorize", self.desktop_authorize),
            ("POST", r"/api/auth/desktop/token", self.desktop_token),
            ("GET", r"/api/auth/dev/outbox", self.outbox),
        ]
        self.compiled = [(m, re.compile("^" + p + "$"), f) for m, p, f in self.table]

    # --- meta
    def health(self, req, c, body):
        return {"ok": True, "service": "nashmax-auth", "mode": self.a.cfg.mode,
                "email": "smtp" if self.a.cfg.smtp["host"] else "dev-outbox",
                "providers": {k: v["status"] for k, v in self.a.cfg.providers.items()},
                "riot_regions": RIOT_REGIONS, "desktop_redirect": DESKTOP_REDIRECT, "time": now()}

    def outbox(self, req, c, body):
        if not self.a.cfg.dev:
            raise ApiError(404, "not_found", "Not found.")
        email = (req.query.get("email") or [""])[0].strip().lower()
        rows = c.execute("SELECT to_email, purpose, subject, body, code, link, created_at FROM outbox WHERE (?='' OR to_email=?) ORDER BY id DESC LIMIT 20", (email, email)).fetchall()
        return {"messages": [dict(r) for r in rows]}

    # --- registration and sign-in
    def register(self, req, c, body):
        a = self.a
        a.rl.check(f"register:{req.client_ip}", 10, 3600, "Too many new accounts from this network. Try again in {minutes} min.")
        email = norm_email(body.get("email"))
        name = str(body.get("display_name") or "").strip()
        if not name or len(name) > 40:
            raise ApiError(400, "invalid_name", "Enter a display name up to 40 characters.", "display_name")
        pw = body.get("password")
        problem = password_problem(pw, email)
        if problem:
            raise ApiError(400, "weak_password", problem, "password")
        riot = parse_riot(body.get("riot_id"), body.get("riot_region"))
        if c.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
            raise ApiError(409, "email_taken", "An account already uses this email. Sign in, or reset the password.", "email")
        c.execute("BEGIN IMMEDIATE")
        try:
            u = a.create_user(c, email, name, hash_password(pw), False, riot)
            dev = a.issue_code(c, req, email, "verify", u["id"])
            client, label = a.web_label(req, body)
            out = a.new_session(c, u["id"], client, label, req)
            c.execute("COMMIT")
        except Exception:
            c.execute("ROLLBACK")
            raise
        out["verification_sent"] = True
        if dev:
            out["dev"] = dev
        return out

    def login(self, req, c, body):
        a = self.a
        email = norm_email(body.get("email"))
        a.rl.check(f"login-ip:{req.client_ip}", 30, 900, "Too many sign-in attempts. Try again in {minutes} min.")
        a.rl.check(f"login:{email}", 8, 900, "Too many attempts for this account. Wait {minutes} min, or reset your password.")
        u = c.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
        if not check_password(str(body.get("password") or ""), u["password_hash"] if u else None):
            if u and not u["password_hash"]:
                raise ApiError(401, "no_password", "This account signs in with an email code or a connected account. Use “Email me a code”, or set a password with “Forgot password”.")
            raise ApiError(401, "bad_credentials", "Email or password is incorrect.")
        a.rl.clear(f"login:{email}")
        client, label = a.web_label(req, body)
        return a.new_session(c, u["id"], client, label, req)

    def magic_request(self, req, c, body):
        a = self.a
        email = norm_email(body.get("email"))
        a.rl.check(f"magic:{email}", 5, 900, "We've sent several codes already. Try again in {minutes} min.")
        a.rl.check(f"magic-ip:{req.client_ip}", 20, 900, "Too many requests. Try again in {minutes} min.")
        u = c.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()
        out = {"ok": True, "message": f"If {email} has a NashMax account, a sign-in code is on its way."}
        if u:
            dev = a.issue_code(c, req, email, "magic", u["id"])
            if dev:
                out["dev"] = dev
        elif a.cfg.dev:
            out["dev"] = {"to": email, "code": None, "note": "Dev mode: no account uses this email, so nothing was sent. Create an account first."}
        return out

    def magic_verify(self, req, c, body):
        a = self.a
        a.rl.check(f"magic-verify-ip:{req.client_ip}", 30, 900, "Too many attempts. Try again in {minutes} min.")
        row = a.use_code(c, "magic", body.get("email"), body.get("code"), body.get("token"))
        u = c.execute("SELECT * FROM users WHERE email=?", (row["email"],)).fetchone()
        if not u:
            raise ApiError(400, "code_expired", "That account no longer exists.")
        c.execute("UPDATE users SET email_verified=1, updated_at=? WHERE id=?", (now(), u["id"]))
        client, label = a.web_label(req, body)
        return a.new_session(c, u["id"], client, label, req)

    def verify_email(self, req, c, body):
        a = self.a
        a.rl.check(f"verify-ip:{req.client_ip}", 30, 900, "Too many attempts. Try again in {minutes} min.")
        if body.get("token"):
            row = a.use_code(c, "verify", token=body.get("token"))
            email = row["email"]
        else:
            u, _ = a.auth(c, req)
            email = u["email"]
            if not email:
                raise ApiError(400, "no_email", "Add an email to your account first.")
            a.use_code(c, "verify", email, body.get("code"))
        c.execute("UPDATE users SET email_verified=1, updated_at=? WHERE email=?", (now(), email))
        u = c.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
        return {"ok": True, "email": email, "user": a.user_json(c, u) if u else None}

    def verify_resend(self, req, c, body):
        a = self.a
        u, _ = a.auth(c, req)
        if u["email_verified"]:
            return {"ok": True, "already_verified": True}
        a.rl.check(f"verify-send:{u['id']}", 5, 3600, "We've sent several codes already. Try again in {minutes} min.")
        dev = a.issue_code(c, req, u["email"], "verify", u["id"])
        return {"ok": True, **({"dev": dev} if dev else {})}

    # --- passwords
    def forgot(self, req, c, body):
        a = self.a
        email = norm_email(body.get("email"))
        a.rl.check(f"forgot:{email}", 5, 3600, "We've sent several reset codes already. Try again in {minutes} min.")
        a.rl.check(f"forgot-ip:{req.client_ip}", 20, 3600, "Too many requests. Try again in {minutes} min.")
        u = c.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()
        out = {"ok": True, "message": f"If {email} has a NashMax account, a reset code is on its way."}
        if u:
            dev = a.issue_code(c, req, email, "reset", u["id"])
            if dev:
                out["dev"] = dev
        elif a.cfg.dev:
            out["dev"] = {"to": email, "code": None, "note": "Dev mode: no account uses this email, so nothing was sent."}
        return out

    def reset(self, req, c, body):
        a = self.a
        a.rl.check(f"reset-ip:{req.client_ip}", 30, 900, "Too many attempts. Try again in {minutes} min.")
        pw = body.get("password")
        # check the password before spending the code, so a weak choice doesn't burn it
        email_hint = str(body.get("email") or "").strip().lower() or None
        problem = password_problem(pw, email_hint)
        if problem:
            raise ApiError(400, "weak_password", problem, "password")
        row = a.use_code(c, "reset", body.get("email"), body.get("code"), body.get("token"))
        u = c.execute("SELECT * FROM users WHERE email=?", (row["email"],)).fetchone()
        if not u:
            raise ApiError(400, "code_expired", "That account no longer exists.")
        problem = password_problem(pw, u["email"])
        if problem:
            raise ApiError(400, "weak_password", problem, "password")
        c.execute("UPDATE users SET password_hash=?, email_verified=1, updated_at=? WHERE id=?", (hash_password(pw), now(), u["id"]))
        revoked = c.execute("UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL", (now(), u["id"])).rowcount
        a.rl.clear(f"login:{u['email']}")
        client, label = a.web_label(req, body)
        out = a.new_session(c, u["id"], client, label, req)
        out["sessions_revoked"] = revoked
        return out

    def change_password(self, req, c, body):
        a = self.a
        u, s = a.auth(c, req)
        a.rl.check(f"change:{u['id']}", 8, 900, "Too many attempts. Try again in {minutes} min.")
        if u["password_hash"] and not check_password(str(body.get("current_password") or ""), u["password_hash"]):
            raise ApiError(400, "bad_password", "Your current password is incorrect.", "current_password")
        pw = body.get("new_password")
        problem = password_problem(pw, u["email"])
        if problem:
            raise ApiError(400, "weak_password", problem, "new_password")
        if u["password_hash"] and check_password(pw, u["password_hash"]):
            raise ApiError(400, "same_password", "Choose a password you haven't used here.", "new_password")
        c.execute("UPDATE users SET password_hash=?, updated_at=? WHERE id=?", (hash_password(pw), now(), u["id"]))
        revoked = c.execute("UPDATE sessions SET revoked_at=? WHERE user_id=? AND id<>? AND revoked_at IS NULL", (now(), u["id"], s["id"])).rowcount
        return {"ok": True, "sessions_revoked": revoked, "user": a.user_json(c, a.get_user(c, u["id"]))}

    # --- sessions
    def refresh(self, req, c, body):
        a = self.a
        rt = str(body.get("refresh_token") or "")
        m = re.match(r"^nmr_(s_[a-f0-9]{20})\.([A-Za-z0-9_-]{20,})$", rt)
        if not m:
            raise ApiError(401, "invalid_refresh", "Sign in again.")
        sid, secret = m.group(1), m.group(2)
        c.execute("BEGIN IMMEDIATE")
        try:
            s = c.execute("SELECT * FROM sessions WHERE id=?", (sid,)).fetchone()
            if not s or s["revoked_at"] or s["expires_at"] < now():
                raise ApiError(401, "session_revoked", "This session was signed out. Sign in again.")
            h = sha256_hex(secret)
            if not hmac.compare_digest(h, s["refresh_hash"]):
                if s["prev_refresh_hash"] and hmac.compare_digest(h, s["prev_refresh_hash"]):
                    if now() - (s["rotated_at"] or 0) <= ROTATION_GRACE:
                        raise ApiError(409, "rotated", "Another window refreshed this session. Reload the stored tokens.")
                    c.execute("UPDATE sessions SET revoked_at=? WHERE id=?", (now(), sid))
                    c.execute("COMMIT")
                    raise ApiError(401, "refresh_reused", "This session was signed out for safety because an old token was reused. Sign in again.")
                raise ApiError(401, "invalid_refresh", "Sign in again.")
            new = secrets.token_urlsafe(32)
            ttl = REFRESH_TTL_MAC if s["client"] in DESKTOP_APPS else REFRESH_TTL_WEB
            c.execute("UPDATE sessions SET prev_refresh_hash=refresh_hash, refresh_hash=?, rotated_at=?, last_seen=?, ip=?, expires_at=? WHERE id=?",
                      (sha256_hex(new), now(), now(), req.client_ip, now() + ttl, sid))
            out = a.tokens(c, s["user_id"], sid, new, s["client"])
            c.execute("COMMIT")
            return out
        except ApiError:
            if c.in_transaction:
                c.execute("ROLLBACK")
            raise

    def logout(self, req, c, body):
        a = self.a
        sid = None
        try:
            _, s = a.auth(c, req)
            sid = s["id"]
        except ApiError:
            m = re.match(r"^nmr_(s_[a-f0-9]{20})\.(.+)$", str(body.get("refresh_token") or ""))
            if m:
                row = c.execute("SELECT id, refresh_hash FROM sessions WHERE id=?", (m.group(1),)).fetchone()
                if row and hmac.compare_digest(row["refresh_hash"], sha256_hex(m.group(2))):
                    sid = row["id"]
        if sid:
            c.execute("UPDATE sessions SET revoked_at=? WHERE id=? AND revoked_at IS NULL", (now(), sid))
        return {"ok": True}

    def logout_all(self, req, c, body):
        u, s = self.a.auth(c, req)
        keep = bool(body.get("keep_current"))
        n = c.execute("UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL AND (?=0 OR id<>?)", (now(), u["id"], int(keep), s["id"])).rowcount
        return {"ok": True, "sessions_revoked": n}

    def sessions(self, req, c, body):
        u, s = self.a.auth(c, req)
        rows = c.execute("SELECT id, client, device_label, ip, created_at, last_seen FROM sessions WHERE user_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY last_seen DESC", (u["id"], now())).fetchall()
        return {"sessions": [{"id": r["id"], "client": r["client"],
                              "kind": DESKTOP_APPS[r["client"]][1] if r["client"] in DESKTOP_APPS else "Web browser",
                              "device_label": r["device_label"], "ip": r["ip"], "created_at": r["created_at"],
                              "last_seen": r["last_seen"], "current": r["id"] == s["id"]} for r in rows]}

    def session_revoke(self, req, c, body, sid):
        u, s = self.a.auth(c, req)
        n = c.execute("UPDATE sessions SET revoked_at=? WHERE id=? AND user_id=? AND revoked_at IS NULL", (now(), sid, u["id"])).rowcount
        if not n:
            raise ApiError(404, "not_found", "That session is already signed out.")
        return {"ok": True, "current": sid == s["id"]}

    # --- profile
    def me(self, req, c, body):
        u, s = self.a.auth(c, req)
        return {"user": self.a.user_json(c, u), "session": {"id": s["id"], "client": s["client"], "device_label": s["device_label"]}}

    def me_patch(self, req, c, body):
        a = self.a
        u, _ = a.auth(c, req)
        sets, vals, out = [], [], {}
        if "display_name" in body:
            name = str(body.get("display_name") or "").strip()
            if not name or len(name) > 40:
                raise ApiError(400, "invalid_name", "Enter a display name up to 40 characters.", "display_name")
            sets.append("display_name=?"); vals.append(name)
        if "riot_id" in body or "riot_region" in body:
            rn, rt, rr = parse_riot(body.get("riot_id", f"{u['riot_name']}#{u['riot_tag']}" if u["riot_name"] else ""),
                                    body.get("riot_region", u["riot_region"]))
            sets += ["riot_name=?", "riot_tag=?", "riot_region=?"]; vals += [rn, rt, rr]
        if "email" in body and str(body.get("email") or "").strip().lower() != (u["email"] or ""):
            email = norm_email(body.get("email"))
            if u["password_hash"] and not check_password(str(body.get("password") or ""), u["password_hash"]):
                raise ApiError(400, "bad_password", "Enter your current password to change your email.", "password")
            if c.execute("SELECT 1 FROM users WHERE email=? AND id<>?", (email, u["id"])).fetchone():
                raise ApiError(409, "email_taken", "Another account already uses this email.", "email")
            sets += ["email=?", "email_verified=0"]; vals.append(email)
            out["verification_sent"] = True
        if not sets:
            raise ApiError(400, "nothing_to_change", "Nothing to save.")
        c.execute(f"UPDATE users SET {', '.join(sets)}, updated_at=? WHERE id=?", (*vals, now(), u["id"]))
        u = a.get_user(c, u["id"])
        if out.get("verification_sent"):
            dev = a.issue_code(c, req, u["email"], "verify", u["id"])
            if dev:
                out["dev"] = dev
        out["user"] = a.user_json(c, u)
        return out

    def me_delete(self, req, c, body):
        a = self.a
        u, _ = a.auth(c, req)
        if u["password_hash"]:
            if not check_password(str(body.get("password") or ""), u["password_hash"]):
                raise ApiError(400, "bad_password", "Enter your password to delete the account.", "password")
        elif str(body.get("confirm") or "").strip().upper() != "DELETE":
            raise ApiError(400, "confirm_required", "Type DELETE to confirm.", "confirm")
        for t in ("sessions", "identities", "desktop_codes", "handoffs"):
            c.execute(f"DELETE FROM {t} WHERE user_id=?", (u["id"],))
        if u["email"]:
            c.execute("DELETE FROM codes WHERE email=?", (u["email"],))
            c.execute("DELETE FROM outbox WHERE to_email=?", (u["email"],))
        c.execute("DELETE FROM users WHERE id=?", (u["id"],))
        return {"ok": True, "deleted": True}

    # --- connections
    def connections(self, req, c, body):
        u, _ = self.a.auth(c, req)
        return self.connections_json(c, u)

    def connections_json(self, c, u):
        user = self.a.user_json(c, u)
        linked = {x["provider"]: x for x in user["connections"]}
        items = []
        for key, p in PROVIDERS.items():
            st = self.a.cfg.providers[key]["status"]
            items.append({"provider": key, "name": p["name"], "status": st, "linked": key in linked,
                          "username": linked.get(key, {}).get("username"), "sandbox": linked.get(key, {}).get("sandbox", False),
                          "linked_at": linked.get(key, {}).get("linked_at")})
        items.append({"provider": "riot", "name": "Riot ID", "status": "manual", "linked": bool(user["riot"]),
                      "username": user["riot"]["riot_id"] if user["riot"] else None,
                      "region": user["riot"]["region"] if user["riot"] else None, "verified": False})
        return {"connections": items, "has_password": user["has_password"]}

    def sign_in_methods(self, c, u) -> int:
        n = c.execute("SELECT COUNT(*) FROM identities WHERE user_id=?", (u["id"],)).fetchone()[0]
        return n + (1 if u["password_hash"] else 0)

    def connection_add(self, req, c, body):
        a = self.a
        u, s = a.auth(c, req)
        provider = str(body.get("provider") or "").lower()
        if provider == "riot":
            rn, rt, rr = parse_riot(body.get("riot_id"), body.get("riot_region"))
            if not rn:
                raise ApiError(400, "invalid_riot_id", "Enter your Riot ID as Name#TAG.", "riot_id")
            c.execute("UPDATE users SET riot_name=?, riot_tag=?, riot_region=?, updated_at=? WHERE id=?", (rn, rt, rr, now(), u["id"]))
            u = a.get_user(c, u["id"])
            return {**self.connections_json(c, u), "user": a.user_json(c, u)}
        if provider not in PROVIDERS:
            raise ApiError(400, "unknown_provider", "That provider isn't supported.")
        if c.execute("SELECT 1 FROM identities WHERE user_id=? AND provider=?", (u["id"], provider)).fetchone():
            raise ApiError(409, "already_linked", f"{PROVIDERS[provider]['name']} is already connected.")
        return self.begin_oauth(req, c, provider, "link", u["id"], body.get("return_to"), s["client"])

    def connection_remove(self, req, c, body, provider):
        a = self.a
        u, _ = a.auth(c, req)
        if provider == "riot":
            c.execute("UPDATE users SET riot_name=NULL, riot_tag=NULL, riot_region=NULL, updated_at=? WHERE id=?", (now(), u["id"]))
        else:
            if not c.execute("SELECT 1 FROM identities WHERE user_id=? AND provider=?", (u["id"], provider)).fetchone():
                raise ApiError(404, "not_linked", "That account isn't connected.")
            if self.sign_in_methods(c, u) <= 1:
                raise ApiError(409, "last_method", f"{PROVIDERS.get(provider, {}).get('name', provider)} is your only way to sign in. Set a password first, then disconnect it.")
            c.execute("DELETE FROM identities WHERE user_id=? AND provider=?", (u["id"], provider))
        u = a.get_user(c, u["id"])
        return {**self.connections_json(c, u), "user": a.user_json(c, u)}

    # --- OAuth
    def begin_oauth(self, req, c, provider, mode, uid, return_to, client="web"):
        a = self.a
        if provider not in PROVIDERS:
            raise ApiError(404, "unknown_provider", "That provider isn't supported.")
        conf = a.cfg.providers[provider]
        if conf["status"] == "off":
            raise ApiError(503, "provider_off", f"{PROVIDERS[provider]['name']} sign-in isn't set up on this server yet.")
        a.rl.check(f"oauth-ip:{req.client_ip}", 30, 600, "Too many sign-in attempts. Try again in {minutes} min.")
        c.execute("DELETE FROM oauth_states WHERE created_at < ?", (now() - OAUTH_STATE_TTL,))
        state, verifier, nonce = secrets.token_urlsafe(24), secrets.token_urlsafe(48), secrets.token_urlsafe(16)
        c.execute("INSERT INTO oauth_states (state, provider, verifier, nonce, mode, user_id, return_to, client, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                  (state, provider, verifier, nonce, mode, uid, a.safe_return(return_to or req.headers.get("Referer") or ""), client, now()))
        if conf["status"] == "sandbox":
            url = f"{a.cfg.public_url}/api/auth/oauth/sandbox?" + urllib.parse.urlencode({"state": state})
        else:
            p = PROVIDERS[provider]
            q = {"client_id": conf["client_id"], "redirect_uri": self.redirect_uri(provider), "response_type": "code",
                 "scope": p["scope"], "state": state, **p["extra"]}
            if p["pkce"]:
                q["code_challenge"] = b64u(hashlib.sha256(verifier.encode()).digest())
                q["code_challenge_method"] = "S256"
            if provider in ("google", "apple"):
                q["nonce"] = nonce
            url = p["authorize"] + "?" + urllib.parse.urlencode(q)
        return {"authorize_url": url, "provider": provider, "mode": mode, "status": conf["status"]}

    def redirect_uri(self, provider):
        return f"{self.a.cfg.public_url}/api/auth/oauth/{provider}/callback"

    def oauth_start(self, req, c, body, provider):
        return self.begin_oauth(req, c, provider, "signin", None, body.get("return_to"), "web")

    def take_state(self, c, state, provider=None):
        row = c.execute("SELECT * FROM oauth_states WHERE state=?", (str(state or ""),)).fetchone()
        if row:
            c.execute("DELETE FROM oauth_states WHERE state=?", (row["state"],))
        if not row or row["created_at"] < now() - OAUTH_STATE_TTL or (provider and row["provider"] != provider):
            return None
        return row

    def oauth_callback(self, req, c, body, provider):
        params = {k: v[0] for k, v in req.query.items()}
        if req.command == "POST":
            params.update({k: str(v) for k, v in (body or {}).items()})
        st = self.take_state(c, params.get("state"), provider)
        if not st:
            return self.redirect(self.a.cfg.site_url + "/account/#nm_oauth_error=" + urllib.parse.quote("That sign-in link expired. Try again."))
        if params.get("error"):
            msg = "Sign-in was cancelled." if params["error"] in ("access_denied", "user_cancelled_authorize") else "The provider refused the sign-in."
            return self.redirect(st["return_to"] + "#nm_oauth_error=" + urllib.parse.quote(msg))
        try:
            profile = self.fetch_profile(provider, params, st)
        except ApiError as e:
            return self.redirect(st["return_to"] + "#nm_oauth_error=" + urllib.parse.quote(e.message))
        return self.finish_oauth(req, c, st, profile)

    def http_json(self, url, data=None, headers=None):
        req = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode() if data else None,
                                     headers={"Accept": "application/json", "User-Agent": "nashmax-auth/1", **(headers or {})})
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                return json.loads(r.read().decode())
        except (urllib.error.URLError, json.JSONDecodeError, TimeoutError) as e:
            print(f"oauth http error {url}: {e}", file=sys.stderr)
            raise ApiError(502, "provider_error", "The provider didn't answer. Try again.")

    def fetch_profile(self, provider, params, st) -> dict:
        conf, p = self.a.cfg.providers[provider], PROVIDERS[provider]
        if not params.get("code"):
            raise ApiError(400, "provider_error", "The provider didn't return a code.")
        form = {"grant_type": "authorization_code", "code": params["code"], "redirect_uri": self.redirect_uri(provider),
                "client_id": conf["client_id"], "client_secret": conf["client_secret"]}
        if p["pkce"]:
            form["code_verifier"] = st["verifier"]
        tok = self.http_json(p["token"], form)
        at = tok.get("access_token")
        if provider == "google":
            info = self.http_json(p["userinfo"], headers={"Authorization": f"Bearer {at}"})
            return {"subject": info["sub"], "username": info.get("name") or info.get("email"), "email": info.get("email"),
                    "email_verified": bool(info.get("email_verified")), "name": info.get("name")}
        if provider == "discord":
            info = self.http_json(p["userinfo"], headers={"Authorization": f"Bearer {at}"})
            return {"subject": info["id"], "username": info.get("global_name") or info.get("username"), "email": info.get("email"),
                    "email_verified": bool(info.get("verified")), "name": info.get("global_name") or info.get("username")}
        if provider == "twitch":
            info = self.http_json(p["userinfo"], headers={"Authorization": f"Bearer {at}", "Client-Id": conf["client_id"]})["data"][0]
            # Helix returns the email only when Twitch has verified it
            return {"subject": info["id"], "username": info.get("display_name") or info.get("login"), "email": info.get("email"),
                    "email_verified": bool(info.get("email")), "name": info.get("display_name")}
        if provider == "apple":
            # The id_token comes straight from Apple's token endpoint over TLS with client authentication,
            # so per OIDC Core 3.1.3.7 the TLS check stands in for the signature; claims are still checked.
            claims = json.loads(b64u_dec(str(tok.get("id_token", "..")).split(".")[1] or "e30"))
            if claims.get("iss") != "https://appleid.apple.com" or claims.get("aud") != conf["client_id"] or int(claims.get("exp", 0)) < now() or claims.get("nonce") not in (None, st["nonce"]):
                raise ApiError(400, "provider_error", "Apple's answer didn't check out. Try again.")
            name = None
            try:
                n = json.loads(params.get("user") or "{}").get("name") or {}
                name = " ".join(x for x in (n.get("firstName"), n.get("lastName")) if x) or None
            except json.JSONDecodeError:
                pass
            return {"subject": claims["sub"], "username": name or claims.get("email"), "email": claims.get("email"),
                    "email_verified": str(claims.get("email_verified")).lower() == "true", "name": name}
        raise ApiError(400, "unknown_provider", "That provider isn't supported.")

    def finish_oauth(self, req, c, st, profile, sandbox=False):
        a, provider = self.a, st["provider"]
        pname = PROVIDERS[provider]["name"]
        email = (profile.get("email") or "").strip().lower() or None
        ident = c.execute("SELECT * FROM identities WHERE provider=? AND subject=?", (provider, profile["subject"])).fetchone()
        back = st["return_to"]
        err = lambda m: self.redirect(back + "#nm_oauth_error=" + urllib.parse.quote(m))
        if st["mode"] == "link":
            if ident and ident["user_id"] != st["user_id"]:
                return err(f"That {pname} account is connected to a different NashMax account.")
            if not ident:
                if not c.execute("SELECT 1 FROM users WHERE id=?", (st["user_id"],)).fetchone():
                    return err("Your session ended. Sign in again.")
                c.execute("INSERT INTO identities (id, user_id, provider, subject, username, email, sandbox, created_at) VALUES (?,?,?,?,?,?,?,?)",
                          ("i_" + uuid.uuid4().hex[:20], st["user_id"], provider, profile["subject"], profile.get("username"), email, int(sandbox), now()))
            return self.redirect(back + "#nm_linked=" + provider)
        # sign in, or sign up
        if ident:
            uid = ident["user_id"]
        else:
            existing = c.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone() if email else None
            if existing and not profile.get("email_verified"):
                return err(f"An account already uses {email}. Sign in with it, then connect {pname} from your account.")
            if existing:
                uid = existing["id"]          # the provider vouches for the email: link to it
                c.execute("UPDATE users SET email_verified=1 WHERE id=?", (uid,))
            else:
                name = (profile.get("name") or profile.get("username") or (email or "Player").split("@")[0])[:40]
                uid = a.create_user(c, email, name, None, bool(profile.get("email_verified")) and bool(email))["id"]
            c.execute("INSERT INTO identities (id, user_id, provider, subject, username, email, sandbox, created_at) VALUES (?,?,?,?,?,?,?,?)",
                      ("i_" + uuid.uuid4().hex[:20], uid, provider, profile["subject"], profile.get("username"), email, int(sandbox), now()))
        handoff = secrets.token_urlsafe(24)
        c.execute("DELETE FROM handoffs WHERE created_at < ?", (now() - HANDOFF_TTL,))
        c.execute("INSERT INTO handoffs (code_hash, user_id, client, label, provider, created_at) VALUES (?,?,?,?,?,?)",
                  (sha256_hex(handoff), uid, st["client"], "", provider, now()))
        return self.redirect(back + "#nm_oauth=" + handoff)

    def oauth_complete(self, req, c, body):
        a = self.a
        h = c.execute("SELECT * FROM handoffs WHERE code_hash=?", (sha256_hex(str(body.get("handoff") or "")),)).fetchone()
        if not h or h["used_at"] or h["created_at"] < now() - HANDOFF_TTL:
            raise ApiError(400, "handoff_expired", "That sign-in expired. Try again.")
        c.execute("UPDATE handoffs SET used_at=? WHERE code_hash=?", (now(), h["code_hash"]))
        client, label = a.web_label(req, body)
        out = a.new_session(c, h["user_id"], client, label, req)
        out["provider"] = h["provider"]
        return out

    # sandbox provider: a local stand-in consent screen for providers without credentials (dev only)
    def sandbox_page(self, req, c, body):
        if not self.a.cfg.dev:
            raise ApiError(404, "not_found", "Not found.")
        state = (req.query.get("state") or [""])[0]
        st = c.execute("SELECT * FROM oauth_states WHERE state=?", (state,)).fetchone()
        if not st:
            return self.html_page("Sign-in expired", "<p>This sandbox sign-in expired. Close this tab and try again.</p>", 400)
        pname = PROVIDERS[st["provider"]]["name"]
        verb = "Connect" if st["mode"] == "link" else "Continue"
        sample = {"google": "player@gmail.com", "discord": "player@discord.test", "twitch": "player@twitch.test", "apple": "player@privaterelay.appleid.com"}[st["provider"]]
        form = f"""
<p class="tag">Sandbox · local dev server</p>
<h1>{verb} with {html.escape(pname)}</h1>
<p>{html.escape(pname)} isn't set up on this auth server (no client ID and secret), so this page stands in for it. Nothing here talks to {html.escape(pname)}. Add <code>NASHMAX_{st['provider'].upper()}_CLIENT_ID</code> and <code>_CLIENT_SECRET</code> to use the real one.</p>
<form method="post" action="/api/auth/oauth/sandbox">
  <input type="hidden" name="state" value="{html.escape(state)}">
  <label>{html.escape(pname)} username<input name="username" value="SandboxPlayer" maxlength="40" required></label>
  <label>{html.escape(pname)} email<input name="email" type="email" value="{sample}" maxlength="120"></label>
  <label class="chk"><input type="checkbox" name="verified" value="1"> {html.escape(pname)} says this email is verified</label>
  <div class="row"><button name="decision" value="allow">{verb} as SandboxPlayer</button><button name="decision" value="deny" class="ghost" formnovalidate>Cancel</button></div>
</form>"""
        return self.html_page(f"{pname} sandbox", form)

    def sandbox_submit(self, req, c, body):
        if not self.a.cfg.dev:
            raise ApiError(404, "not_found", "Not found.")
        st = self.take_state(c, body.get("state"))
        if not st:
            return self.redirect(self.a.cfg.site_url + "/account/#nm_oauth_error=" + urllib.parse.quote("That sign-in expired. Try again."))
        if body.get("decision") != "allow":
            return self.redirect(st["return_to"] + "#nm_oauth_error=" + urllib.parse.quote("Sign-in was cancelled."))
        username = str(body.get("username") or "SandboxPlayer").strip()[:40] or "SandboxPlayer"
        email = str(body.get("email") or "").strip().lower() or None
        if email and not EMAIL_RE.match(email):
            email = None
        subject = "sbx_" + sha256_hex(f"{st['provider']}:{(email or username).lower()}")[:16]
        profile = {"subject": subject, "username": username, "email": email, "email_verified": body.get("verified") == "1", "name": username}
        return self.finish_oauth(req, c, st, profile, sandbox=True)

    # --- desktop (NashMax Capture for Mac and Windows): OAuth 2.0 authorization code + PKCE S256.
    # The app names itself with "platform" (or "client"): "mac" | "windows"; older Mac builds send neither.
    def desktop_authorize(self, req, c, body):
        a = self.a
        u, _ = a.auth(c, req)
        a.rl.check(f"desk-auth:{u['id']}", 20, 600, "Too many app sign-ins. Try again in {minutes} min.")
        challenge = str(body.get("code_challenge") or "")
        if str(body.get("code_challenge_method") or "") != "S256":
            raise ApiError(400, "invalid_request", "The app must use PKCE with S256.")
        if not re.match(r"^[A-Za-z0-9_-]{43}$", challenge):
            raise ApiError(400, "invalid_request", "The app sent a malformed code challenge. Start sign-in again from the app.")
        state = str(body.get("state") or "")
        if not 8 <= len(state) <= 200:
            raise ApiError(400, "invalid_request", "The app sent no state. Start sign-in again from the app.")
        redirect = str(body.get("redirect_uri") or DESKTOP_REDIRECT)
        if redirect != DESKTOP_REDIRECT:
            raise ApiError(400, "invalid_request", "That redirect isn't allowed.")
        plat = desktop_platform(body)
        label = re.sub(r"[\x00-\x1f]", "", str(body.get("device_label") or "")).strip()[:40] or DESKTOP_APPS[plat][2]
        alphabet = "ABCDEFGHJKMNPQRSTVWXYZ23456789"
        raw = "".join(secrets.choice(alphabet) for _ in range(12))
        code = f"NMX-{raw[:4]}-{raw[4:8]}-{raw[8:]}"
        c.execute("DELETE FROM desktop_codes WHERE expires_at < ?", (now() - 3600,))
        c.execute("INSERT INTO desktop_codes (code_hash, user_id, challenge, state, redirect_uri, device_label, platform, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?)",
                  (sha256_hex(code), u["id"], challenge, state, redirect, label, plat, now(), now() + DESKTOP_CODE_TTL))
        return {"code": code, "state": state, "expires_in": DESKTOP_CODE_TTL, "platform": plat,
                "redirect": f"{redirect}?" + urllib.parse.urlencode({"code": code, "state": state})}

    def desktop_token(self, req, c, body):
        a = self.a
        a.rl.check(f"desk-token-ip:{req.client_ip}", 30, 600, "Too many attempts. Try again in {minutes} min.")
        # the pairing code may be pasted loosely: any case, spaces or dashes, with or without NMX
        raw = re.sub(r"[^A-Za-z0-9]", "", str(body.get("code") or "")).upper()
        if len(raw) == 15 and raw.startswith("NMX"):
            raw = raw[3:]
        code = f"NMX-{raw[:4]}-{raw[4:8]}-{raw[8:]}" if len(raw) == 12 else raw
        verifier = str(body.get("code_verifier") or "")
        if not re.match(r"^[A-Za-z0-9._~-]{43,128}$", verifier):
            raise ApiError(400, "invalid_request", "The app sent a malformed code verifier.")
        c.execute("BEGIN IMMEDIATE")
        try:
            row = c.execute("SELECT * FROM desktop_codes WHERE code_hash=?", (sha256_hex(code),)).fetchone()
            if not row or row["used_at"] or row["expires_at"] < now():
                raise ApiError(400, "invalid_grant", "That code expired or was already used. Start sign-in again from the app.")
            # single use, even when the verifier is wrong: no second guesses on a code
            c.execute("UPDATE desktop_codes SET used_at=? WHERE code_hash=?", (now(), row["code_hash"]))
            want = b64u(hashlib.sha256(verifier.encode()).digest())
            if not hmac.compare_digest(want, row["challenge"]):
                c.execute("COMMIT")
                raise ApiError(400, "invalid_grant", "This code belongs to a different sign-in. Start again from the app.")
            if str(body.get("redirect_uri") or row["redirect_uri"]) != row["redirect_uri"]:
                c.execute("COMMIT")
                raise ApiError(400, "invalid_grant", "Redirect mismatch. Start again from the app.")
            # the app itself knows best what it runs on; otherwise use what the approving browser was told
            plat = desktop_platform(body, None) or (row["platform"] if row["platform"] in DESKTOP_APPS else "mac")
            out = a.new_session(c, row["user_id"], plat, desktop_label(plat, row["device_label"]), req)
            c.execute("COMMIT")
            return out
        except ApiError:
            if c.in_transaction:
                c.execute("ROLLBACK")
            raise

    # --- responses that aren't JSON
    def redirect(self, url):
        return ("redirect", url)

    def html_page(self, title, inner, status=200):
        page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)} · NashMax</title><style>
:root{{color-scheme:dark}}*{{box-sizing:border-box;margin:0}}body{{background:#140c2e;color:#fff4f9;font:450 16px/1.5 ui-sans-serif,system-ui,sans-serif;min-height:100vh;display:grid;place-items:center;padding:24px}}
main{{width:min(100%,440px);background:#1b1240;border-radius:28px;padding:28px;box-shadow:inset 0 0 0 1px rgb(200 185 255/.13)}}
h1{{font-size:24px;font-weight:650;margin:10px 0 10px}}p{{color:#dcd3ff;font-size:15px}}code{{font:500 13px ui-monospace,monospace;color:#4fe3f0}}
.tag{{display:inline-block;font:500 12px ui-monospace,monospace;letter-spacing:.06em;text-transform:uppercase;color:#2a1b00;background:#ffd23f;padding:4px 10px;border-radius:999px}}
form{{display:grid;gap:14px;margin-top:20px}}label{{display:grid;gap:6px;font-size:14px;color:#b6abe8}}
input:not([type=checkbox]){{height:48px;border:0;border-radius:14px;padding:0 14px;background:#140c2e;color:#fff4f9;font:inherit;box-shadow:inset 0 0 0 1px rgb(200 185 255/.22)}}
input:focus{{outline:2px solid #ff3d8b;outline-offset:2px}}.chk{{display:flex;gap:10px;align-items:center;color:#dcd3ff}}
.row{{display:flex;gap:10px;flex-wrap:wrap;margin-top:6px}}button{{height:48px;border:0;border-radius:999px;padding:0 22px;background:#ff3d8b;color:#22000f;font:650 15px ui-sans-serif,system-ui;cursor:pointer}}
button.ghost{{background:#2e2262;color:#fff4f9}}</style></head><body><main>{inner}</main></body></html>"""
        return ("html", page, status)


# ----------------------------------------------------------------------------- HTTP

class Handler(BaseHTTPRequestHandler):
    server_version = "NashMaxAuth/1"
    routes: Routes = None  # set in main
    quiet = False

    def log_message(self, fmt, *args):
        if not self.quiet:
            sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))

    @property
    def client_ip(self):
        return self.client_address[0]

    def cors(self):
        o = self.headers.get("Origin")
        if o and self.routes.a.origin_ok(o):
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
            self.send_header("Access-Control-Max-Age", "600")

    def security_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")

    def send_json(self, status, obj):
        data = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.cors()
        self.security_headers()
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self): self.dispatch()
    def do_POST(self): self.dispatch()
    def do_PATCH(self): self.dispatch()
    def do_DELETE(self): self.dispatch()

    def read_body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_BODY:
            raise ApiError(413, "too_large", "Request too large.")
        raw = self.rfile.read(n) if n else b""
        ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if not raw:
            return {}
        if ctype == "application/x-www-form-urlencoded":
            return {k: v[0] for k, v in urllib.parse.parse_qs(raw.decode(), keep_blank_values=True).items()}
        try:
            obj = json.loads(raw.decode())
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ApiError(400, "bad_json", "The request body isn't valid JSON.")
        if not isinstance(obj, dict):
            raise ApiError(400, "bad_json", "The request body must be a JSON object.")
        return obj

    def dispatch(self):
        u = urllib.parse.urlsplit(self.path)
        self.query = urllib.parse.parse_qs(u.query)
        path = u.path.rstrip("/") or "/"
        allowed = False
        for method, rx, fn in self.routes.compiled:
            m = rx.match(path)
            if not m:
                continue
            allowed = True
            if method != self.command:
                continue
            c = self.routes.a.store.conn()
            try:
                # browser writes must come from an allowed origin (form posts from OAuth providers excepted)
                origin = self.headers.get("Origin")
                if self.command != "GET" and origin and not self.routes.a.origin_ok(origin) and "/oauth/" not in path:
                    raise ApiError(403, "origin", "This site isn't allowed to use the NashMax account API.")
                body = self.read_body() if self.command in ("POST", "PATCH", "DELETE") else {}
                res = fn(self, c, body, **m.groupdict())
                if isinstance(res, tuple) and res[0] == "redirect":
                    self.send_response(302)
                    self.send_header("Location", res[1])
                    self.security_headers()
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                elif isinstance(res, tuple) and res[0] == "html":
                    data = res[1].encode()
                    self.send_response(res[2])
                    self.send_header("Content-Type", "text/html; charset=utf-8")
                    self.send_header("Content-Length", str(len(data)))
                    self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
                    self.security_headers()
                    self.end_headers()
                    self.wfile.write(data)
                else:
                    self.send_json(200, res)
            except ApiError as e:
                if c.in_transaction:
                    c.execute("ROLLBACK")
                err = {"code": e.code, "message": e.message}
                if e.field:
                    err["field"] = e.field
                err.update(e.extra)
                self.send_json(e.status, {"error": err})
            except Exception as e:  # noqa: BLE001
                if c.in_transaction:
                    c.execute("ROLLBACK")
                import traceback
                traceback.print_exc()
                self.send_json(500, {"error": {"code": "server_error", "message": "Something went wrong on our side. Try again."}})
            finally:
                c.close()
            return
        if allowed:
            self.send_json(405, {"error": {"code": "method_not_allowed", "message": "Method not allowed."}})
        else:
            self.send_json(404, {"error": {"code": "not_found", "message": "Not found."}})


def main(argv=None):
    ap = argparse.ArgumentParser(description="NashMax account and auth API")
    ap.add_argument("--host", default=os.environ.get("NASHMAX_AUTH_HOST", "127.0.0.1"))
    ap.add_argument("--port", type=int, default=int(os.environ.get("NASHMAX_AUTH_PORT", "8788")))
    ap.add_argument("--db", default=None)
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)
    cfg = Config(args)
    Handler.routes = Routes(Auth(cfg))
    Handler.quiet = args.quiet
    srv = ThreadingHTTPServer((cfg.host, cfg.port), Handler)
    srv.daemon_threads = True
    prov = ", ".join(f"{k}:{v['status']}" for k, v in cfg.providers.items())
    print(f"NashMax auth ({cfg.mode}) on http://{cfg.host}:{cfg.port}  db={cfg.db_path}  providers {prov}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
