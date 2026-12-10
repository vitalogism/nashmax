// NashMax account for the Mac app: Keychain storage, PKCE (S256), the browser hand-off
// (ASWebAuthenticationSession or the default browser, both returning to nashmax://auth/callback),
// and direct email/password sign-in against the NashMax auth server (nashmax-site/server/auth_server.py).

import AppKit
import AuthenticationServices
import CryptoKit
import Foundation
import Security

// MARK: - Keychain (generic passwords under one service)

enum Keychain {
    static let service = "com.nashmax.capture.auth"

    private static func base(_ account: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service,
         kSecAttrAccount as String: account]
    }

    static func read(_ account: String) -> (Data?, OSStatus) {
        var q = base(account)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &out)
        return (out as? Data, status)
    }

    @discardableResult
    static func write(_ data: Data, _ account: String) -> OSStatus {
        let q = base(account)
        let attrs: [String: Any] = [kSecValueData as String: data]
        var status = SecItemUpdate(q as CFDictionary, attrs as CFDictionary)
        if status == errSecItemNotFound {
            var add = q
            add[kSecValueData as String] = data
            add[kSecAttrLabel as String] = "NashMax Capture sign-in"
            add[kSecAttrDescription as String] = "NashMax account tokens"
            status = SecItemAdd(add as CFDictionary, nil)
        }
        return status
    }

    @discardableResult
    static func delete(_ account: String) -> OSStatus {
        SecItemDelete(base(account) as CFDictionary)
    }

    static func message(_ status: OSStatus) -> String {
        (SecCopyErrorMessageString(status, nil) as String?) ?? "OSStatus \(status)"
    }
}

// MARK: - PKCE

enum PKCE {
    static func random(_ count: Int) -> String {
        var bytes = [UInt8](repeating: 0, count: count)
        let status = SecRandomCopyBytes(kSecRandomDefault, count, &bytes)
        precondition(status == errSecSuccess, "SecRandomCopyBytes failed")
        return base64url(Data(bytes))
    }

    static func base64url(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    /// S256: BASE64URL(SHA256(ASCII(code_verifier)))
    static func challenge(for verifier: String) -> String {
        base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
    }
}

/// Presents ASWebAuthenticationSession over the deck window.
final class AuthAnchor: NSObject, ASWebAuthenticationPresentationContextProviding {
    let window: NSWindow
    init(window: NSWindow) { self.window = window }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { window }
}

// MARK: - Controller

@MainActor
final class AuthController {
    static let redirectURI = "nashmax://auth/callback"

    /// Tokens and the profile, as the server returned them plus `base` and `expires_at`.
    private(set) var session: [String: Any]?
    /// "keychain" when tokens persist in the login keychain, "memory" when they live only for this run.
    private(set) var storage = "keychain"
    private(set) var storageNote = ""
    private(set) var server: String?
    private(set) var site: String?
    private(set) var offline = false
    private(set) var message = ""
    private var pending: [String: Any]?      // state, verifier, base, started
    private var webSession: ASWebAuthenticationSession?
    private var anchor: AuthAnchor?
    private let useKeychain: Bool

    /// Called whenever the account state changes (pushes to the page and the menu bar).
    var onChange: () -> Void = {}
    var showWindow: () -> Void = {}

    init(useKeychain: Bool) {
        self.useKeychain = useKeychain
        if !useKeychain {
            storage = "memory"
            storageNote = "Snapshot run: tokens stay in memory."
        }
        load()
    }

    func attach(window: NSWindow) { anchor = AuthAnchor(window: window) }

    var signedIn: Bool { session != nil }
    var waiting: Bool { pending != nil }
    var user: [String: Any]? { session?["user"] as? [String: Any] }
    var deviceLabel: String { String((Host.current().localizedName ?? "Mac").prefix(40)) }

    // MARK: storage

    private func load() {
        guard useKeychain else { return }
        let (data, status) = Keychain.read("session")
        if status == errSecSuccess, let data, let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            session = obj
        } else if status != errSecItemNotFound && status != errSecSuccess {
            storage = "memory"
            storageNote = "Keychain unavailable (\(Keychain.message(status))). You'll sign in again next launch."
        }
        let (p, pst) = Keychain.read("pending")
        if pst == errSecSuccess, let p, let obj = try? JSONSerialization.jsonObject(with: p) as? [String: Any],
           let started = obj["started"] as? Double, Date().timeIntervalSince1970 - started < 600 {
            pending = obj
        }
    }

    private func persist(_ account: String, _ value: [String: Any]?) {
        guard useKeychain, storage == "keychain" else { return }
        guard let value, let data = try? JSONSerialization.data(withJSONObject: value) else {
            Keychain.delete(account)
            return
        }
        let status = Keychain.write(data, account)
        if status != errSecSuccess {
            storage = "memory"
            storageNote = "Keychain refused the tokens (\(Keychain.message(status))). You'll sign in again next launch."
        }
    }

    private func save(_ res: [String: Any], base: String) {
        guard res["access_token"] is String, res["refresh_token"] is String else { return }
        var s = res
        s["base"] = base
        s["expires_at"] = Date().timeIntervalSince1970 + ((res["expires_in"] as? Double) ?? 900)
        session = s
        persist("session", s)
        message = ""
        offline = false
    }

    private func clearSession(_ note: String = "") {
        session = nil
        persist("session", nil)
        message = note
    }

    private func setPending(_ p: [String: Any]?) {
        pending = p
        persist("pending", p)
    }

    // MARK: the state the page and menu show

    func payload() -> [String: Any] {
        var out: [String: Any] = [
            "signedIn": signedIn, "storage": storage, "storageNote": storageNote,
            "server": server ?? NSNull(), "site": site ?? NSNull(), "offline": offline,
            "pending": pending != nil, "message": message, "device": deviceLabel,
        ]
        if let user { out["user"] = user }
        if let sid = session?["session_id"] { out["sessionId"] = sid }
        return out
    }

    private func changed() { onChange() }

    // MARK: where the server and the site are

    private var env: [String: String] { ProcessInfo.processInfo.environment }

    func resolveServer() async -> String? {
        var candidates: [String] = []
        if let e = env["NASHMAX_AUTH_BASE"], !e.isEmpty { candidates.append(e) }
        if let d = UserDefaults.standard.string(forKey: "authBase"), !d.isEmpty { candidates.append(d) }
        if let b = session?["base"] as? String { candidates.append(b) }
        candidates.append("http://127.0.0.1:8788")
        var seen = Set<String>()
        for raw in candidates {
            let c = raw.hasSuffix("/") ? String(raw.dropLast()) : raw
            guard seen.insert(c).inserted, let url = URL(string: c + "/api/auth/health") else { continue }
            var req = URLRequest(url: url)
            req.timeoutInterval = 1.5
            if let (data, resp) = try? await URLSession.shared.data(for: req),
               (resp as? HTTPURLResponse)?.statusCode == 200,
               let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               j["service"] as? String == "nashmax-auth" {
                server = c
                return c
            }
        }
        server = nil
        return nil
    }

    func resolveSite() async -> String {
        if let e = env["NASHMAX_SITE_URL"], !e.isEmpty { site = e; return e }
        if let d = UserDefaults.standard.string(forKey: "siteBase"), !d.isEmpty { site = d; return d }
        var req = URLRequest(url: URL(string: "http://127.0.0.1:8765/account/")!)
        req.httpMethod = "HEAD"
        req.timeoutInterval = 0.8
        let up = ((try? await URLSession.shared.data(for: req))?.1 as? HTTPURLResponse)?.statusCode == 200
        let s = up ? "http://127.0.0.1:8765" : "https://nashmax.com"
        site = s
        return s
    }

    // MARK: HTTP

    private func call(_ base: String, _ method: String, _ path: String, _ body: [String: Any]? = nil, token: String? = nil) async -> (Int, [String: Any]) {
        guard let url = URL(string: base + path) else { return (0, Self.failure("bad_url", "The account server address is malformed.")) }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.timeoutInterval = 15
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue("NashMaxCapture/\(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0") (macOS)", forHTTPHeaderField: "User-Agent")
        if let token { req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        do {
            let (data, resp) = try await URLSession.shared.data(for: req)
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let json = (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
            return (status, json)
        } catch {
            return (0, Self.failure("network", "Can't reach the NashMax account server. Check your connection and try again."))
        }
    }

    static func failure(_ code: String, _ message: String) -> [String: Any] {
        ["error": ["code": code, "message": message]]
    }

    static func errorMessage(_ json: [String: Any]) -> String {
        ((json["error"] as? [String: Any])?["message"] as? String) ?? "Something went wrong. Try again."
    }

    private func result(_ status: Int, _ json: [String: Any]) -> [String: Any] {
        if (200..<300).contains(status) {
            var out = json
            out["ok"] = true
            out.removeValue(forKey: "access_token")
            out.removeValue(forKey: "refresh_token")
            out["auth"] = payload()
            return out
        }
        let e = (json["error"] as? [String: Any]) ?? [:]
        return ["ok": false, "status": status, "code": e["code"] ?? "error", "field": e["field"] ?? NSNull(),
                "message": Self.errorMessage(json), "auth": payload()]
    }

    private func noServer() -> [String: Any] {
        ["ok": false, "code": "no_server",
         "message": "Can't reach the NashMax account server. Start it (python3 server/auth_server.py) or set its address with `defaults write com.nashmax.capture authBase <url>`.",
         "auth": payload()]
    }

    // MARK: tokens

    /// A current access token, refreshing first when it is about to expire.
    func accessToken() async -> String? {
        guard let s = session, let token = s["access_token"] as? String else { return nil }
        let exp = (s["expires_at"] as? Double) ?? 0
        if exp - 30 > Date().timeIntervalSince1970 { return token }
        return await refresh() ? session?["access_token"] as? String : nil
    }

    @discardableResult
    func refresh() async -> Bool {
        guard let s = session, let rt = s["refresh_token"] as? String, let base = s["base"] as? String else { return false }
        let (status, json) = await call(base, "POST", "/api/auth/refresh", ["refresh_token": rt])
        if status == 200 {
            save(json, base: base)
            changed()
            return true
        }
        if status == 0 { offline = true; changed(); return false }
        if status == 409 { load(); return session?["refresh_token"] as? String != rt }   // another copy rotated it
        clearSession(Self.errorMessage(json))
        changed()
        return false
    }

    // MARK: bridge commands

    func status(validate: Bool) async -> [String: Any] {
        if validate, let s = session, let base = s["base"] as? String {
            if let token = await accessToken() {
                let (code, json) = await call(base, "GET", "/api/auth/me", token: token)
                if code == 200, let u = json["user"] as? [String: Any] {
                    var next = s
                    next["user"] = u
                    if let fresh = session { next = fresh; next["user"] = u }
                    session = next
                    persist("session", next)
                    offline = false
                } else if code == 401 {
                    clearSession("This Mac was signed out of NashMax. Sign in again.")
                } else if code == 0 {
                    offline = true
                }
            }
            changed()
        }
        if server == nil { _ = await resolveServer() }
        return payload()
    }

    func login(_ arg: [String: Any]) async -> [String: Any] {
        guard let base = await resolveServer() else { return noServer() }
        let body: [String: Any] = ["email": arg["email"] ?? "", "password": arg["password"] ?? "",
                                   "client": "mac", "device_label": deviceLabel]
        let (status, json) = await call(base, "POST", "/api/auth/login", body)
        if status == 200 { save(json, base: base); changed() }
        return result(status, json)
    }

    func register(_ arg: [String: Any]) async -> [String: Any] {
        guard let base = await resolveServer() else { return noServer() }
        var body: [String: Any] = ["client": "mac", "device_label": deviceLabel]
        for k in ["email", "password", "display_name", "riot_id", "riot_region"] { if let v = arg[k] { body[k] = v } }
        let (status, json) = await call(base, "POST", "/api/auth/register", body)
        if status == 200 { save(json, base: base); changed() }
        return result(status, json)
    }

    func forgotPassword(_ arg: [String: Any]) async -> [String: Any] {
        guard let base = await resolveServer() else { return noServer() }
        let (status, json) = await call(base, "POST", "/api/auth/password/forgot", ["email": arg["email"] ?? ""])
        return result(status, json)
    }

    func verifyEmail(_ code: String) async -> [String: Any] {
        guard let base = session?["base"] as? String, let token = await accessToken() else {
            return ["ok": false, "message": "Sign in first.", "auth": payload()]
        }
        let (status, json) = await call(base, "POST", "/api/auth/verify-email", ["code": code], token: token)
        if status == 200 { _ = await self.status(validate: true) }
        return result(status, json)
    }

    func signOut() async -> [String: Any] {
        if let s = session, let base = s["base"] as? String {
            let token = s["access_token"] as? String
            _ = await call(base, "POST", "/api/auth/logout", ["refresh_token": s["refresh_token"] ?? ""], token: token)
        }
        clearSession()
        changed()
        return ["ok": true, "auth": payload()]
    }

    // MARK: browser hand-off (OAuth 2.0 authorization code + PKCE S256)

    /// Opens /account/?app=mac on the site. `mode` "sheet" uses ASWebAuthenticationSession; "browser" the default browser.
    func startBrowser(mode: String, open: Bool = true) async -> [String: Any] {
        guard let base = await resolveServer() else { return noServer() }
        let site = await resolveSite()
        let verifier = PKCE.random(32)
        let state = PKCE.random(16)
        setPending(["state": state, "verifier": verifier, "base": base, "started": Date().timeIntervalSince1970])
        var comps = URLComponents(string: site + "/account/")!
        comps.queryItems = [
            URLQueryItem(name: "app", value: "mac"),
            URLQueryItem(name: "state", value: state),
            URLQueryItem(name: "code_challenge", value: PKCE.challenge(for: verifier)),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "redirect_uri", value: Self.redirectURI),
            URLQueryItem(name: "device", value: deviceLabel),
            URLQueryItem(name: "authBase", value: base),
        ]
        guard let url = comps.url else { return ["ok": false, "message": "Couldn't build the sign-in address."] }
        message = ""
        if open {
            if mode == "sheet", let anchor {
                let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "nashmax") { [weak self] callback, error in
                    let cancelled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                    let text = error.map { $0.localizedDescription }
                    Task { @MainActor in self?.sheetFinished(callback, cancelled: cancelled, error: text) }
                }
                session.presentationContextProvider = anchor
                session.prefersEphemeralWebBrowserSession = false
                webSession = session
                if !session.start() {
                    webSession = nil
                    NSWorkspace.shared.open(url)
                }
            } else {
                NSWorkspace.shared.open(url)
            }
        }
        changed()
        return ["ok": true, "url": url.absoluteString, "mode": mode, "auth": payload()]
    }

    private func sheetFinished(_ url: URL?, cancelled: Bool, error: String?) {
        webSession = nil
        if let url {
            Task { _ = await handleCallback(url) }
        } else {
            message = cancelled ? "Browser sign-in closed. Paste the code from the page, or try again." : (error ?? "Browser sign-in failed.")
            changed()
        }
    }

    func cancelBrowser() -> [String: Any] {
        webSession?.cancel()
        webSession = nil
        setPending(nil)
        message = ""
        changed()
        return ["ok": true, "auth": payload()]
    }

    /// nashmax://auth/callback?code=…&state=… (or ?error=access_denied&state=…)
    func handleCallback(_ url: URL) async -> [String: Any] {
        guard url.scheme == "nashmax", url.host == "auth", url.path == "/callback",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems else {
            return ["ok": false, "message": "That link isn't a NashMax sign-in."]
        }
        func q(_ name: String) -> String? { items.first { $0.name == name }?.value }
        guard let p = pending, let expected = p["state"] as? String else {
            message = "This sign-in didn't start in this app, or it expired. Choose Sign in again."
            changed()
            return ["ok": false, "message": message, "auth": payload()]
        }
        guard q("state") == expected else {
            message = "This sign-in belongs to another request. Choose Sign in again."
            changed()
            return ["ok": false, "code": "state_mismatch", "message": message, "auth": payload()]
        }
        if let err = q("error") {
            setPending(nil)
            message = err == "access_denied" ? "Sign-in was cancelled in the browser." : "The browser reported: \(err)."
            changed()
            return ["ok": false, "message": message, "auth": payload()]
        }
        guard let code = q("code") else { return ["ok": false, "message": "The link carried no code."] }
        return await exchange(code)
    }

    /// Trades an authorization code (from the callback, or pasted by hand) and the pending verifier for tokens.
    func exchange(_ code: String) async -> [String: Any] {
        guard let p = pending, let verifier = p["verifier"] as? String, let base = p["base"] as? String else {
            return ["ok": false, "code": "no_pending",
                    "message": "Start with Continue in browser, approve there, then paste the code it shows.", "auth": payload()]
        }
        let body: [String: Any] = ["code": code.trimmingCharacters(in: .whitespacesAndNewlines), "code_verifier": verifier,
                                   "redirect_uri": Self.redirectURI, "device_label": deviceLabel]
        let (status, json) = await call(base, "POST", "/api/auth/desktop/token", body)
        if status == 200 {
            save(json, base: base)
            setPending(nil)
            showWindow()
        } else {
            message = Self.errorMessage(json)
            if (json["error"] as? [String: Any])?["code"] as? String == "invalid_grant" { setPending(nil) }
        }
        changed()
        return result(status, json)
    }

    func openAccountWeb() async -> [String: Any] {
        let site = await resolveSite()
        var comps = URLComponents(string: site + "/account/")!
        if let base = server ?? (session?["base"] as? String) {
            comps.queryItems = [URLQueryItem(name: "authBase", value: base)]   // the page talks to the same server as the app
        }
        guard let url = comps.url else { return ["ok": false] }
        let ok = NSWorkspace.shared.open(url)
        return ["ok": ok, "url": url.absoluteString]
    }

    // MARK: snapshot self-test: a real sign-in, the PKCE hand-off through the callback handler, refresh

    func selfTest(email: String, password: String, log: (String) -> Void) async {
        let r = await login(["email": email, "password": password])
        log("authLogin: \(r["ok"] as? Bool == true ? "ok, \((user?["email"] as? String) ?? "?") via \(server ?? "?")" : "failed — \(r["message"] ?? "")")")
        guard signedIn, let base = server, let token = await accessToken() else { return }

        // The web page's half, done here so the test needs no browser: approve this app's PKCE challenge.
        _ = await startBrowser(mode: "browser", open: false)
        guard let p = pending, let state = p["state"] as? String, let verifier = p["verifier"] as? String else { return }
        let (st, auth) = await call(base, "POST", "/api/auth/desktop/authorize",
                                    ["code_challenge": PKCE.challenge(for: verifier), "code_challenge_method": "S256",
                                     "state": state, "redirect_uri": Self.redirectURI, "device_label": deviceLabel], token: token)
        log("desktop/authorize: HTTP \(st)\(auth["code"] != nil ? " code minted" : " — \(Self.errorMessage(auth))")")
        if let redirect = auth["redirect"] as? String, let url = URL(string: redirect) {
            let forged = URL(string: redirect.replacingOccurrences(of: "state=", with: "state=x"))!
            let bad = await handleCallback(forged)
            log("callback with a wrong state: \(bad["ok"] as? Bool == true ? "ACCEPTED (bug)" : "rejected")")
            let good = await handleCallback(url)
            log("callback nashmax://auth/callback → token exchange: \(good["ok"] as? Bool == true ? "ok, session \(session?["session_id"] ?? "?")" : "failed — \(good["message"] ?? "")")")
        }
        if let s = session { var x = s; x["expires_at"] = 0.0; session = x }
        let refreshed = await refresh()
        log("refresh (rotation): \(refreshed ? "ok" : "failed")")
        if let t = await accessToken() {
            let (code, json) = await call(base, "GET", "/api/auth/sessions", token: t)
            let macs = ((json["sessions"] as? [[String: Any]]) ?? []).filter { $0["client"] as? String == "mac" }.count
            log("sessions: HTTP \(code), \(macs) NashMax Capture (macOS) sessions listed")
        }
    }
}
