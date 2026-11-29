import Foundation
import SwiftUI

@MainActor
final class ScratchpadStore: ObservableObject {
    private static var stores: [String: ScratchpadStore] = [:]
    static func shared(account: String) -> ScratchpadStore {
        if let existing = stores[account] { return existing }
        let store = ScratchpadStore(account: account)
        stores[account] = store
        return store
    }
    @Published private(set) var draft = ScratchDraft()
    @Published var status = "scratch.local"
    @Published var error: String?
    @Published var remote: ScratchDocument?
    @Published var copies: [ScratchCopy] = []
    @Published var images: [SyncaMessage] = []
    @Published var uploading = false
    @Published private(set) var insertingImages = false
    @Published private(set) var previewTaskBusy = false
    private let account: String
    private let file: URL
    private var imageFile: URL { file.appendingPathExtension("images") }
    private var localSaveFailed = false
    private var needsRecoveryCopy = false
    private static let defaultEditor = UUID()
    private var composingOwners = Set<UUID>()
    private var composing: Bool { !composingOwners.isEmpty }
    private var pendingConflict: ScratchDocument?
    private var retryAfterBusy = false
    private var firstFailure: Date?
    private var idleWaiters: [CheckedContinuation<Void,Never>] = []
    private var busy = false {
        didSet {
            if !busy {
                let waiting = idleWaiters; idleWaiters.removeAll()
                waiting.forEach { $0.resume() }
            }
        }
    }
    var currentAccount: Bool { sameAccount }
    func composition(_ active: Bool, owner: UUID? = nil) {
        let id = owner ?? Self.defaultEditor
        if active { composingOwners.insert(id) } else { composingOwners.remove(id) }
        if !composing {
            if let pendingConflict { self.pendingConflict = nil; handleConflict(pendingConflict) }
            scheduleSave()
        }
    }
    private func handleConflict(_ document: ScratchDocument) {
        if composing { pendingConflict = document; return }
        if draft.reconcile(document) { persist(); scheduleSave() }
        else { remote = document; status = "scratch.conflict" }
    }
    private func reportFailure(_ failure: Error) {
        if localSaveFailed { error = String(syncaLocalized: "scratch.local_error"); return }
        if case APIError.unauthorized = failure { error = failure.localizedDescription; return }
        if case APIError.httpError(let status, _) = failure, (400..<500).contains(status), status != 408, status != 429 {
            error = status == 422 ? String(syncaLocalized: "scratch.image_missing") : failure.localizedDescription
            return
        }
        let since = firstFailure ?? now()
        firstFailure = since
        if now().timeIntervalSince(since) >= 60 { error = String(syncaLocalized: "scratch.offline") }
    }
    private var debounce: Task<Void, Never>?
    private var previewImageLoad: Task<Void, Never>?
    private var previewImagesLoadedAt: Date?
    private var sameAccount: Bool { APIClient.shared.currentUserId == account }

    private let now: () -> Date
    init(account: String, directory: URL? = nil, now: @escaping () -> Date = Date.init) {
        self.now = now
        self.account = account
        let directory = directory ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Scratchpads", isDirectory: true)
        file = directory.appendingPathComponent(Data(account.utf8).base64EncodedString().replacingOccurrences(of: "/", with: "_") + ".json")
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            if FileManager.default.fileExists(atPath: file.path) { draft = try JSONDecoder().decode(ScratchDraft.self, from: Data(contentsOf: file)) }
            if draft.imageBookmark != nil { draft.recoverImages(); persist() }
            if let data = try? Data(contentsOf: imageFile), let cached = try? JSONDecoder().decode([SyncaMessage].self, from: data) { images = cached }
        } catch { needsRecoveryCopy = FileManager.default.fileExists(atPath:file.path); localSaveFailed = true; self.error = String(syncaLocalized: "scratch.local_error") }
    }
    private func persist() {
        do {
            if needsRecoveryCopy {
                try FileManager.default.copyItem(at:file,to:file.appendingPathExtension("recovery-" + UUID().uuidString))
                needsRecoveryCopy = false
            }
            try JSONEncoder().encode(draft).write(to: file, options: .atomic)
            localSaveFailed = false
        }
        catch { localSaveFailed = true; self.error = String(syncaLocalized: "scratch.local_error") }
    }
    private var imageGeneration = 0
    func invalidatePreviewImages() {
        imageGeneration += 1
        previewImagesLoadedAt = nil
        previewImageLoad?.cancel()
        previewImageLoad = nil
    }
    func loadPreviewImages() async {
        guard sameAccount else { return }
        if let previewImageLoad { await previewImageLoad.value; return }
        if let loaded = previewImagesLoadedAt, Date().timeIntervalSince(loaded) < 60 { return }
        let generation = imageGeneration
        let task = Task { [weak self] in
            guard let self else { return }
            defer { if generation == imageGeneration { previewImageLoad = nil } }
            do {
                let response = try await APIClient.shared.getScratchImages(account: account)
                guard sameAccount, generation == imageGeneration else { return }
                images = response.images
                previewImagesLoadedAt = Date()
            } catch { /* Existing source fallback stays visible; no arbitrary URL retry. */ }
        }
        previewImageLoad = task
        await task.value
    }
    var canEditPreview: Bool { sameAccount && remote == nil }
    func previewImageURL(id: String) -> URL? {
        guard sameAccount, let asset = images.first(where: { $0.id.lowercased() == id.lowercased() }),
              let value = asset.imageUrl else { return nil }
        return URL(string: value)
    }
    @discardableResult func toggleTask(offset: Int) async -> Bool {
        guard canEditPreview, !previewTaskBusy else { return false }
        previewTaskBusy = true
        defer { previewTaskBusy = false }
        let source = draft.content
        guard let next = await MarkdownParser.shared.toggleTaskAsync(source, offset: offset),
              canEditPreview, draft.content == source else { return false }
        edit(next)
        return !localSaveFailed
    }
    /// A WebKit input event can already be queued when a native fetch finishes.
    /// Rebase that edit on the text the editor actually displayed.
    func editFromEditor(_ text: String, basedOn displayed: String) {
        guard sameAccount, text != draft.content else { return }
        if displayed == draft.content || remote != nil { edit(text); return }
        let cloud = ScratchDocument(content: draft.content, revision: draft.revision, updatedAt: draft.updatedAt)
        var candidate = ScratchDraft(content: text, revision: draft.revision, dirty: true, baseContent: displayed)
        if candidate.reconcile(cloud) {
            edit(candidate.content)
        } else {
            edit(text)
            remote = cloud
            status = "scratch.conflict"
        }
    }
    func edit(_ text: String) {
        guard sameAccount, text != draft.content else { return }
        if !draft.dirty { draft.baseContent = draft.content }
        draft.mutationID = UUID()
        draft.content = text
        // A save in flight may acknowledge content different from the previous baseline.
        draft.dirty = draft.uncertainWrite != nil || busy || draft.preserveCurrent || draft.baseContent != text
        persist()
        status = localSaveFailed ? "scratch.local_error" : "scratch.local"
        scheduleSave()
    }
    private func scheduleSave() {
        debounce?.cancel()
        debounce = Task { [weak self] in
            do { try await Task.sleep(for: .milliseconds(700)) } catch { return }
            self?.debounce = nil
            await self?.sync()
        }
    }
    func sync() async { _ = await syncOnce() }

    /// Explicit saves follow new committed edits that arrived while a request was outstanding.
    func saveNow() async -> Bool {
        repeat {
            guard sameAccount, !composing, remote == nil, !insertingImages, !Task.isCancelled else { return false }
            while busy { await withCheckedContinuation { idleWaiters.append($0) } }
            guard await syncOnce() else { return false }
        } while draft.dirty
        return sameAccount && !composing && remote == nil && !localSaveFailed
    }
    private func syncOnce() async -> Bool {
        guard sameAccount, !composing, remote == nil else { return false }
        if busy { retryAfterBusy = true; return false }
        guard draft.content.utf16.count <= 250_000 else { error = String(syncaLocalized: "scratch.too_long"); return false }
        busy = true
        defer { busy = false; if retryAfterBusy { retryAfterBusy = false; scheduleSave() } }
        if draft.dirty, draft.mutationID == nil { draft.mutationID = UUID(); persist() }
        if draft.dirty, draft.uncertainWrite == nil { draft.uncertainWrite = draft.content; persist() }
        let sent = draft
        do {
            if sent.dirty {
                status = "scratch.saving"
                let document = try await APIClient.shared.saveScratchpad(sent, account: account)
                guard sameAccount else { return false }
                draft.accept(sent: sent.content, remote: document)
            } else {
                let version = try await APIClient.shared.getScratchpadVersion(account: account)
                guard sameAccount, !composing else { return false }
                if draft.dirty { return true }
                if version.revision == draft.revision && draft.baseContent != nil {
                    firstFailure = nil
                    if !localSaveFailed { error = nil }
                    return !localSaveFailed
                }
                let document = try await APIClient.shared.getScratchpad(account: account)
                guard sameAccount else { return false }
                guard !composing else { return false }
                if draft.dirty { return true }
                let changed = draft.revision != document.revision
                draft.receive(document)
                if changed { await loadExtras() }
            }
            firstFailure = nil
            persist(); status = draft.dirty ? (localSaveFailed ? "scratch.local_error" : "scratch.local") : "scratch.saved"; if !localSaveFailed { error = nil }
            return !localSaveFailed
        } catch let conflict as ScratchConflict {
            guard sameAccount else { return false }
            handleConflict(conflict.current)
            await loadExtras()
            return !composing && remote == nil && !localSaveFailed
        } catch {
            guard sameAccount else { return false }
            status = localSaveFailed ? "scratch.local_error" : "scratch.local"; reportFailure(error)
            return false
        }
    }
    func loadExtras() async {
        let generation = imageGeneration
        do {
            async let c = APIClient.shared.getScratchCopies(account: account)
            async let i = APIClient.shared.getScratchImages(account: account)
            let (newCopies,newImages) = try await (c,i)
            guard sameAccount else { return }
            copies = newCopies.conflicts
            guard generation == imageGeneration else { return }
            images = newImages.images; previewImagesLoadedAt = Date()
            try JSONEncoder().encode(images).write(to: imageFile, options: .atomic)
        } catch { if sameAccount { reportFailure(error) } }
    }
    func resolve(useLocal: Bool) async {
        guard let remote, sameAccount, !busy else { return }
        if useLocal {
            draft.baseContent = remote.content; draft.mutationID = UUID(); draft.revision = remote.revision; draft.dirty = true; draft.preserveCurrent = true
            self.remote = nil; persist(); await sync(); await loadExtras(); return
        }
        busy = true
        let local = draft.content
        do {
            let cloud = try await APIClient.shared.preserveScratchCopy(local, account: account)
            guard sameAccount else { busy = false; return }
            guard draft.content == local else { error = String(syncaLocalized: "scratch.finish_current"); busy = false; return }
            draft = ScratchDraft(content: cloud.content, revision: cloud.revision, baseContent: cloud.content, updatedAt: cloud.updatedAt,imageBookmark:draft.imageBookmark)
            self.remote = nil; persist(); status = "scratch.saved"; busy = false
            await loadExtras()
        } catch { busy = false; self.error = String(syncaLocalized: "scratch.offline") }
    }
    func beginImageInsertion(_ bookmark: ScratchImageBookmark) -> Bool {
        guard sameAccount, !insertingImages else { return false }
        insertingImages = true
        draft.recoverImages()
        draft.imageBookmark = bookmark
        persist()
        return true
    }
    func finishImageInsertion(_ id: UUID) {
        guard draft.imageBookmark?.id == id else { return }
        insertingImages = false
        draft.recoverImages()
        persist()
        scheduleSave()
    }
    func upload(_ data: Data) async {
        if let image = await uploadAsset(data) { edit(draft.content + "\n![](synca-image:\(image.id))\n") }
    }
    func uploadAsset(_ data: Data, insertion: UUID? = nil) async -> SyncaMessage? {
        guard sameAccount, !uploading else { return nil }
        uploading = true; defer { uploading = false }
        do {
            let image = try await APIClient.shared.sendImageMessage(imageData: data, scratchpad: true, scratchpadAccount: account)
            guard sameAccount else { return nil }
            if let insertion {
                guard draft.imageBookmark?.id == insertion else { return nil }
                draft.imageBookmark?.ids.append(image.id)
                persist()
            }
            invalidatePreviewImages()
            images.append(image)
            try JSONEncoder().encode(images).write(to: imageFile, options: .atomic)
            return image
        } catch { if sameAccount { self.error = String(syncaLocalized: "scratch.upload_error") }; return nil }
    }
    func restore(_ copy: ScratchCopy) -> Bool {
        guard !draft.dirty, remote == nil else { error = String(syncaLocalized: "scratch.finish_current"); return false }
        guard copy.content != draft.content else { return true }
        draft.preserveCurrent = true
        edit(copy.content)
        return true
    }
    func deleteCopy(_ id: String) async {
        do { try await APIClient.shared.deleteScratchCopy(id, account: account); await loadExtras() }
        catch { self.error = String(syncaLocalized: "scratch.offline") }
    }
    func deleteImage(_ id: String) async {
        guard !draft.dirty else { error = String(syncaLocalized: "scratch.finish_current"); return }
        do { try await APIClient.shared.deleteScratchImage(id, account: account); await loadExtras() }
        catch { self.error = String(syncaLocalized: "scratch.image_in_use") }
    }
}
