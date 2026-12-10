#!/usr/bin/env python3
"""End-to-end test of server/auth_server.py over real HTTP, standard library only.

    python3 server/test_auth_server.py

Starts the server on a free port with a throwaway SQLite database in /tmp (removed afterwards) and
walks every flow: register, verify email, sign in, wrong password, magic code, forgot and reset,
change password, profile and Riot ID, provider connect and disconnect (sandbox OAuth), the Mac and Windows
apps' PKCE S256 hand-off (including a wrong verifier and code reuse), refresh rotation and reuse
detection, sessions and revoke, sign-out everywhere, and account deletion.
"""
import base64
import hashlib
import http.client
import json
import os
import re
import secrets
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ORIGIN = "http://127.0.0.1:8765"
RESULTS = []


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


class Client:
    def __init__(self, port):
        self.port = port

    def call(self, method, path, body=None, token=None, form=False, origin=ORIGIN, ua="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0"):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        headers = {"User-Agent": ua}
        if origin:
            headers["Origin"] = origin
        if token:
            headers["Authorization"] = "Bearer " + token
        data = None
        if body is not None:
            if form:
                data = urllib.parse.urlencode(body).encode()
                headers["Content-Type"] = "application/x-www-form-urlencoded"
            else:
                data = json.dumps(body).encode()
                headers["Content-Type"] = "application/json"
        conn.request(method, path, body=data, headers=headers)
        r = conn.getresponse()
        raw = r.read()
        hdrs = dict(r.getheaders())
        conn.close()
        try:
            j = json.loads(raw.decode()) if raw and "json" in hdrs.get("Content-Type", "") else None
        except json.JSONDecodeError:
            j = None
        return r.status, j, hdrs, raw


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond)))
    print(("  ok   " if cond else "  FAIL ") + name + ("" if cond else f"  -> {detail}"))
    if not cond:
        raise SystemExit(1)


def oauth_sandbox(cl, start_status, start_json, verified=False, email="sandbox@example.com", username="SandboxPlayer"):
    """Follow a sandbox authorize_url: load the consent page, submit it, return the redirect fragment."""
    url = urllib.parse.urlsplit(start_json["authorize_url"])
    st, _, _, page = cl.call("GET", url.path + "?" + url.query, origin=None)
    state = urllib.parse.parse_qs(url.query)["state"][0]
    form = {"state": state, "username": username, "email": email, "decision": "allow"}
    if verified:
        form["verified"] = "1"
    st2, _, hdrs, _ = cl.call("POST", "/api/auth/oauth/sandbox", form, form=True, origin=f"http://127.0.0.1:{cl.port}")
    return st, page.decode(), st2, hdrs.get("Location", "")


def migration_check(tmp):
    """An auth database from before the Windows app gains desktop_codes.platform, and its codes read as Mac codes."""
    print("schema migration")
    sys.path.insert(0, HERE)
    import auth_server
    old = os.path.join(tmp, "old.sqlite3")
    with sqlite3.connect(old) as c:
        c.execute("CREATE TABLE desktop_codes (code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, challenge TEXT NOT NULL, state TEXT NOT NULL, "
                  "redirect_uri TEXT NOT NULL, device_label TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER)")
        c.execute("INSERT INTO desktop_codes VALUES ('h', 'u', 'c', 's', 'nashmax://auth/callback', 'Old Mac', 1, 2, NULL)")
    auth_server.Store(old)
    auth_server.Store(old)    # a second start must not try to add the column again
    with sqlite3.connect(old) as c:
        row = c.execute("SELECT platform FROM desktop_codes WHERE code_hash='h'").fetchone()
    check("an old database gains desktop_codes.platform, defaulting to mac", row == ("mac",), row)
    check("platform aliases resolve", [auth_server.desktop_platform(b, None) for b in ({"platform": "Windows"}, {"client": "win32"}, {"client": "mac"}, {"client": "web"}, {})]
          == ["windows", "windows", "mac", None, None])


def main():
    tmp = tempfile.mkdtemp(prefix="nashmax-auth-test-", dir="/tmp")
    db = os.path.join(tmp, "auth.sqlite3")
    port = free_port()
    env = {**os.environ, "NASHMAX_AUTH_MODE": "dev", "NASHMAX_SITE_URL": ORIGIN,
           "NASHMAX_AUTH_PUBLIC_URL": f"http://127.0.0.1:{port}"}
    for k in list(env):
        if k.endswith("_CLIENT_SECRET"):
            env.pop(k)
    proc = subprocess.Popen([sys.executable, os.path.join(HERE, "auth_server.py"), "--port", str(port), "--db", db, "--quiet"],
                            env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    cl = Client(port)
    try:
        for _ in range(100):
            try:
                if cl.call("GET", "/api/auth/health")[0] == 200:
                    break
            except OSError:
                time.sleep(0.05)
        migration_check(tmp)
        run(cl, db)
    finally:
        proc.terminate()
        try:
            out, _ = proc.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            out = ""
        shutil.rmtree(tmp, ignore_errors=True)
        if any(not ok for _, ok in RESULTS) and out:
            print("---- server output ----\n" + out)
    print(f"\n{sum(ok for _, ok in RESULTS)}/{len(RESULTS)} checks passed; temp db removed: {not os.path.exists(tmp)}")


def run(cl, db):
    print("health and CORS")
    st, j, h, _ = cl.call("GET", "/api/auth/health")
    check("health answers in dev mode", st == 200 and j["mode"] == "dev", j)
    check("every provider is sandboxed without secrets", set(j["providers"].values()) == {"sandbox"}, j["providers"])
    check("CORS echoes an allowed origin", h.get("Access-Control-Allow-Origin") == ORIGIN, h)
    st, j, h, _ = cl.call("GET", "/api/auth/health", origin="https://evil.example")
    check("CORS ignores an unknown origin", "Access-Control-Allow-Origin" not in h, h)
    st, j, *_ = cl.call("POST", "/api/auth/login", {"email": "a@b.co", "password": "x"}, origin="https://evil.example")
    check("writes from an unknown origin are refused", st == 403, (st, j))

    print("register")
    email, pw = "ada@example.com", "dune-field-42"
    st, j, *_ = cl.call("POST", "/api/auth/register", {"email": email, "password": "short", "display_name": "Ada"})
    check("short password rejected with a field", st == 400 and j["error"]["field"] == "password", j)
    st, j, *_ = cl.call("POST", "/api/auth/register", {"email": email, "password": "password123", "display_name": "Ada"})
    check("common password rejected", st == 400 and j["error"]["code"] == "weak_password", j)
    st, j, *_ = cl.call("POST", "/api/auth/register", {"email": "not-an-email", "password": pw, "display_name": "Ada"})
    check("bad email rejected", st == 400 and j["error"]["field"] == "email", j)
    st, j, *_ = cl.call("POST", "/api/auth/register", {"email": email, "password": pw, "display_name": "Ada", "riot_id": "bad", "riot_region": "NA"})
    check("malformed Riot ID rejected", st == 400 and j["error"]["field"] == "riot_id", j)
    st, reg, *_ = cl.call("POST", "/api/auth/register", {"email": email, "password": pw, "display_name": "Ada Lovelace", "riot_id": "Ada#NA1", "riot_region": "na"})
    check("register creates an unverified user with a session", st == 200 and reg["user"]["email_verified"] is False and reg["access_token"] and reg["refresh_token"].startswith("nmr_"), (st, reg))
    check("register stores the Riot ID", reg["user"]["riot"]["riot_id"] == "Ada#NA1" and reg["user"]["riot"]["region"] == "NA", reg["user"]["riot"])
    check("dev mode echoes the 6-digit verification code", re.fullmatch(r"\d{6}", reg["dev"]["code"] or ""), reg.get("dev"))
    st, j, *_ = cl.call("POST", "/api/auth/register", {"email": email.upper(), "password": pw, "display_name": "Ada"})
    check("duplicate email refused", st == 409 and j["error"]["code"] == "email_taken", j)
    tok = reg["access_token"]
    st, j, *_ = cl.call("GET", "/api/auth/dev/outbox?email=" + email)
    check("dev outbox holds the verification email", st == 200 and j["messages"][0]["purpose"] == "verify" and j["messages"][0]["code"] == reg["dev"]["code"], j)

    print("verify email")
    st, j, *_ = cl.call("POST", "/api/auth/verify-email", {"code": "000000" if reg["dev"]["code"] != "000000" else "111111"}, token=tok)
    check("wrong verification code rejected with tries left", st == 400 and "left" in j["error"]["message"], j)
    st, j, *_ = cl.call("POST", "/api/auth/verify-email/resend", {}, token=tok)
    check("resend issues a fresh code", st == 200 and j["dev"]["code"], j)
    code = j["dev"]["code"]
    st, j, *_ = cl.call("POST", "/api/auth/verify-email", {"code": reg["dev"]["code"]}, token=tok)
    check("superseded code no longer works", st == 400 or reg["dev"]["code"] == code, j)
    st, j, *_ = cl.call("POST", "/api/auth/verify-email", {"code": code}, token=tok)
    check("verify email with the code", st == 200 and j["user"]["email_verified"] is True, j)

    print("sign in")
    st, j, *_ = cl.call("POST", "/api/auth/login", {"email": email, "password": "wrong-password-1"})
    check("wrong password rejected generically", st == 401 and j["error"]["code"] == "bad_credentials", j)
    st, j, *_ = cl.call("POST", "/api/auth/login", {"email": "nobody@example.com", "password": pw})
    check("unknown email gets the same answer", st == 401 and j["error"]["code"] == "bad_credentials", j)
    st, login, *_ = cl.call("POST", "/api/auth/login", {"email": " ADA@example.com ", "password": pw})
    check("sign in with email and password", st == 200 and login["user"]["email"] == email, login)
    st, j, *_ = cl.call("GET", "/api/auth/me", token=login["access_token"])
    check("GET /me returns the profile", st == 200 and j["user"]["display_name"] == "Ada Lovelace" and j["user"]["initials"] == "AL", j)
    st, j, *_ = cl.call("GET", "/api/auth/me", token=login["access_token"][:-3] + "abc")
    check("tampered access token rejected", st == 401, j)
    st, j, *_ = cl.call("GET", "/api/auth/me")
    check("no token rejected", st == 401, j)

    print("rate limiting")
    rl_email = "ratelimit@example.com"
    statuses = [cl.call("POST", "/api/auth/login", {"email": rl_email, "password": "nope-nope-nope"})[0] for _ in range(9)]
    check("ninth bad sign-in for one email is rate limited", statuses[-1] == 429 and statuses[0] == 401, statuses)

    print("magic code")
    st, j, *_ = cl.call("POST", "/api/auth/magic/request", {"email": email})
    check("magic request answers without revealing the account", st == 200 and "If " in j["message"] and j["dev"]["code"], j)
    st, j, *_ = cl.call("POST", "/api/auth/magic/verify", {"email": email, "code": j["dev"]["code"]})
    check("magic code signs in", st == 200 and j["access_token"] and j["user"]["email"] == email, j)
    st, j, *_ = cl.call("POST", "/api/auth/magic/request", {"email": email})
    link = urllib.parse.urlsplit(j["dev"]["link"])
    token = urllib.parse.parse_qs(link.query)["token"][0]
    check("magic link points at /account/ on the site", link.path == "/account/" and f"{link.scheme}://{link.netloc}" == ORIGIN, j["dev"]["link"])
    st, j, *_ = cl.call("POST", "/api/auth/magic/verify", {"token": token})
    check("magic link token signs in", st == 200 and j["access_token"], j)
    st, j, *_ = cl.call("POST", "/api/auth/magic/verify", {"token": token})
    check("magic link is single use", st == 400 and j["error"]["code"] == "code_expired", j)
    st, j, *_ = cl.call("POST", "/api/auth/magic/request", {"email": "ghost@example.com"})
    check("magic request for unknown email sends nothing", st == 200 and j["dev"]["code"] is None, j)

    print("forgot and reset")
    st, j, *_ = cl.call("POST", "/api/auth/password/forgot", {"email": email})
    check("forgot password issues a reset code", st == 200 and j["dev"]["code"], j)
    rcode = j["dev"]["code"]
    st, j, *_ = cl.call("POST", "/api/auth/password/reset", {"email": email, "code": rcode, "password": "abc"})
    check("reset refuses a weak password without spending the code", st == 400 and j["error"]["field"] == "password", j)
    pw2 = "tape-deck-orange-7"
    st, reset, *_ = cl.call("POST", "/api/auth/password/reset", {"email": email, "code": rcode, "password": pw2})
    check("reset sets the new password and signs in", st == 200 and reset["access_token"] and reset["sessions_revoked"] >= 3, reset)
    st, j, *_ = cl.call("GET", "/api/auth/me", token=login["access_token"])
    check("reset revoked the earlier sessions", st == 401 and j["error"]["code"] == "session_revoked", j)
    st, j, *_ = cl.call("POST", "/api/auth/login", {"email": email, "password": pw})
    check("old password no longer works", st == 401, j)
    st, cur, *_ = cl.call("POST", "/api/auth/login", {"email": email, "password": pw2})
    check("new password works", st == 200, cur)

    print("change password")
    tok = cur["access_token"]
    st, j, *_ = cl.call("POST", "/api/auth/password/change", {"current_password": "wrong-one-123", "new_password": "neon-cabinet-99"}, token=tok)
    check("change password needs the current one", st == 400 and j["error"]["field"] == "current_password", j)
    pw3 = "neon-cabinet-99"
    st, j, *_ = cl.call("POST", "/api/auth/password/change", {"current_password": pw2, "new_password": pw3}, token=tok)
    check("change password signs out other sessions only", st == 200 and j["sessions_revoked"] >= 1, j)
    st, j, *_ = cl.call("GET", "/api/auth/me", token=tok)
    check("current session survives the change", st == 200, j)
    st, j, *_ = cl.call("GET", "/api/auth/me", token=reset["access_token"])
    check("other session was revoked by the change", st == 401, j)

    print("profile and Riot ID")
    st, j, *_ = cl.call("PATCH", "/api/auth/me", {"display_name": "Ada L", "riot_id": "AdaPlays#EUW", "riot_region": "EUW"}, token=tok)
    check("PATCH /me updates name and Riot ID", st == 200 and j["user"]["display_name"] == "Ada L" and j["user"]["riot"]["riot_id"] == "AdaPlays#EUW", j)
    st, j, *_ = cl.call("PATCH", "/api/auth/me", {"riot_id": "AdaPlays#EUW", "riot_region": "MOON"}, token=tok)
    check("unknown region rejected", st == 400 and j["error"]["field"] == "riot_region", j)

    print("connections")
    st, j, *_ = cl.call("GET", "/api/auth/connections", token=tok)
    names = {x["provider"]: x for x in j["connections"]}
    check("connections list four providers plus Riot ID", st == 200 and set(names) == {"google", "discord", "twitch", "apple", "riot"} and names["riot"]["linked"], j)
    st, start, *_ = cl.call("POST", "/api/auth/connections", {"provider": "twitch", "return_to": ORIGIN + "/account/"}, token=tok)
    check("connect Twitch returns a sandbox authorize URL", st == 200 and start["status"] == "sandbox" and "/api/auth/oauth/sandbox?" in start["authorize_url"], start)
    pst, page, st2, loc = oauth_sandbox(cl, st, start, username="AdaTV", email="ada.tv@example.com")
    check("sandbox consent page is labelled as sandbox", pst == 200 and "Sandbox" in page and "Twitch" in page, page[:200])
    check("sandbox consent links Twitch and returns to the site", st2 == 302 and loc == ORIGIN + "/account/#nm_linked=twitch", loc)
    st, j, *_ = cl.call("GET", "/api/auth/connections", token=tok)
    tw = [x for x in j["connections"] if x["provider"] == "twitch"][0]
    check("Twitch shows as linked with its username", tw["linked"] and tw["username"] == "AdaTV", tw)
    st, start, *_ = cl.call("POST", "/api/auth/connections", {"provider": "google", "return_to": ORIGIN + "/account/"}, token=tok)
    oauth_sandbox(cl, st, start, username="Ada G", email="ada.g@example.com")
    st, start, *_ = cl.call("POST", "/api/auth/oauth/twitch/start", {"return_to": ORIGIN + "/account/?app=mac"})
    _, _, st2, loc = oauth_sandbox(cl, st, start, username="AdaTV", email="ada.tv@example.com")
    handoff = urllib.parse.unquote(loc.split("#nm_oauth=")[1]) if "#nm_oauth=" in loc else ""
    check("sign in with Twitch returns to the same page with a one-time handoff", loc.startswith(ORIGIN + "/account/?app=mac#nm_oauth=") and handoff, loc)
    st, j, *_ = cl.call("POST", "/api/auth/oauth/complete", {"handoff": handoff})
    check("handoff becomes a session for the linked account", st == 200 and j["user"]["email"] == email and j["provider"] == "twitch", j)
    st, j, *_ = cl.call("POST", "/api/auth/oauth/complete", {"handoff": handoff})
    check("handoff is single use", st == 400, j)
    st, start, *_ = cl.call("POST", "/api/auth/oauth/discord/start", {"return_to": ORIGIN + "/account/"})
    _, _, _, loc = oauth_sandbox(cl, st, start, username="Other", email=email, verified=False)
    check("unverified provider email never takes over an existing account", "#nm_oauth_error=" in loc, loc)
    st, start, *_ = cl.call("POST", "/api/auth/oauth/discord/start", {"return_to": "https://evil.example/steal"})
    _, _, _, loc = oauth_sandbox(cl, st, start, username="NewDiscord", email="newbie@example.com")
    check("return_to on a foreign origin falls back to the site", loc.startswith(ORIGIN + "/account/#nm_oauth="), loc)
    st, j, *_ = cl.call("POST", "/api/auth/oauth/complete", {"handoff": urllib.parse.unquote(loc.split("#nm_oauth=")[1])})
    social_tok = j["access_token"]
    check("sign up with Discord creates a password-less account", st == 200 and j["user"]["has_password"] is False and j["user"]["display_name"] == "NewDiscord", j)
    st, j, *_ = cl.call("DELETE", "/api/auth/connections/discord", token=social_tok)
    check("the last sign-in method can't be disconnected", st == 409 and j["error"]["code"] == "last_method", j)
    st, j, *_ = cl.call("DELETE", "/api/auth/connections/twitch", token=tok)
    check("disconnect Twitch when a password is set", st == 200 and not [x for x in j["connections"] if x["provider"] == "twitch"][0]["linked"], j)
    st, j, *_ = cl.call("DELETE", "/api/auth/connections/riot", token=tok)
    check("unlink Riot ID", st == 200 and j["user"]["riot"] is None, j)
    st, j, *_ = cl.call("POST", "/api/auth/connections", {"provider": "riot", "riot_id": "Ada#NA1", "riot_region": "NA"}, token=tok)
    check("link Riot ID again", st == 200 and j["user"]["riot"]["riot_id"] == "Ada#NA1", j)

    print("Mac app PKCE S256 hand-off")
    verifier = base64.urlsafe_b64encode(secrets.token_bytes(32)).rstrip(b"=").decode()
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    state = secrets.token_urlsafe(16)
    req = {"code_challenge": challenge, "code_challenge_method": "S256", "state": state, "redirect_uri": "nashmax://auth/callback", "device_label": "Ada's MacBook Pro"}
    st, j, *_ = cl.call("POST", "/api/auth/desktop/authorize", req)
    check("authorize needs a signed-in web user", st == 401, j)
    st, j, *_ = cl.call("POST", "/api/auth/desktop/authorize", {**req, "code_challenge_method": "plain"}, token=tok)
    check("authorize refuses plain PKCE", st == 400, j)
    st, j, *_ = cl.call("POST", "/api/auth/desktop/authorize", {**req, "redirect_uri": "https://evil.example/cb"}, token=tok)
    check("authorize refuses other redirect URIs", st == 400, j)
    st, auth, *_ = cl.call("POST", "/api/auth/desktop/authorize", req, token=tok)
    check("authorize mints a short-lived code", st == 200 and re.fullmatch(r"NMX-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}", auth["code"]) and auth["expires_in"] == 120, auth)
    check("redirect goes to nashmax://auth/callback with code and state", auth["redirect"].startswith("nashmax://auth/callback?code=") and "state=" + urllib.parse.quote(state) in auth["redirect"], auth["redirect"])
    bad = base64.urlsafe_b64encode(secrets.token_bytes(32)).rstrip(b"=").decode()
    st, j, *_ = cl.call("POST", "/api/auth/desktop/token", {"code": auth["code"], "code_verifier": bad}, origin=None, ua="NashMaxCapture/0.1")
    check("token exchange rejects a wrong verifier", st == 400 and j["error"]["code"] == "invalid_grant", j)
    st, j, *_ = cl.call("POST", "/api/auth/desktop/token", {"code": auth["code"], "code_verifier": verifier}, origin=None)
    check("a code burned by a wrong verifier can't be retried", st == 400 and j["error"]["code"] == "invalid_grant", j)
    st, auth, *_ = cl.call("POST", "/api/auth/desktop/authorize", req, token=tok)
    pasted = auth["code"].replace("-", " ").lower()     # the manual pairing code, typed loosely
    st, mac, *_ = cl.call("POST", "/api/auth/desktop/token", {"code": pasted, "code_verifier": verifier, "redirect_uri": "nashmax://auth/callback"}, origin=None, ua="NashMaxCapture/0.1")
    check("token exchange with the right verifier returns tokens and the profile", st == 200 and mac["access_token"] and mac["refresh_token"] and mac["user"]["email"] == email, mac)
    st, j, *_ = cl.call("POST", "/api/auth/desktop/token", {"code": auth["code"], "code_verifier": verifier}, origin=None)
    check("authorization code is single use", st == 400, j)

    st, j, *_ = cl.call("POST", "/api/auth/desktop/authorize", {**req, "platform": "linux"}, token=tok)
    check("an unknown platform falls back to the Mac app", st == 200 and j["platform"] == "mac", j)

    print("Windows app PKCE S256 hand-off")
    wverifier = base64.urlsafe_b64encode(secrets.token_bytes(48)).rstrip(b"=").decode()
    wchallenge = base64.urlsafe_b64encode(hashlib.sha256(wverifier.encode()).digest()).rstrip(b"=").decode()
    wstate = secrets.token_urlsafe(16)
    wreq = {"code_challenge": wchallenge, "code_challenge_method": "S256", "state": wstate, "redirect_uri": "nashmax://auth/callback",
            "device_label": "DESKTOP-TFT", "platform": "windows"}
    st, j, *_ = cl.call("POST", "/api/auth/desktop/authorize", {**wreq, "code_challenge_method": "plain"}, token=tok)
    check("Windows authorize refuses plain PKCE too", st == 400, j)
    st, wauth, *_ = cl.call("POST", "/api/auth/desktop/authorize", wreq, token=tok)
    check("Windows authorize mints a code for the Windows app", st == 200 and wauth["platform"] == "windows" and re.fullmatch(r"NMX-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}", wauth["code"]), wauth)
    check("Windows redirect uses the same nashmax:// callback", wauth["redirect"].startswith("nashmax://auth/callback?code=") and "state=" + urllib.parse.quote(wstate) in wauth["redirect"], wauth["redirect"])
    with sqlite3.connect(db) as c:
        stored = c.execute("SELECT platform, device_label FROM desktop_codes WHERE used_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1").fetchone()
    check("the code row remembers the Windows platform", stored == ("windows", "DESKTOP-TFT"), stored)
    st, j, *_ = cl.call("POST", "/api/auth/desktop/token", {"code": wauth["code"], "code_verifier": verifier}, origin=None, ua="NashMaxCapture/0.1 (Windows)")
    check("Windows token exchange rejects the Mac app's verifier", st == 400 and j["error"]["code"] == "invalid_grant", j)
    st, wauth, *_ = cl.call("POST", "/api/auth/desktop/authorize", {**wreq, "platform": None, "client": "windows"}, token=tok)
    check("authorize also accepts client: windows", st == 200 and wauth["platform"] == "windows", wauth)
    st, win, *_ = cl.call("POST", "/api/auth/desktop/token", {"code": wauth["code"], "code_verifier": wverifier, "redirect_uri": "nashmax://auth/callback"}, origin=None, ua="NashMaxCapture/0.1 (Windows)")
    check("Windows token exchange returns tokens and the profile", st == 200 and win["access_token"] and win["refresh_token"].startswith("nmr_") and win["user"]["email"] == email, win)
    st, j, *_ = cl.call("POST", "/api/auth/desktop/token", {"code": wauth["code"], "code_verifier": wverifier}, origin=None)
    check("Windows authorization code is single use", st == 400, j)
    st, j, *_ = cl.call("GET", "/api/auth/me", token=win["access_token"])
    check("Windows access token works and its session is a windows client", st == 200 and j["session"]["client"] == "windows" and j["session"]["device_label"] == "NashMax Capture (Windows) · DESKTOP-TFT", j)
    with sqlite3.connect(db) as c:
        ttl = c.execute("SELECT expires_at - created_at FROM sessions WHERE id=?", (win["session_id"],)).fetchone()[0]
    check("Windows sessions get the long desktop refresh lifetime", ttl == 90 * 24 * 3600, ttl)
    st, wr, *_ = cl.call("POST", "/api/auth/refresh", {"refresh_token": win["refresh_token"]}, origin=None)
    check("Windows refresh rotates", st == 200 and wr["refresh_token"] != win["refresh_token"], wr)
    st, wpw, *_ = cl.call("POST", "/api/auth/login", {"email": email, "password": pw3, "client": "windows", "device_label": "GAMING-RIG"}, ua="NashMaxCapture/0.1 (Windows)")
    check("the Windows app can sign in directly with a password", st == 200 and wpw["user"]["email"] == email, wpw)

    print("sessions")
    st, j, *_ = cl.call("GET", "/api/auth/sessions", token=tok)
    kinds = [s["kind"] for s in j["sessions"]]
    macs = [s for s in j["sessions"] if s["client"] == "mac"]
    wins = {s["device_label"]: s for s in j["sessions"] if s["client"] == "windows"}
    check("sessions list both web and Mac app sessions", st == 200 and "Web browser" in kinds and "NashMax Capture for Mac" in kinds, j)
    check("Mac session is labelled with the device", macs and macs[0]["device_label"] == "NashMax Capture (macOS) · Ada's MacBook Pro", macs)
    check("sessions list the Windows app sessions by kind", set(wins) == {"NashMax Capture (Windows) · DESKTOP-TFT", "NashMax Capture (Windows) · GAMING-RIG"}
          and all(s["kind"] == "NashMax Capture for Windows" for s in wins.values()), wins)
    check("exactly one session is marked current", sum(s["current"] for s in j["sessions"]) == 1, j)
    st, j, *_ = cl.call("DELETE", "/api/auth/sessions/" + win["session_id"], token=tok)
    check("revoke the Windows session from the web", st == 200 and j["current"] is False, j)
    st, j, *_ = cl.call("POST", "/api/auth/refresh", {"refresh_token": wr["refresh_token"]}, origin=None)
    check("revoked Windows refresh token stops working", st == 401, j)
    cl.call("POST", "/api/auth/logout", {"refresh_token": wpw["refresh_token"]}, origin=None)

    print("refresh rotation")
    st, r1, *_ = cl.call("POST", "/api/auth/refresh", {"refresh_token": mac["refresh_token"]}, origin=None)
    check("refresh returns a new pair", st == 200 and r1["refresh_token"] != mac["refresh_token"] and r1["session_id"] == mac["session_id"], r1)
    st, j, *_ = cl.call("POST", "/api/auth/refresh", {"refresh_token": mac["refresh_token"]}, origin=None)
    check("a just-rotated token gets 'rotated' inside the grace window", st == 409 and j["error"]["code"] == "rotated", j)
    st, r2, *_ = cl.call("POST", "/api/auth/refresh", {"refresh_token": r1["refresh_token"]}, origin=None)
    check("the newest refresh token keeps working", st == 200, r2)
    st, j, *_ = cl.call("POST", "/api/auth/refresh", {"refresh_token": "nmr_s_" + "0" * 20 + ".garbagegarbagegarbage"}, origin=None)
    check("an unknown refresh token is rejected", st == 401, j)
    st, j, *_ = cl.call("POST", "/api/auth/refresh", {"refresh_token": r1["refresh_token"]}, origin=None)
    check("replaying the previous refresh token inside grace is soft", st == 409, j)
    # a web session: age its last rotation past the grace window, then replay the spent token
    st, w1, *_ = cl.call("POST", "/api/auth/refresh", {"refresh_token": cur["refresh_token"]})
    with sqlite3.connect(db) as c:
        c.execute("UPDATE sessions SET rotated_at = rotated_at - 60 WHERE id = ?", (cur["session_id"],))
    st, j, *_ = cl.call("POST", "/api/auth/refresh", {"refresh_token": cur["refresh_token"]})
    check("reusing a spent refresh token after the grace window revokes the session", st == 401 and j["error"]["code"] == "refresh_reused", j)
    st, j, *_ = cl.call("POST", "/api/auth/refresh", {"refresh_token": w1["refresh_token"]})
    check("the thief's and the owner's newest token both die with it", st == 401, j)
    st, cur, *_ = cl.call("POST", "/api/auth/login", {"email": email, "password": pw3})
    tok = cur["access_token"]

    print("revoke")
    st, j, *_ = cl.call("DELETE", "/api/auth/sessions/" + mac["session_id"], token=tok)
    check("revoke the Mac session from the web", st == 200 and j["current"] is False, j)
    st, j, *_ = cl.call("GET", "/api/auth/me", token=r2["access_token"])
    check("revoked Mac access token stops working at once", st == 401, j)
    st, j, *_ = cl.call("POST", "/api/auth/refresh", {"refresh_token": r2["refresh_token"]}, origin=None)
    check("revoked Mac refresh token stops working", st == 401, j)
    st, extra, *_ = cl.call("POST", "/api/auth/login", {"email": email, "password": pw3, "client": "mac", "device_label": "Studio"}, ua="NashMaxCapture/0.1")
    check("the Mac app can sign in directly with a password", st == 200 and extra["user"]["email"] == email, extra)
    st, j, *_ = cl.call("POST", "/api/auth/logout", {"refresh_token": extra["refresh_token"]}, origin=None)
    check("logout with only a refresh token", st == 200, j)
    st, j, *_ = cl.call("POST", "/api/auth/refresh", {"refresh_token": extra["refresh_token"]}, origin=None)
    check("logged-out refresh token is dead", st == 401, j)
    st, other, *_ = cl.call("POST", "/api/auth/login", {"email": email, "password": pw3})
    st, j, *_ = cl.call("POST", "/api/auth/logout-all", {"keep_current": True}, token=tok)
    check("sign out everywhere else", st == 200 and j["sessions_revoked"] >= 1, j)
    st, j, *_ = cl.call("GET", "/api/auth/me", token=other["access_token"])
    check("other sessions are gone", st == 401, j)

    print("delete account")
    st, j, *_ = cl.call("DELETE", "/api/auth/me", {"password": "wrong-password-0"}, token=tok)
    check("delete needs the password", st == 400 and j["error"]["field"] == "password", j)
    st, j, *_ = cl.call("DELETE", "/api/auth/me", {"password": pw3}, token=tok)
    check("delete account", st == 200 and j["deleted"], j)
    st, j, *_ = cl.call("POST", "/api/auth/login", {"email": email, "password": pw3})
    check("deleted account can't sign in", st == 401, j)
    st, j, *_ = cl.call("DELETE", "/api/auth/me", {}, token=social_tok)
    check("password-less account needs typed confirmation", st == 400 and j["error"]["field"] == "confirm", j)
    st, j, *_ = cl.call("DELETE", "/api/auth/me", {"confirm": "DELETE"}, token=social_tok)
    check("password-less account deletes with DELETE", st == 200, j)
    st, j, *_ = cl.call("GET", "/api/auth/dev/outbox?email=" + email)
    check("deleting the account clears its outbox mail", j["messages"] == [], j)


if __name__ == "__main__":
    main()
