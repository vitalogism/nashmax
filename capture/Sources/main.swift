// NashMax Capture: a native macOS host for the dummy Set 19 capture deck.
// AppKit window + menu bar item, a WKWebView that loads the bundled ui/ offline, and a small
// bridge (window.webkit.messageHandlers.nm) for the things a web page cannot do on its own.
// The NashMax account (Keychain, PKCE browser hand-off, nashmax:// callbacks) lives in Auth.swift.

import AppKit
import CoreGraphics
import ScreenCaptureKit
import WebKit

// MARK: - Palette (Arcade Night, from nashmax-site DESIGN.md)

extension NSColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(srgbRed: CGFloat((hex >> 16) & 0xff) / 255,
                  green: CGFloat((hex >> 8) & 0xff) / 255,
                  blue: CGFloat(hex & 0xff) / 255,
                  alpha: alpha)
    }
    static let nmBlack = NSColor(hex: 0x140c2e)
    static let nmYellow = NSColor(hex: 0xffd23f)
    static let nmEmber = NSColor(hex: 0xff3d8b)
}

// MARK: - Geometry

enum DeckSize {
    static let compact = NSSize(width: 420, height: 720)
    static let full = NSSize(width: 980, height: 700)
    static let minimum = NSSize(width: 400, height: 600)
    /// Content width at or above which the page lays out as the full studio.
    static let fullThreshold: CGFloat = 760
}

// MARK: - The X monogram, drawn as dots (two best responses crossing; the centre dot is lit)

enum Monogram {
    /// Dot centres of the X in the brand's 50 × 70 grid (centre dot excluded).
    static let dots: [CGPoint] = [
        CGPoint(x: 5, y: 5), CGPoint(x: 45, y: 5), CGPoint(x: 5, y: 15), CGPoint(x: 45, y: 15),
        CGPoint(x: 15, y: 25), CGPoint(x: 35, y: 25), CGPoint(x: 15, y: 45), CGPoint(x: 35, y: 45),
        CGPoint(x: 5, y: 55), CGPoint(x: 45, y: 55), CGPoint(x: 5, y: 65), CGPoint(x: 45, y: 65),
    ]
    static let centre = CGPoint(x: 25, y: 35)

    /// Menu bar image. Drawn lazily so `labelColor` resolves against the menu bar's own appearance.
    static func statusImage(recording: Bool, glow: CGFloat) -> NSImage {
        let size = NSSize(width: 14, height: 18)
        let image = NSImage(size: size, flipped: true) { rect in
            let scale = rect.height / 72
            let ox = (rect.width - 50 * scale) / 2
            let r = 4.1 * scale
            NSColor.labelColor.setFill()
            for p in dots {
                NSBezierPath(ovalIn: NSRect(x: ox + p.x * scale - r, y: 1 * scale + p.y * scale - r, width: 2 * r, height: 2 * r)).fill()
            }
            let c = NSPoint(x: ox + centre.x * scale, y: 1 * scale + centre.y * scale)
            if recording {
                let halo = r * (2.2 + glow)
                NSColor.nmYellow.withAlphaComponent(0.28 + 0.3 * glow).setFill()
                NSBezierPath(ovalIn: NSRect(x: c.x - halo, y: c.y - halo, width: 2 * halo, height: 2 * halo)).fill()
                NSColor.nmYellow.setFill()
            } else {
                NSColor.labelColor.withAlphaComponent(0.55).setFill()
            }
            let cr = r * 1.15
            NSBezierPath(ovalIn: NSRect(x: c.x - cr, y: c.y - cr, width: 2 * cr, height: 2 * cr)).fill()
            return true
        }
        image.isTemplate = false
        image.accessibilityDescription = recording ? "NashMax Capture, recording" : "NashMax Capture"
        return image
    }
}

// MARK: - App

/// Lines for snapshot-log.txt, shared by the snapshot steps and the async auth self-test.
@MainActor
final class SnapshotLog {
    var lines: [String] = []
    func append(_ line: String) { lines.append(line) }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    var window: NSWindow!
    var webView: WKWebView!
    var statusItem: NSStatusItem!
    var compactItem: NSMenuItem!
    var recordItem: NSMenuItem!
    var recording = false
    var compact = false
    var pulseTimer: Timer?
    var pulsePhase: CGFloat = 0
    var pageReady = false
    let snapshotDir: URL?
    var accountItem: NSMenuItem!
    var signInItem: NSMenuItem!
    var signOutItem: NSMenuItem!
    /// Snapshot runs keep tokens in memory so a headless render never touches the user's keychain session.
    lazy var auth = AuthController(useKeychain: snapshotDir == nil)

    override init() {
        let args = CommandLine.arguments
        if let i = args.firstIndex(of: "--snapshot"), i + 1 < args.count {
            snapshotDir = URL(fileURLWithPath: args[i + 1], isDirectory: true)
        } else {
            snapshotDir = nil
        }
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMainMenu()
        buildWindow()
        buildStatusItem()
        auth.attach(window: window)
        auth.onChange = { [weak self] in self?.pushAuth() }
        auth.showWindow = { [weak self] in self?.showWindow() }
        pushAuth()
        NSApp.activate(ignoringOtherApps: true)
    }

    /// nashmax://auth/callback?code=…&state=… from the browser (when ASWebAuthenticationSession isn't the one asking).
    func application(_ application: NSApplication, open urls: [URL]) {
        for url in urls where url.scheme == "nashmax" {
            if window != nil { showWindow() }
            Task { _ = await auth.handleCallback(url) }
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showWindow()
        return true
    }

    // Closing the window keeps the menu bar item alive; Quit ends the app.
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    // MARK: Window

    func buildWindow() {
        let frame = NSRect(origin: .zero, size: DeckSize.full)
        window = NSWindow(contentRect: frame,
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                          backing: .buffered, defer: false)
        window.title = "NashMax Capture"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = .nmBlack
        window.isMovableByWindowBackground = true
        // An empty unified toolbar makes the title bar 52 pt tall, so the traffic lights sit on the
        // centre line of the page's 52 px status strip.
        window.toolbar = NSToolbar(identifier: "NashMaxCaptureStrip")
        window.toolbarStyle = .unified
        window.titlebarSeparatorStyle = .none
        window.contentMinSize = DeckSize.minimum
        window.isReleasedWhenClosed = false
        window.delegate = self
        // Snapshot runs start from the full studio and leave the user's saved frame alone.
        if snapshotDir == nil {
            window.setFrameAutosaveName("NashMaxCaptureDeck")
            if !window.setFrameUsingName("NashMaxCaptureDeck") { window.center() }
        } else {
            window.center()
        }

        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "nm")
        // Tells the page it runs inside the native host before any of its scripts execute.
        let boot = WKUserScript(source: "window.NM_NATIVE = { platform: 'macos', version: '\(appVersion)' };",
                                injectionTime: .atDocumentStart, forMainFrameOnly: true)
        config.userContentController.addUserScript(boot)
        config.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")

        webView = WKWebView(frame: frame, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground") // the window's night ground shows while loading
        webView.underPageBackgroundColor = .nmBlack
        #if DEBUG
        webView.isInspectable = true
        #endif
        window.contentView = webView

        if let ui = Bundle.main.resourceURL?.appendingPathComponent("ui", isDirectory: true) {
            let index = ui.appendingPathComponent("index.html")
            webView.loadFileURL(index, allowingReadAccessTo: ui)
        }
        compact = window.frame.width < DeckSize.fullThreshold
        window.makeKeyAndOrderFront(nil)
    }

    var appVersion: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
    }

    func showWindow() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func windowDidResize(_ notification: Notification) {
        let isCompact = window.frame.width < DeckSize.fullThreshold
        if isCompact != compact {
            compact = isCompact
            compactItem?.state = compact ? .on : .off
            js("window.NM && NM.native.layout(\(compact))")
        }
    }

    /// Animates the window between the docked companion and the full studio, keeping its top-left corner fixed.
    func setCompact(_ on: Bool) {
        compact = on
        compactItem?.state = on ? .on : .off
        let target = on ? DeckSize.compact : DeckSize.full
        var f = window.frame
        let contentRect = window.contentRect(forFrameRect: f)
        let chrome = NSSize(width: f.width - contentRect.width, height: f.height - contentRect.height)
        let top = f.maxY
        f.size = NSSize(width: target.width + chrome.width, height: target.height + chrome.height)
        f.origin.y = top - f.height
        if let screen = window.screen?.visibleFrame {
            if f.maxX > screen.maxX { f.origin.x = max(screen.minX, screen.maxX - f.width) }
            if f.minY < screen.minY { f.origin.y = screen.minY }
        }
        NSAnimationContext.runAnimationGroup { ctx in
            ctx.duration = 0.32
            ctx.timingFunction = CAMediaTimingFunction(controlPoints: 0.16, 1, 0.3, 1)
            ctx.allowsImplicitAnimation = true
            window.animator().setFrame(f, display: true)
        }
        js("window.NM && NM.native.layout(\(on))")
    }

    // MARK: Menu bar item

    func buildStatusItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        statusItem.button?.image = Monogram.statusImage(recording: false, glow: 0)
        statusItem.button?.toolTip = "NashMax Capture"

        let menu = NSMenu()
        menu.addItem(withTitle: "Show Window", action: #selector(menuShow), keyEquivalent: "")
        recordItem = menu.addItem(withTitle: "Start Demo Recording", action: #selector(menuToggleRecording), keyEquivalent: "")
        compactItem = menu.addItem(withTitle: "Compact Mode", action: #selector(menuCompact), keyEquivalent: "")
        compactItem.state = compact ? .on : .off
        menu.addItem(.separator())
        menu.addItem(withTitle: "Open Daily 5", action: #selector(menuDaily), keyEquivalent: "")
        menu.addItem(.separator())
        accountItem = menu.addItem(withTitle: "Not signed in", action: nil, keyEquivalent: "")
        accountItem.isEnabled = false
        signInItem = menu.addItem(withTitle: "Sign In…", action: #selector(menuSignIn), keyEquivalent: "")
        signOutItem = menu.addItem(withTitle: "Sign Out", action: #selector(menuSignOut), keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit NashMax Capture", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        for item in menu.items where item.action != #selector(NSApplication.terminate(_:)) && item.action != nil { item.target = self }
        statusItem.menu = menu
        updateAccountMenu()
    }

    @objc func menuSignIn() {
        if auth.signedIn {
            Task { _ = await auth.openAccountWeb() }
        } else {
            showWindow()
            js("window.NM && NM.native.openAccount && NM.native.openAccount()")
        }
    }
    @objc func menuSignOut() { Task { _ = await auth.signOut() } }

    func updateAccountMenu() {
        guard accountItem != nil else { return }
        if let u = auth.user {
            let name = (u["display_name"] as? String) ?? "NashMax"
            let email = (u["email"] as? String).map { " · \($0)" } ?? ""
            accountItem.title = "Signed in as \(name)\(email)"
            signInItem.title = "Manage Account…"
            signOutItem.isHidden = false
        } else {
            accountItem.title = auth.waiting ? "Waiting for the browser…" : "Not signed in"
            signInItem.title = "Sign In…"
            signOutItem.isHidden = true
        }
    }

    /// Sends the account state to the page and the menu bar.
    func pushAuth() {
        updateAccountMenu()
        guard let data = try? JSONSerialization.data(withJSONObject: auth.payload()),
              let json = String(data: data, encoding: .utf8) else { return }
        js("window.NM && NM.native.auth && NM.native.auth(\(json))")
    }

    @objc func menuShow() { showWindow() }
    @objc func menuToggleRecording() {
        showWindow()
        js("window.NM && NM.native.toggleRecording()")
    }
    @objc func menuCompact() { setCompact(!compact) }
    @objc func menuDaily() { openDaily { _ in } }

    func setRecording(_ on: Bool) {
        guard on != recording else { return }
        recording = on
        recordItem?.title = on ? "Pause Demo Recording" : "Start Demo Recording"
        pulseTimer?.invalidate()
        pulseTimer = nil
        if on {
            pulsePhase = 0
            // The lit dot breathes about once every 2.4 s, like the page's rec dot.
            pulseTimer = Timer.scheduledTimer(withTimeInterval: 1.0 / 12, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let self else { return }
                    self.pulsePhase += 1.0 / 12 / 2.4
                    let glow = (1 - cos(self.pulsePhase * 2 * .pi)) / 2
                    self.statusItem.button?.image = Monogram.statusImage(recording: true, glow: glow)
                }
            }
        } else {
            statusItem.button?.image = Monogram.statusImage(recording: false, glow: 0)
        }
    }

    // MARK: Main menu (Edit keeps copy/paste working inside the web view)

    func buildMainMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About NashMax Capture", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide NashMax Capture", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Quit NashMax Capture", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)

        let editItem = NSMenuItem()
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit
        main.addItem(editItem)

        let viewItem = NSMenuItem()
        let view = NSMenu(title: "View")
        let c = view.addItem(withTitle: "Toggle Compact Mode", action: #selector(menuCompact), keyEquivalent: "1")
        c.target = self
        viewItem.submenu = view
        main.addItem(viewItem)

        let windowItem = NSMenuItem()
        let win = NSMenu(title: "Window")
        win.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        win.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowItem.submenu = win
        main.addItem(windowItem)
        NSApp.mainMenu = main
        NSApp.windowsMenu = win
    }

    // MARK: Bridge

    func js(_ source: String) {
        guard pageReady else { return }
        webView.evaluateJavaScript(source, completionHandler: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        pageReady = true
        js("window.NM && NM.native.layout(\(compact))")
        pushAuth()
        if let dir = snapshotDir {
            runSnapshots(into: dir)
        } else {
            Task { _ = await auth.status(validate: true) }
        }
    }

    // Links inside the page open in the default browser, never inside the deck.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        if let url = navigationAction.request.url, url.scheme == "http" || url.scheme == "https" {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else {
            replyHandler(nil, "Malformed bridge message")
            return
        }
        let arg = body["arg"]
        switch cmd {
        case "checkTftWindow":
            replyHandler(checkTftWindow(), nil)
        case "captureTestFrame":
            captureTestFrame { replyHandler($0, nil) }
        case "openExternalUrl":
            guard let s = arg as? String else { return replyHandler(nil, "openExternalUrl needs a URL string") }
            openExternal(s) { replyHandler($0, nil) }
        case "openDaily":
            openDaily { replyHandler($0, nil) }
        case "openPrivacySettings":
            openPrivacySettings()
            replyHandler(["ok": true], nil)
        case "setCompactMode":
            setCompact((arg as? Bool) ?? false)
            replyHandler(["ok": true, "compact": compact], nil)
        case "saveTraceJson":
            guard let s = arg as? String else { return replyHandler(nil, "saveTraceJson needs a JSON string") }
            replyHandler(saveTrace(s), nil)
        case "stateChanged":
            let state = (arg as? [String: Any]) ?? [:]
            setRecording((state["recording"] as? Bool) ?? false)
            replyHandler(["ok": true], nil)
        case "dragWindow":
            if let ev = NSApp.currentEvent, ev.type == .leftMouseDown || ev.type == .leftMouseDragged {
                window.performDrag(with: ev)
            }
            replyHandler(["ok": true], nil)
        case "zoomWindow":
            window.zoom(nil)
            replyHandler(["ok": true], nil)
        case "authStatus":
            Task { replyHandler(await auth.status(validate: (arg as? Bool) ?? false), nil) }
        case "authStartBrowser":
            let mode = ((arg as? [String: Any])?["mode"] as? String) ?? "sheet"
            Task { replyHandler(await auth.startBrowser(mode: mode == "browser" ? "browser" : "sheet"), nil) }
        case "authCancelBrowser":
            replyHandler(auth.cancelBrowser(), nil)
        case "authExchangeCode":
            guard let code = arg as? String, !code.isEmpty else { return replyHandler(nil, "authExchangeCode needs the code") }
            Task { replyHandler(await auth.exchange(code), nil) }
        case "authLogin":
            Task { replyHandler(await auth.login((arg as? [String: Any]) ?? [:]), nil) }
        case "authRegister":
            Task { replyHandler(await auth.register((arg as? [String: Any]) ?? [:]), nil) }
        case "authForgotPassword":
            Task { replyHandler(await auth.forgotPassword((arg as? [String: Any]) ?? [:]), nil) }
        case "authVerifyEmail":
            Task { replyHandler(await auth.verifyEmail((arg as? String) ?? ""), nil) }
        case "authRefresh":
            Task { replyHandler(["ok": await auth.refresh(), "auth": auth.payload()], nil) }
        case "authSignOut":
            Task { replyHandler(await auth.signOut(), nil) }
        case "openAccountWeb":
            Task { replyHandler(await auth.openAccountWeb(), nil) }
        default:
            replyHandler(nil, "Unknown bridge command: \(cmd)")
        }
    }

    // MARK: checkTftWindow: the live window list, owners and sizes (titles need Screen Recording)

    func checkTftWindow() -> [String: Any] {
        let opts: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
        let list = (CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]]) ?? []
        // Match the game's own processes, never a browser tab that merely mentions TFT in its title.
        let gameOwners = ["league of legends", "leagueoflegends", "teamfight tactics", "leagueclient", "leagueclientux"]
        var hits: [[String: Any]] = []
        for w in list {
            let owner = (w[kCGWindowOwnerName as String] as? String) ?? ""
            let layer = (w[kCGWindowLayer as String] as? Int) ?? 0
            guard layer == 0 else { continue }
            let o = owner.lowercased()
            if gameOwners.contains(where: { o.hasPrefix($0) }) { hits.append(w) }
        }
        // The in-game window ("League of Legends (TM) Client") wins over the lobby client.
        func rank(_ w: [String: Any]) -> Int {
            ((w[kCGWindowOwnerName as String] as? String) ?? "").lowercased().hasPrefix("leagueclient") ? 1 : 0
        }
        hits.sort { rank($0) < rank($1) }
        for w in hits {
            let owner = (w[kCGWindowOwnerName as String] as? String) ?? ""
            let name = (w[kCGWindowName as String] as? String) ?? ""
            var width = 0, height = 0
            if let b = w[kCGWindowBounds as String] as? [String: Any] {
                width = Int((b["Width"] as? Double) ?? 0)
                height = Int((b["Height"] as? Double) ?? 0)
            }
            let title = name.isEmpty ? owner : name
            return ["found": true, "title": title, "owner": owner, "width": width, "height": height,
                    "scanned": list.count, "status": "\(title) · \(width)×\(height)"]
        }
        return ["found": false, "scanned": list.count, "status": "Standby — TFT not open"]
    }

    // MARK: captureTestFrame: one desktop thumbnail through ScreenCaptureKit, or an explanation

    func captureTestFrame(_ done: @escaping @MainActor ([String: Any]) -> Void) {
        guard CGPreflightScreenCaptureAccess() else {
            done(["granted": false,
                  "message": "Screen Recording is off for NashMax Capture. Allow it in System Settings → Privacy & Security → Screen & System Audio Recording, then reopen the app."])
            return
        }
        Task { @MainActor in
            do {
                let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
                guard let display = content.displays.first else {
                    done(["granted": true, "ok": false, "message": "No display is available to capture."])
                    return
                }
                let filter = SCContentFilter(display: display, excludingWindows: [])
                let cfg = SCStreamConfiguration()
                let w = 640
                cfg.width = w
                cfg.height = Int(Double(w) * Double(display.height) / Double(max(display.width, 1)))
                cfg.showsCursor = false
                let cg = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: cfg)
                let rep = NSBitmapImageRep(cgImage: cg)
                guard let png = rep.representation(using: .png, properties: [:]) else {
                    done(["granted": true, "ok": false, "message": "The frame could not be encoded."])
                    return
                }
                done(["granted": true, "ok": true, "width": cg.width, "height": cg.height,
                      "display": "\(display.width)×\(display.height)",
                      "dataUrl": "data:image/png;base64," + png.base64EncodedString()])
            } catch {
                done(["granted": true, "ok": false, "message": "Capture failed: \(error.localizedDescription)"])
            }
        }
    }

    func openPrivacySettings() {
        // Registers the app in the Screen Recording list (the system shows its own prompt once), then opens the pane.
        _ = CGRequestScreenCaptureAccess()
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture") {
            NSWorkspace.shared.open(url)
        }
    }

    // MARK: openExternalUrl: NashMax pages only

    func openExternal(_ s: String, _ done: @escaping @MainActor ([String: Any]) -> Void) {
        guard let url = URL(string: s), let host = url.host,
              ["https", "http"].contains(url.scheme ?? ""),
              host == "nashmax.com" || host.hasSuffix(".nashmax.com") || host == "127.0.0.1" || host == "localhost" else {
            done(["ok": false, "message": "Only nashmax.com and local NashMax pages open from the deck."])
            return
        }
        let ok = NSWorkspace.shared.open(url)
        done(["ok": ok, "url": url.absoluteString])
    }

    /// Opens the local Daily 5 when the dev server answers, the public one otherwise.
    func openDaily(_ done: @escaping @MainActor ([String: Any]) -> Void) {
        let local = URL(string: "http://127.0.0.1:8765/daily/")!
        let live = URL(string: "https://nashmax.com/daily/")!
        var req = URLRequest(url: local)
        req.httpMethod = "HEAD"
        req.timeoutInterval = 0.8
        URLSession.shared.dataTask(with: req) { _, response, _ in
            let up = ((response as? HTTPURLResponse)?.statusCode ?? 0) == 200
            Task { @MainActor in
                let url = up ? local : live
                let ok = NSWorkspace.shared.open(url)
                done(["ok": ok, "url": url.absoluteString, "local": up])
            }
        }.resume()
    }

    // MARK: saveTraceJson

    func saveTrace(_ json: String) -> [String: Any] {
        guard let data = json.data(using: .utf8), (try? JSONSerialization.jsonObject(with: data)) != nil else {
            return ["ok": false, "message": "The trace is not valid JSON."]
        }
        do {
            let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            let dir = support.appendingPathComponent("NashMaxCapture/traces", isDirectory: true)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let stamp = ISO8601DateFormatter.string(from: Date(), timeZone: .current,
                                                    formatOptions: [.withFullDate, .withTime, .withDashSeparatorInDate])
            let file = dir.appendingPathComponent("set19-dummy-\(stamp).json")
            try data.write(to: file, options: .atomic)
            if snapshotDir == nil { NSWorkspace.shared.activateFileViewerSelecting([file]) }
            return ["ok": true, "path": file.path, "bytes": data.count]
        } catch {
            return ["ok": false, "message": "Could not write the trace: \(error.localizedDescription)"]
        }
    }

    // MARK: Snapshot mode (--snapshot <dir>): renders the real web view in each state, then quits

    func runSnapshots(into dir: URL) {
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var steps: [(String, Bool, String)] = [
            ("app-full-standby", false, "NM.debug.reset()"),
            ("app-full-recording", false, "NM.debug.seek(19)"),
            ("app-full-review", false, "NM.debug.finish()"),
            ("app-compact-standby", true, "NM.debug.reset()"),
            ("app-compact-recording", true, "NM.debug.seek(24)"),
            ("app-compact-review", true, "NM.debug.finish()"),
            // account: signed out (sign-in sheet, create account, waiting for the browser), then signed in
            ("app-full-account-signin", false, "NM.debug.reset(); NM.debug.account('signin')"),
            ("app-full-account-signup", false, "NM.debug.account('signup')"),
            ("app-full-account-waiting", false, "NM.debug.account('waiting')"),
            ("app-compact-account-signin", true, "NM.debug.account('signin')"),
        ]
        let log = SnapshotLog()
        let env = ProcessInfo.processInfo.environment
        let email = env["NASHMAX_SNAPSHOT_AUTH_EMAIL"] ?? "", password = env["NASHMAX_SNAPSHOT_AUTH_PASSWORD"] ?? ""
        let live = !email.isEmpty && !password.isEmpty
        // signed in: the real account when the self-test signed in, a sample profile otherwise
        let signedIn = live ? "NM.debug.account('signedin-live')" : "NM.debug.account('signedin')"
        steps.append(("app-full-account-signedin", false, signedIn))
        steps.append(("app-compact-account-signedin", true, signedIn))
        steps.append(("app-full-strip-signedin", false, "NM.debug.account('close')"))
        func step(_ i: Int) {
            if i == steps.count - 3 && live {
                // before the signed-in renders: sign in for real and walk the PKCE hand-off
                Task {
                    await self.auth.selfTest(email: email, password: password) { log.append($0) }
                    self.pushAuth()
                    try? await Task.sleep(nanoseconds: 300_000_000)
                    step2(i)
                }
                return
            }
            step2(i)
        }
        func step2(_ i: Int) {
            guard i < steps.count else {
                // the keychain code path, on a throwaway item
                let probe = Data("probe".utf8)
                let w = Keychain.write(probe, "snapshot-probe")
                let (r, rs) = Keychain.read("snapshot-probe")
                let d = Keychain.delete("snapshot-probe")
                log.append("keychain (\(Keychain.service)): write \(w == errSecSuccess ? "ok" : Keychain.message(w)), read \(rs == errSecSuccess && r == probe ? "ok" : Keychain.message(rs)), delete \(d == errSecSuccess ? "ok" : Keychain.message(d))")
                log.append("auth storage this run: \(self.auth.storage) (\(self.auth.storageNote))")
                if self.auth.signedIn {
                    Task {
                        _ = await self.auth.signOut()
                        log.append("authSignOut: \(self.auth.signedIn ? "still signed in (bug)" : "ok")")
                        finish()
                    }
                    return
                }
                finish()
                return
            }
            runStep(i)
        }
        func finish() {
            do {
                // Exercise the bridge end to end once and record what each call returned.
                let tft = self.checkTftWindow()
                log.append("checkTftWindow: \(tft["status"] ?? "?") (scanned \(tft["scanned"] ?? 0))")
                log.append("screenCapturePreflight: \(CGPreflightScreenCaptureAccess())")
                let save = self.saveTrace("{\"probe\":true}")
                log.append("saveTraceJson: \(save["path"] ?? save["message"] ?? "?")")
                if let p = save["path"] as? String { try? FileManager.default.removeItem(atPath: p) }
                try? log.lines.joined(separator: "\n").write(to: dir.appendingPathComponent("snapshot-log.txt"), atomically: true, encoding: .utf8)
                NSApp.terminate(nil)
            }
        }
        func runStep(_ i: Int) {
            let (name, compactStep, script) = steps[i]
            if compactStep != compact { setCompact(compactStep) }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) {
                self.webView.evaluateJavaScript(script) { _, err in
                    if let err { log.append("\(name): script error \(err.localizedDescription)") }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) {
                        let cfg = WKSnapshotConfiguration()
                        self.webView.takeSnapshot(with: cfg) { image, err in
                            if let image, let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
                               let png = rep.representation(using: .png, properties: [:]) {
                                try? png.write(to: dir.appendingPathComponent("\(name).png"))
                                log.append("\(name): \(Int(image.size.width))×\(Int(image.size.height))")
                            } else {
                                log.append("\(name): snapshot failed \(err?.localizedDescription ?? "")")
                            }
                            step(i + 1)
                        }
                    }
                }
            }
        }
        step(0)
    }
}

// MARK: - Entry

let app = NSApplication.shared
let delegate = MainActor.assumeIsolated { AppDelegate() }
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
