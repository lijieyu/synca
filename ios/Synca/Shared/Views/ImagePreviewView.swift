import SwiftUI
#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

struct ImagePreviewView: View {
    let messages: [SyncaMessage]
    private let draftImages: [Data]
    private var pageCount: Int { draftImages.isEmpty ? messages.count : draftImages.count }
    @ObservedObject private var syncManager = SyncManager.shared
    @State private var currentIndex: Int
    var onDelete: ((SyncaMessage) -> Void)? = nil

    @Environment(\.dismiss) private var dismiss
    @State private var scale: CGFloat = 1.0
    @State private var lastScale: CGFloat = 1.0
    @State private var offset: CGSize = .zero
    @State private var lastOffset: CGSize = .zero
    @State private var showControls = true
    @State private var loadID = UUID()
    @State private var saveStatus: SaveStatus = .none
    @State private var pendingDeletion: SyncaMessage?
    @State private var photoSaveError: String?
    #if os(macOS)
    @State private var keyMonitor: Any?
    #endif
    
    // Swipe to close & paging state
    @State private var backgroundOpacity: Double = 1.0
    @State private var dragOffset: CGSize = .zero
    @State private var horizontalOffset: CGFloat = 0
    @State private var isVerticalDrag = false
    @State private var hasDeterminedDirection = false

    enum SaveStatus {
        case none, saving, success, error
    }

    init(messages: [SyncaMessage], initialIndex: Int, onDelete: ((SyncaMessage) -> Void)? = nil) {
        self.draftImages = []
        self.messages = messages
        self._currentIndex = State(initialValue: initialIndex)
        self.onDelete = onDelete
    }

    init(draftImages: [Data], initialIndex: Int) {
        self.messages = []
        self.draftImages = draftImages
        self._currentIndex = State(initialValue: initialIndex)
    }

    var body: some View {
        ZStack {
            Color.black
                .opacity(backgroundOpacity)
                .ignoresSafeArea()

            GeometryReader { geometry in
                let size = geometry.size
                
                HStack(spacing: 0) {
                    ForEach(0..<pageCount, id: \.self) { index in
                        Group {
                            if abs(index - currentIndex) > 1 {
                                Color.clear
                            } else if !draftImages.isEmpty {
                                DraftPage(data: draftImages[index]) { image in
                                    zoomableImage(image)
                                }
                            } else if !messages[index].isAttachmentExpired,
                               let urlString = messages[index].imageUrl, let url = URL(string: urlString) {
                                imagePage(url: url, message: messages[index])
                            } else {
                                Color.clear
                            }
                        }.frame(width: size.width, height: size.height)
                    }
                }
                .offset(x: -CGFloat(currentIndex) * size.width)
                .offset(x: horizontalOffset)
                .background(Color.black.opacity(0.001)) // Ensure full-screen touch area
                .highPriorityGesture(containerGesture(size: size))
            }
            .ignoresSafeArea()

            // UI Controls
            controlsOverlay
        }
        .overlay(alignment: .top) {
            SyncStatusToastView(status: syncManager.syncStatus, topInset: 20)
        }
        .alert("image_preview.save_failed", isPresented: Binding(
            get: { photoSaveError != nil }, set: { if !$0 { photoSaveError = nil } }
        )) {
            Button("common.ok", role: .cancel) { photoSaveError = nil }
        } message: { Text(photoSaveError ?? "") }
        .alert("message_bubble.delete_confirm_title", isPresented: Binding(
            get: { pendingDeletion != nil }, set: { if !$0 { pendingDeletion = nil } }
        ), presenting: pendingDeletion) { original in
            Button("common.cancel", role: .cancel) {}
            Button("common.delete", role: .destructive) { onDelete?(original); dismiss() }
        } message: { _ in
            Text(String(syncaLocalized: "message_bubble.delete_confirm_message", bundle: .main)
                .replacingOccurrences(of: "%@", with: String(syncaLocalized: "message_bubble.delete_image_suffix", bundle: .main)))
        }
        .onAppear {
            #if os(macOS)
            keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
                if event.keyCode == 123 { // Left arrow
                    prevImage()
                    return nil
                } else if event.keyCode == 124 { // Right arrow
                    nextImage()
                    return nil
                }
                return event
            }
            #endif
        }
        .onDisappear {
            #if os(macOS)
            if let monitor = keyMonitor {
                NSEvent.removeMonitor(monitor)
                keyMonitor = nil
            }
            #endif
        }
    }

    @ViewBuilder
    private func imagePage(url: URL, message: SyncaMessage) -> some View {
        CachedAsyncImage(url: url, maximumPixelSize: 4096, onSuccess: nil) { phase in
            switch phase {
            case .success(let image):
                zoomableImage(image)
                    .contextMenu {
                        contextMenuItems(url: url, message: message)
                    }

            case .failure:
                failureView
            case .empty:
                ProgressView().tint(.white).scaleEffect(1.5)
            @unknown default: EmptyView()
            }
        }
    }

    private struct DraftPage<Content: View>: View {
        let data: Data
        let content: (Image) -> Content
        @State private var decoded: CGImage?
        @State private var failed = false

        var body: some View {
            Group {
                if let decoded {
                    content(Image(decorative: decoded, scale: 1))
                } else if failed {
                    Text("image_preview.load_failed").foregroundStyle(.white)
                } else {
                    ProgressView().tint(.white)
                }
            }
            .task {
                guard decoded == nil else { return }
                let data = data
                let image = await Task.detached(priority: .userInitiated) {
                    try? ImageCache.thumbnail(from: data, maximumPixelSize: 4096)
                }.value
                guard !Task.isCancelled else { return }
                decoded = image
                failed = image == nil
            }
        }
    }

    private func zoomableImage(_ image: Image) -> some View {
        image
            .resizable()
            .aspectRatio(contentMode: .fit)
            .scaleEffect(scale)
            .offset(x: offset.width + dragOffset.width, y: offset.height + dragOffset.height)
            #if os(iOS)
            .gesture(
                MagnificationGesture()
                    .onChanged { value in
                        scale = lastScale * value
                    }
                    .onEnded { _ in
                        lastScale = scale
                        if scale < 1.0 { resetZoom() }
                    }
            )
            #endif
            #if os(iOS)
            .onTapGesture {
                withAnimation { dismiss() } // Click to close as requested
            }
            #endif
            .onTapGesture(count: 2) {
                if scale > 1.0 { resetZoom() }
                else {
                    withAnimation(.spring()) {
                        scale = 2.5
                        lastScale = 2.5
                    }
                }
            }
    }

    @ViewBuilder
    private func contextMenuItems(url: URL, message: SyncaMessage) -> some View {
        Button { copyImage(from: url) } label: { Label("common.copy", systemImage: "doc.on.doc") }
        Button { Task { await saveImage(from: url) } } label: { Label("common.save", systemImage: "square.and.arrow.down") }

        #if os(macOS)
        Button { openWithPreview(url: url) } label: { Label("message_bubble.open_with_preview", systemImage: "eye") }
        Button { showInFinder(url: url) } label: { Label("message_bubble.show_in_finder", systemImage: "folder") }
        Button { Task { await saveImageAs(from: url) } } label: { Label("message_bubble.save_as", systemImage: "folder.badge.plus") }
        #endif

        if onDelete != nil {
            Divider()
            Button(role: .destructive) {
                pendingDeletion = message
            } label: {
                Label("common.delete", systemImage: "trash")
            }
        }
    }

    private var controlsOverlay: some View {
        ZStack {
            // Top Bar
            VStack {
                HStack {
                    if pageCount > 1 {
                        Text("\(currentIndex + 1) / \(pageCount)")
                            .font(.subheadline.bold())
                            .foregroundStyle(.white)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(Capsule().fill(.black.opacity(0.5)))
                            .padding(.leading, 20)
                    }
                    Spacer()
                    Button { dismiss() } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(.white)
                            .padding(10)
                            .background(Circle().fill(.black.opacity(0.5)))
                            .overlay(Circle().stroke(.white.opacity(0.2), lineWidth: 0.5))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text("common.close"))
                    .accessibilityIdentifier("image-preview-close")
                    .padding(20)
                    #if os(macOS)
                    .keyboardShortcut("w", modifiers: .command)
                    #endif
                }
                Spacer()
            }

            // macOS Navigation Arrows
            #if os(macOS)
            HStack {
                if currentIndex > 0 {
                    navButton(icon: "chevron.left") { prevImage() }
                        .padding(.leading, 20)
                }
                Spacer()
                if currentIndex < pageCount - 1 {
                    navButton(icon: "chevron.right") { nextImage() }
                        .padding(.trailing, 20)
                }
            }
            #endif

            // Bottom Toolbar
            VStack {
                Spacer()
                if messages.indices.contains(currentIndex), let urlString = messages[currentIndex].imageUrl, let url = URL(string: urlString) {
                    HStack(spacing: 12) {
                        Button { copyImage(from: url) } label: {
                            Label("common.copy", systemImage: "doc.on.doc")
                                .font(.subheadline.bold()).foregroundStyle(.white)
                                .padding(.horizontal, 16).frame(minHeight: 44)
                                .background(Capsule().fill(.black.opacity(0.5)))
                        }.buttonStyle(.plain)
                        Button {
                            Task { await saveImage(from: url) }
                        } label: {
                            HStack(spacing: 8) {
                                saveStatusIcon
                                Text(saveStatusText)
                            }
                            .font(.subheadline.bold())
                            .foregroundStyle(.white)
                            .padding(.horizontal, 20)
                            .padding(.vertical, 10)
                            .background(Capsule().fill(.black.opacity(0.5)))
                            .overlay(Capsule().stroke(.white.opacity(0.2), lineWidth: 0.5))
                        }
                        .buttonStyle(.plain)
                        .disabled(saveStatus == .saving)
                    }.padding(.bottom, 40)
                }
            }
        }
        .environment(\.colorScheme, .dark)
    }

    @ViewBuilder
    private var saveStatusIcon: some View {
        switch saveStatus {
        case .none: Image(systemName: "square.and.arrow.down")
        case .saving: ProgressView().tint(.white)
        case .success: Image(systemName: "checkmark")
        case .error: Image(systemName: "xmark.circle")
        }
    }

    private var saveStatusText: String {
        switch saveStatus {
        case .none: return String(syncaLocalized: "image_preview.download_to_local", bundle: .main)
        case .saving: return String(syncaLocalized: "image_preview.saving", bundle: .main)
        case .success: return String(syncaLocalized: "image_preview.save_success", bundle: .main)
        case .error: return String(syncaLocalized: "image_preview.save_failed", bundle: .main)
        }
    }

    private func resetZoom() {
        withAnimation(.spring()) {
            scale = 1.0
            lastScale = 1.0
            offset = .zero
            lastOffset = .zero
            dragOffset = .zero
            backgroundOpacity = 1.0
            horizontalOffset = 0
        }
    }

    private func containerGesture(size: CGSize) -> some Gesture {
        #if os(iOS)
        return DragGesture(minimumDistance: 3)
            .onChanged { value in
                if scale > 1.0 {
                    offset = CGSize(
                        width: lastOffset.width + value.translation.width,
                        height: lastOffset.height + value.translation.height
                    )
                    return
                }
                if !hasDeterminedDirection {
                    let h = abs(value.translation.width)
                    let v = abs(value.translation.height)
                    if v > h && value.translation.height > 5 {
                        isVerticalDrag = true
                    } else {
                        isVerticalDrag = false
                    }
                    hasDeterminedDirection = true
                }
                if isVerticalDrag {
                    let y = max(value.translation.height, 0)
                    dragOffset = CGSize(width: value.translation.width, height: y)
                    let progress = min(y / 400, 1)
                    backgroundOpacity = 1.0 - (progress * 0.8)
                    scale = 1.0 - (progress * 0.2)
                } else {
                    horizontalOffset = value.translation.width
                }
            }
            .onEnded { value in
                if scale > 1.0 {
                    lastOffset = offset
                } else if isVerticalDrag {
                    if value.translation.height > 120 {
                        withAnimation(.easeOut(duration: 0.2)) {
                            backgroundOpacity = 0
                            dismiss()
                        }
                    } else {
                        resetZoom()
                    }
                } else {
                    let threshold = size.width / 5
                    if (value.translation.width < -threshold) && currentIndex < pageCount - 1 {
                        withAnimation(.spring(response: 0.3, dampingFraction: 0.8)) {
                            currentIndex += 1
                        }
                    } else if (value.translation.width > threshold) && currentIndex > 0 {
                        withAnimation(.spring(response: 0.3, dampingFraction: 0.8)) {
                            currentIndex -= 1
                        }
                    }
                    withAnimation(.spring(response: 0.3)) {
                        horizontalOffset = 0
                    }
                }
                hasDeterminedDirection = false
                isVerticalDrag = false
            }
        #else
        return DragGesture().onChanged { _ in }.onEnded { _ in }
        #endif
    }

    private func navButton(icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 24, weight: .bold))
                .foregroundStyle(.white)
                .padding(16)
                .background(Circle().fill(.black.opacity(0.5)))
                .overlay(Circle().stroke(.white.opacity(0.2), lineWidth: 0.5))
        }
        .buttonStyle(.plain)
    }

    private func prevImage() {
        if currentIndex > 0 {
            withAnimation { currentIndex -= 1; resetZoom() }
        }
    }

    private func nextImage() {
        if currentIndex < pageCount - 1 {
            withAnimation { currentIndex += 1; resetZoom() }
        }
    }



    // MARK: - Actions (Modified for paging)
    
    private func copyImage(from url: URL) {
        guard attachmentIsAvailable(url), let session = try? APIClient.shared.attachmentSession(for: url) else { return }
        if let cachedData = ImageCache.getCachedData(for: url, authorizationToken: APIClient.shared.token) {
            if ImageClipboard.write(cachedData) {
                syncManager.showSuccessFeedback(
                    String(syncaLocalized: "message_bubble.image_copied", bundle: .main)
                )
            } else {
                syncManager.showErrorFeedback(
                    String(syncaLocalized: "message_bubble.copy_image_failed", bundle: .main)
                )
                print("Copy failed: unsupported image data")
            }
            return
        }

        let operationID = syncManager.beginProgressFeedback(
            String(syncaLocalized: "message_bubble.copying_image", bundle: .main)
        )
        Task {
            do {
                let data = try await ImageCache.loadData(
                    for: url,
                    authorizationToken: APIClient.shared.token
                )
                guard APIClient.shared.isCurrentSession(session), attachmentIsAvailable(url) else { return }
                if ImageClipboard.write(data) {
                    syncManager.showSuccessFeedback(
                        String(syncaLocalized: "message_bubble.image_copied", bundle: .main),
                        for: operationID
                    )
                } else {
                    syncManager.showErrorFeedback(
                        String(syncaLocalized: "message_bubble.copy_image_failed", bundle: .main),
                        for: operationID
                    )
                    print("Copy failed: unsupported image data")
                }
            } catch {
                syncManager.showErrorFeedback(
                    String(syncaLocalized: "message_bubble.copy_image_failed", bundle: .main),
                    for: operationID
                )
                print("Copy failed: \(error)")
            }
        }
    }

    private func attachmentIsAvailable(_ url: URL) -> Bool {
        messages.contains { $0.imageUrl == url.absoluteString && !$0.isAttachmentExpired }
    }

    private func downloadImageFile(from url: URL) async throws -> URL {
        guard attachmentIsAvailable(url) else { throw APIError.attachmentExpired }
        _ = try APIClient.shared.attachmentSession(for: url)
        if let cached = AttachmentCache.cachedFileURL(for: url, suggestedFileName: url.lastPathComponent) { return cached }
        let temporaryURL = try await APIClient.shared.downloadAttachment(from: url)
        defer { try? FileManager.default.removeItem(at: temporaryURL) }
        guard attachmentIsAvailable(url) else { throw APIError.attachmentExpired }
        return try AttachmentCache.saveDownloadedFile(temporaryURL, for: url, suggestedFileName: url.lastPathComponent)
    }

    private func saveImage(from url: URL) async {
        #if os(macOS)
        if SettingsManager.shared.asksForDownloadLocation { await saveImageAs(from: url); return }
        #endif
        guard saveStatus != .saving else { return }
        saveStatus = .saving
        do {
            let localURL = try await downloadImageFile(from: url)
            #if os(iOS)
            try await PhotoLibrarySaver.saveImage(at: localURL)
            PhotoLibrarySaver.announce(success: true)
            saveStatus = .success
            #elseif os(macOS)
            let defaultURL = SettingsManager.shared.macOSDefaultSavePath ??
                FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first!
            try SettingsManager.shared.withSecurityScopedAccess(to: defaultURL) {
                let destination = AttachmentFileName.availableURL(in: defaultURL, suggestedName: url.lastPathComponent)
                try FileManager.default.copyItem(at: localURL, to: destination)
            }
            saveStatus = .success
            #endif
        } catch {
            #if os(macOS)
            if SaveFailurePresentation.requiresFolderAuthorization(error) {
                saveStatus = .none
                requestMacSaveFolderAuthorization {
                    Task { await self.saveImage(from: url) }
                }
            } else {
                saveStatus = .error
                showMacSaveFailedAlert(error: error)
            }
            #else
            saveStatus = .error
            photoSaveError = (error as? PhotoLibrarySaver.SaveError)?.localizedDescription
                ?? String(syncaLocalized: "photo_save.failed", bundle: .main)
            PhotoLibrarySaver.announce(success: false)
            #endif
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { saveStatus = .none }
    }

    #if os(macOS)
    @MainActor
    private func showMacSaveFailedAlert(error: Error) {
        let alert = NSAlert()
        alert.messageText = String(syncaLocalized: "image_preview.save_failed", bundle: .main)
        alert.informativeText = AppLocalization.string("message_bubble.save_image_failed_message")
            .replacingOccurrences(of: "%@", with: error.localizedDescription)
        alert.alertStyle = .warning
        alert.addButton(withTitle: String(syncaLocalized: "common.ok", bundle: .main))
        alert.runModal()
    }

    @MainActor
    private func requestMacSaveFolderAuthorization(retry: @escaping () -> Void) {
        let defaultFolder = SettingsManager.shared.macOSDefaultSavePath?.lastPathComponent
            ?? String(syncaLocalized: "message_bubble.save_default_folder", bundle: .main)
        let alert = NSAlert()
        alert.messageText = String(syncaLocalized: "message_bubble.save_authorization_title", bundle: .main)
        alert.informativeText = String(syncaLocalized: "message_bubble.save_authorization_message", bundle: .main)
            .replacingOccurrences(of: "%@", with: defaultFolder)
        alert.alertStyle = .informational
        alert.addButton(withTitle: String(syncaLocalized: "message_bubble.save_authorize_button", bundle: .main))
        alert.addButton(withTitle: String(syncaLocalized: "common.cancel", bundle: .main))

        guard alert.runModal() == .alertFirstButtonReturn else {
            return
        }

        let openPanel = NSOpenPanel()
        openPanel.message = String(syncaLocalized: "message_bubble.save_authorization_panel_message", bundle: .main)
        openPanel.prompt = String(syncaLocalized: "message_bubble.save_authorization_panel_prompt", bundle: .main)
        openPanel.canChooseFiles = false
        openPanel.canChooseDirectories = true
        openPanel.canCreateDirectories = true
        openPanel.directoryURL = SettingsManager.shared.macOSDefaultSavePath
        if openPanel.runModal() == .OK, let folderURL = openPanel.url {
            SettingsManager.shared.setMacOSDefaultSavePath(folderURL)
            retry()
        }
    }

    private func showInFinder(url: URL) {
        Task {
            if let localURL = try? await downloadToTemp(url: url) {
                NSWorkspace.shared.activateFileViewerSelecting([localURL])
            }
        }
    }
    
    private func openWithPreview(url: URL) {
        Task {
            if let localURL = try? await downloadToTemp(url: url) {
                NSWorkspace.shared.open(localURL)
            }
        }
    }

    private func downloadToTemp(url: URL) async throws -> URL {
        try await downloadImageFile(from: url)
    }

    private func saveImageAs(from url: URL) async {
        guard saveStatus != .saving else { return }
        saveStatus = .saving
        do {
            let localURL = try await downloadImageFile(from: url)

            await MainActor.run {
                let panel = NSSavePanel()
                panel.nameFieldStringValue = url.lastPathComponent
                panel.title = String(syncaLocalized: "message_bubble.save_as", bundle: .main)
                panel.prompt = String(syncaLocalized: "common.save", bundle: .main)
                panel.canCreateDirectories = true
                if let defaultDirectory = SettingsManager.shared.macOSDefaultSavePath {
                    panel.directoryURL = defaultDirectory
                }
                
                if panel.runModal() == .OK, let saveURL = panel.url {
                    let parentURL = saveURL.deletingLastPathComponent()
                    SettingsManager.shared.setMacOSDefaultSavePath(parentURL)
                    do {
                        try? FileManager.default.removeItem(at: saveURL)
                        try FileManager.default.copyItem(at: localURL, to: saveURL)
                        self.saveStatus = .success
                    } catch {
                        print("Save Image As copy failed: \(error)")
                        self.saveStatus = .error
                    }
                }
            }
        } catch { 
            print("Save Image As failed: \(error)")
            await MainActor.run { saveStatus = .error }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { saveStatus = .none }
    }
    #endif

    private var failureView: some View {
        VStack(spacing: 16) {
            Image(systemName: "exclamationmark.triangle").font(.largeTitle)
            Text("image_preview.load_failed")
            Button("image_preview.tap_to_retry") { loadID = UUID() }.buttonStyle(.bordered)
        }
        .foregroundStyle(.white)
    }
}
