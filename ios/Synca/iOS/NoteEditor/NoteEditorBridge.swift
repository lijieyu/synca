import SwiftUI
import WebKit

@MainActor
final class NoteEditorCommands: ObservableObject {
    fileprivate weak var coordinator: NoteEditorBridge.Coordinator?
    func bookmark() async -> ScratchImageBookmark? {
        guard let coordinator, coordinator.ready else { return nil }
        let id = UUID()
        guard let result = await coordinator.dictionary("return window.captureNoteAnchor(id)", arguments: ["id":id.uuidString.lowercased()]),
              let base = result["base"], let template = result["template"], coordinator.parent.store.currentAccount else { return nil }
        return ScratchImageBookmark(id:id,base:base,template:template)
    }
    func insert(_ id: UUID, ids: [String], store: ScratchpadStore) async {
        defer { store.finishImageInsertion(id) }
        guard let coordinator, coordinator.ready, coordinator.parent.store === store, store.currentAccount else { return }
        if let result = await coordinator.dictionary("return window.insertNoteImages(id,ids)", arguments:["id":id.uuidString.lowercased(),"ids":ids]),
           let base = result["base"], let source = result["source"], store.currentAccount, !ids.allSatisfy({store.draft.content.contains("synca-image:" + $0)}) {
            store.editFromEditor(source, basedOn:base)
        }
    }
    func perform(_ action: String, _ value: String = "") {
        coordinator?.command(action, value)
    }
}

struct NoteEditorBridge: UIViewRepresentable {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.openURL) private var openURL
    @Environment(\.sizeCategory) private var sizeCategory
    @Environment(\.sidebarEdgePan) private var onDrawerPan
    @ObservedObject var store: ScratchpadStore
    let commands: NoteEditorCommands
    let query: String
    let request: UUID?
    let preview: (String) -> Void
    let hits: (Int, Int) -> Void
    let avoidHit: (CGFloat) -> Void
    let save: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let coordinator = context.coordinator
        config.setURLSchemeHandler(coordinator, forURLScheme: "synca-note")
        config.userContentController.add(coordinator, name: "note")
        let page = WKWebView(frame: .zero, configuration: config)
        page.accessibilityIdentifier = "scratch-editor"
        page.navigationDelegate = coordinator
        coordinator.page = page
        coordinator.sidebarPan = SidebarEdgePan(scrollView: page.scrollView) { [weak coordinator] state, translation, velocity in
            coordinator?.parent.onDrawerPan?(state, translation, velocity)
        }
        coordinator.sidebarPan?.isEnabled = onDrawerPan != nil
        commands.coordinator = coordinator
        page.load(URLRequest(url: Coordinator.documentURL))
        return page
    }
    func updateUIView(_ page: WKWebView, context: Context) {
        context.coordinator.parent = self
        context.coordinator.sidebarPan?.isEnabled = onDrawerPan != nil
        context.coordinator.update()
    }
    static func dismantleUIView(_ page: WKWebView, coordinator: Coordinator) {
        coordinator.parent.store.composition(false, owner: coordinator.compositionOwner)
        coordinator.ready = false
        coordinator.sidebarPan?.detach()
        coordinator.sidebarPan = nil
        coordinator.page = nil
        page.configuration.userContentController.removeScriptMessageHandler(forName: "note")
        page.navigationDelegate = nil
        page.stopLoading()
    }

    @MainActor final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler, WKURLSchemeHandler {
        static let documentURL = URL(string: "synca-note://editor/SyncaNote.html")!
        var parent: NoteEditorBridge
        weak var page: WKWebView?
        var sidebarPan: SidebarEdgePan?
        var ready = false
        private var nonce = UUID().uuidString
        private var source = ""
        private var generation = 0
        private var awaitingReplacement = false
        private var previousSource = ""
        private var composing = false
        let compositionOwner = UUID()
        private var lastRequest: UUID?
        private var lastQuery: String?
        private var appearance = ""
        private var assets: [String] = []
        private var tasks: [ObjectIdentifier: Task<Void, Never>] = [:]
        init(_ parent: NoteEditorBridge) { self.parent = parent }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
            navigationAction.request.url == Self.documentURL && navigationAction.targetFrame?.isMainFrame == true && navigationAction.navigationType == .other ? .allow : .cancel
        }
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            ready = false
            composing = false
            parent.store.composition(false, owner: compositionOwner)
            webView.load(URLRequest(url:Self.documentURL))
        }
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard webView.url == Self.documentURL, parent.store.currentAccount else { return }
            ready = false
            awaitingReplacement = false
            lastQuery = nil
            appearance = ""
            source = parent.store.draft.content
            generation = 0
            nonce = UUID().uuidString
            let keys = ["editor":"scratch.editor","placeholder":"scratch.placeholder","image":"scratch.preview","actions":"scratch.images","task":"scratch.toggle_task",
                        "left":"scratch.move_left","right":"scratch.move_right","drag":"scratch.drag",
                        "copy":"common.copy","remove":"common.delete"]
            let options: [String: Any] = ["source": source, "session": nonce,
                "labels": keys.mapValues(AppLocalization.string)]
            webView.callAsyncJavaScript("window.startNote(options)", arguments: ["options": options], in: nil, in: .page) { [weak self] result in
                if case .failure = result { self?.parent.store.error = String(syncaLocalized: "scratch.editor_error") }
            }
        }
        func dictionary(_ script: String, arguments: [String:Any]) async -> [String:String]? {
            guard ready, parent.store.currentAccount, let page else { return nil }
            return await withCheckedContinuation { result in
                page.callAsyncJavaScript(script,arguments:arguments,in:nil,in:.page) { response in
                    if case .success(let value) = response { result.resume(returning:value as? [String:String]) }
                    else { result.resume(returning:nil) }
                }
            }
        }
        func command(_ action: String, _ value: String = "") {
            guard ready, parent.store.currentAccount else { return }
            page?.callAsyncJavaScript("window.noteAction(action,value)", arguments: ["action": action,"value": value], in: nil, in: .page) { [weak self] result in
                if case .failure = result { self?.parent.store.error = String(syncaLocalized: "scratch.editor_error") }
            }
        }
        func update() {
            guard ready, parent.store.currentAccount else { return }
            let style = parent.scheme == .dark ? "dark" : "light"
            let category = UIContentSizeCategory(parent.sizeCategory)
            let traits = UITraitCollection(preferredContentSizeCategory: category)
            let size = UIFont.preferredFont(forTextStyle: .body, compatibleWith: traits).pointSize
            let increasedContrast = parent.contrast == .increased
            let presentation = "\(style)-\(size)-\(increasedContrast)"
            if appearance != presentation {
                appearance = presentation
                let linkTraits: UITraitCollection
                let linkStyle: UIUserInterfaceStyle = parent.scheme == .dark ? .dark : .light
                let contrast: UIAccessibilityContrast = increasedContrast ? .high : .normal
                if #available(iOS 17.0, *) {
                    linkTraits = UITraitCollection { $0.userInterfaceStyle = linkStyle; $0.accessibilityContrast = contrast }
                } else {
                    linkTraits = UITraitCollection(traitsFrom: [.init(userInterfaceStyle: linkStyle), .init(accessibilityContrast: contrast)])
                }
                var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0
                UIColor.link.resolvedColor(with: linkTraits).getRed(&r, green: &g, blue: &b, alpha: nil)
                let linkColor = [r, g, b].map { String(Int(($0 * 255).rounded())) }.joined(separator: ",")
                command("appearance", "{\"scheme\":\"\(style)\",\"size\":\(size),\"linkColor\":\"rgb(\(linkColor))\"}")
            }
            let fresh = parent.store.draft.content
            if !awaitingReplacement, !composing, source != fresh {
                let replacement: [String: Any] = ["source": fresh,"expected": source,"generation": generation+1]
                if let data = try? JSONSerialization.data(withJSONObject: replacement), let payload = String(data: data, encoding: .utf8) {
                    awaitingReplacement = true
                    generation += 1
                    previousSource = source
                    source = fresh
                    command("replace", payload)
                }
            }
            if lastRequest != parent.request || lastQuery != parent.query {
                lastRequest = parent.request
                lastQuery = parent.query
                command("search", parent.query)
            }
            let nextAssets = parent.store.images.map(\.id)
            if nextAssets != assets { assets = nextAssets; command("assets") }
        }
        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.webView === page, message.frameInfo.isMainFrame, message.frameInfo.request.url == Self.documentURL,
                  parent.store.currentAccount, let body = message.body as? [String: Any], body["session"] as? String == nonce,
                  let type = body["type"] as? String else { return }
            switch type {
            case "ready": ready = true; update()
            case "composition":
                composing = body["active"] as? Bool ?? false
                parent.store.composition(composing, owner: compositionOwner)
                if !composing { update() }
            case "edit", "resend":
                guard let text = body["source"] as? String, let received = body["generation"] as? Int else { return }
                let base: String
                if received != generation {
                    guard awaitingReplacement, received == generation-1 else { return }
                    base = previousSource
                    previousSource = text
                    if type == "resend" {
                        awaitingReplacement = false
                        generation = received
                        source = text
                    }
                } else {
                    base = source
                    source = text
                }
                if text != base { parent.store.editFromEditor(text, basedOn: base) }
                if type == "resend", !composing { update() }
            case "ack":
                guard body["generation"] as? Int == generation else { return }
                awaitingReplacement = false
                update()
            case "matchPosition": parent.avoidHit(CGFloat(body["offset"] as? Double ?? 0))
            case "openLink":
                guard ready, !composing, let raw = body["url"] as? String, let url = URL(string: raw),
                      let scheme = url.scheme?.lowercased() else { return }
                switch scheme {
                case "http", "https": guard url.host?.isEmpty == false else { return }
                case "mailto", "tel": guard !url.path.isEmpty else { return }
                default: return
                }
                parent.openURL(url)
            case "save": if !composing { parent.save() }
            case "hits": parent.hits(body["index"] as? Int ?? 0, body["total"] as? Int ?? 0)
            case "copy", "preview":
                guard let id = body["id"] as? String, UUID(uuidString: id) != nil,
                      let url = parent.store.previewImageURL(id: id) else { return }
                if type == "preview" { parent.preview(id) }
                else { Task {
                    do {
                        let data = try await ImageCache.loadData(for: url, authorizationToken: APIClient.shared.token)
                        guard parent.store.currentAccount else { return }
                        if !ImageClipboard.write(data) { throw CocoaError(.fileReadCorruptFile) }
                    } catch { if parent.store.currentAccount { parent.store.error = error.localizedDescription } }
                } }
            case "error": parent.store.error = String(syncaLocalized: "scratch.editor_error")
            default: break
            }
        }

        // Keep PNG encoding off the UI thread. A square fits the 760 pt column at 2x.
        private nonisolated static func noteImageData(for url: URL, token: String?, single: Bool) async throws -> Data {
            let thumb = try await ImageCache.thumbnail(
                for: url, authorizationToken: token,
                maximumPixelSize: single ? 4096 : 640,
                maximumPixelCount: single ? 1536 * 1536 : nil
            )
            try Task.checkCancellation()
            guard let encoded = UIImage(cgImage: thumb).pngData() else { throw URLError(.cannotDecodeContentData) }
            return encoded
        }

        func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
            let key = ObjectIdentifier(urlSchemeTask)
            tasks[key] = Task { @MainActor [weak self] in
                guard let self, let url = urlSchemeTask.request.url else { return }
                defer { tasks.removeValue(forKey: key) }
                do {
                    let data: Data
                    let mime: String
                    if url == Self.documentURL || url.absoluteString == "synca-note://editor/SyncaNote.js" {
                        let script = url.pathExtension == "js"
                        guard let file = Bundle.main.url(forResource: "SyncaNote", withExtension: script ? "js" : "html") else { throw URLError(.fileDoesNotExist) }
                        data = try Data(contentsOf: file, options: .mappedIfSafe)
                        mime = script ? "application/javascript" : "text/html"
                    } else {
                        let id = url.lastPathComponent
                        guard url.host == "asset", UUID(uuidString: id) != nil,
                              url.path == "/"+id, let imageURL = parent.store.previewImageURL(id: id) else { throw URLError(.badURL) }
                        let token = APIClient.shared.token
                        data = try await Self.noteImageData(for: imageURL, token: token, single: url.query == "layout=single")
                        guard parent.store.currentAccount, token == APIClient.shared.token else { throw CancellationError() }
                        mime = "image/png"
                    }
                    guard !Task.isCancelled else { return }
                    urlSchemeTask.didReceive(URLResponse(url: url, mimeType: mime, expectedContentLength: data.count, textEncodingName: mime == "image/png" ? nil : "utf-8"))
                    urlSchemeTask.didReceive(data)
                    urlSchemeTask.didFinish()
                } catch { if !Task.isCancelled { urlSchemeTask.didFailWithError(error) } }
            }
        }
        func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
            tasks.removeValue(forKey: ObjectIdentifier(urlSchemeTask))?.cancel()
        }
    }
}


typealias SidebarEdgePanHandler = @MainActor @Sendable (UIGestureRecognizer.State, CGFloat, CGFloat) -> Void

private struct SidebarEdgePanKey: EnvironmentKey {
    static let defaultValue: SidebarEdgePanHandler? = nil
}
extension EnvironmentValues {
    var sidebarEdgePan: SidebarEdgePanHandler? {
        get { self[SidebarEdgePanKey.self] }
        set { self[SidebarEdgePanKey.self] = newValue }
    }
}

/// Shared arbitration for the native feed and WebKit note. Only the 32 pt edge
/// owns a horizontal opening gesture; scrolling and editor gestures elsewhere stay native.
final class SidebarEdgePan: NSObject, UIGestureRecognizerDelegate {
    static let projectionDuration: CGFloat = 0.2
    private static let activationWidth: CGFloat = 32
    private static let horizontalBias: CGFloat = 1.5
    private weak var scrollView: UIScrollView?
    private let tracksFromTouchDown: Bool
    private var touchDownX: CGFloat?
    private let action: (UIGestureRecognizer.State, CGFloat, CGFloat) -> Void
    private lazy var pan: UIPanGestureRecognizer = {
        let pan = UIPanGestureRecognizer(target: self, action: #selector(handle(_:)))
        pan.delegate = self; pan.maximumNumberOfTouches = 1
        return pan
    }()
    var isEnabled: Bool {
        get { pan.isEnabled }
        set { if pan.isEnabled != newValue { pan.isEnabled = newValue } }
    }
    init(scrollView: UIScrollView, tracksFromTouchDown: Bool = false,
         action: @escaping (UIGestureRecognizer.State, CGFloat, CGFloat) -> Void) {
        self.scrollView = scrollView
        self.tracksFromTouchDown = tracksFromTouchDown
        self.action = action
        super.init()
        scrollView.addGestureRecognizer(pan)
        scrollView.panGestureRecognizer.require(toFail: pan)
    }
    func detach() { scrollView?.removeGestureRecognizer(pan); scrollView = nil }
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        guard let scrollView else { return false }
        let x = touch.location(in: scrollView).x - scrollView.bounds.minX
        guard x >= 0 && x < Self.activationWidth else { return false }
        // The feed needs the distance UIKit consumes while deciding between a pan and a scroll.
        if tracksFromTouchDown && gestureRecognizer.numberOfTouches == 0 {
            touchDownX = touch.location(in: scrollView.window).x
        }
        return true
    }
    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        guard let scrollView else { return false }
        let delta = pan.translation(in: scrollView)
        return delta.x > 0 && delta.x > abs(delta.y) * Self.horizontalBias
    }
    @objc private func handle(_ pan: UIPanGestureRecognizer) {
        guard let scrollView else { return }
        let translation = touchDownX.map { pan.location(in: scrollView.window).x - $0 }
            ?? pan.translation(in: scrollView).x
        action(pan.state, translation, pan.velocity(in: scrollView).x)
    }
}
