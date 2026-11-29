import Foundation

// An in-process transport exercises the actual store without credentials or network access.
enum APIError: LocalizedError {
    case unauthorized, httpError(Int, String)
}
@MainActor final class APIClient {
    static let shared = APIClient()
    var currentUserId: String? = "fixture"
    var document = ScratchDocument(content:"A",revision:1)
    var failAfterCommit = false
    var failure: Error?
    var versions = 0, documents = 0, saves = 0
    var onSave: (() async -> Void)?
    func getScratchpadVersion(account: String) async throws -> ScratchVersion {
        versions += 1
        if let failure { throw failure }
        return ScratchVersion(revision:document.revision)
    }
    func getScratchpad(account:String) async throws -> ScratchDocument { documents += 1; return document }
    func saveScratchpad(_ sent:ScratchDraft,account:String) async throws -> ScratchDocument {
        saves += 1
        if let onSave { await onSave() }
        if let failure { throw failure }
        if sent.revision != document.revision { throw ScratchConflict(current:document,conflictId:"x") }
        document = ScratchDocument(content:sent.content, revision:document.revision+1)
        if failAfterCommit { failAfterCommit = false; throw URLError(.networkConnectionLost) }
        return document
    }
    func getScratchCopies(account:String) async throws -> ScratchCopies { ScratchCopies(conflicts:[]) }
    func getScratchImages(account:String) async throws -> ScratchImages { ScratchImages(images:[]) }
    func preserveScratchCopy(_ content:String,account:String) async throws -> ScratchDocument { document }
    func sendImageMessage(imageData:Data,scratchpad:Bool,scratchpadAccount:String) async throws -> SyncaMessage { throw URLError(.unsupportedURL) }
    func deleteScratchCopy(_ id:String,account:String) async throws {}
    func deleteScratchImage(_ id:String,account:String) async throws {}
}
@MainActor final class MarkdownParser {
    static let shared = MarkdownParser()
    func toggleTaskAsync(_ source:String,offset:Int) async -> String? { nil }
}

@main struct ScratchpadStoreTests {
    @MainActor static func main() async throws {
        let api = APIClient.shared
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at:dir) }
        var clock = Date()
        var store = ScratchpadStore(account:"fixture",directory:dir,now:{clock})
        await store.sync()
        precondition(store.draft.content == "A")
        await store.sync()
        precondition(api.versions == 2 && api.documents == 1)
        store.composition(true); store.edit("B")
        await store.sync()
        precondition(api.saves == 0)
        store.composition(false); api.failAfterCommit = true
        await store.sync()
        precondition(store.draft.dirty && store.error == nil && api.document.content == "B")
        store.edit("A")
        precondition(store.draft.dirty && store.draft.uncertainWrite == "B")
        // Relaunch after an undo whose preceding save acknowledgment never arrived.
        store = ScratchpadStore(account:"fixture",directory:dir,now:{clock})
        await store.sync(); await store.sync()
        precondition(api.document.content == "A" && !store.draft.dirty && store.remote == nil)
        api.failure = URLError(.notConnectedToInternet)
        store.edit("Offline edits")
        await store.sync()
        precondition(store.error == nil)
        clock.addTimeInterval(61)
        await store.sync()
        precondition(store.error != nil && store.draft.content == "Offline edits")
        api.failure = nil
        await store.sync()
        precondition(store.error == nil && !store.draft.dirty)
        api.failure = APIError.httpError(422,"scratchpad_image_missing")
        store.edit("unavailable image")
        await store.sync()
        precondition(store.error != nil && store.draft.dirty)
        api.failure = nil
        store.composition(true)
        let duringComposition = await store.saveNow()
        precondition(!duringComposition)
        store.composition(false)
        api.onSave = { api.onSave = nil; store.edit("newest committed edit") }
        let manuallySaved = await store.saveNow()
        precondition(manuallySaved && api.document.content == "newest committed edit" && !store.draft.dirty)
        store.edit("previous account edit")
        api.onSave = { api.currentUserId = "other" }
        let rev = store.draft.revision
        await store.sync()
        precondition(store.draft.revision == rev && store.draft.dirty)
        print("PASS native store: version fetch dedup, IME gating, lost acknowledgment plus offline undo/relaunch, delayed transient and immediate permanent errors, account switching")
    }
}
