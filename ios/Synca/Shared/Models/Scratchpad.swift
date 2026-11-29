import Foundation

struct ScratchDocument: Codable, Sendable {
    var content: String
    var revision: Int
    var updatedAt: String?
}
struct ScratchVersion: Decodable { let revision: Int }
struct ScratchImageBookmark: Codable, Sendable {
    let id: UUID
    let base: String
    let template: String
    var ids: [String] = []
}
struct ScratchDraft: Codable, Sendable {
    var content = ""
    var revision = 0
    var dirty = false
    var preserveCurrent = false
    var baseContent: String?
    var updatedAt: String?
    var mutationID: UUID?
    var uncertainWrite: String?
    var imageBookmark: ScratchImageBookmark?

    mutating func recoverImages() {
        guard let bookmark = imageBookmark else { return }
        imageBookmark = nil
        let ids = bookmark.ids.filter { !content.contains("synca-image:" + $0) }
        guard !ids.isEmpty else { return }
        let row = ids.map { "![](synca-image:" + $0 + ")" }.joined(separator: " ")
        let marker = "![](synca-image:" + bookmark.id.uuidString.lowercased() + ")"
        var recovered: String?
        if bookmark.template.components(separatedBy: marker).count == 2 {
            let insertion = bookmark.template.replacingOccurrences(of: marker, with: row)
            var candidate = ScratchDraft(content: insertion, revision: revision, dirty: true, baseContent: bookmark.base)
            if candidate.reconcile(ScratchDocument(content: content, revision: revision)) { recovered = candidate.content }
        }
        if !dirty { baseContent = content }
        content = recovered ?? (content.isEmpty ? row : content + "\n\n" + row)
        dirty = true
        mutationID = UUID()
    }

    mutating func accept(sent: String, remote: ScratchDocument) {
        guard remote.revision >= revision else { return }
        revision = remote.revision
        baseContent = remote.content
        updatedAt = remote.updatedAt
        uncertainWrite = nil
        dirty = content != sent
        preserveCurrent = false
    }
    mutating func receive(_ remote: ScratchDocument) {
        guard !dirty, remote.revision >= revision else { return }
        baseContent = remote.content
        updatedAt = remote.updatedAt
        content = remote.content
        revision = remote.revision
    }

    /// Combine disjoint edits against the last acknowledged server content.
    /// Overlapping replacements stay available for the user to resolve.
    mutating func reconcile(_ remote: ScratchDocument) -> Bool {
        guard remote.revision >= revision else { return false }
        let merged: String
        if uncertainWrite == remote.content, remote.revision > revision {
            // The server committed the earlier request but its acknowledgment was lost.
            merged = content
        } else if uncertainWrite != nil, content == baseContent, content != remote.content {
            // The local undo is intentional. An unrecognized remote change needs review.
            return false
        } else if content == remote.content { merged = content }
        else if let baseContent {
            let base = Array(baseContent)
            func change(to text: String) -> (Range<Int>, [Character]) {
                let chars = Array(text)
                var start = 0, end = base.count, otherEnd = chars.count
                while start < min(end, otherEnd), base[start] == chars[start] { start += 1 }
                while start < min(end, otherEnd), base[end-1] == chars[otherEnd-1] { end -= 1; otherEnd -= 1 }
                return (start..<end, Array(chars[start..<otherEnd]))
            }
            if content == baseContent { merged = remote.content }
            else if remote.content == baseContent { merged = content }
            else {
                let edits = [change(to: content), change(to: remote.content)].sorted { $0.0.lowerBound < $1.0.lowerBound }
                guard edits[0].0.lowerBound != edits[1].0.lowerBound, edits[0].0.upperBound <= edits[1].0.lowerBound else { return false }
                var result = base
                for (range, replacement) in edits.reversed() { result.replaceSubrange(range, with: replacement) }
                merged = String(result)
            }
        } else { return false }
        uncertainWrite = nil
        content = merged
        baseContent = remote.content
        updatedAt = remote.updatedAt
        revision = remote.revision
        dirty = merged != remote.content
        preserveCurrent = dirty
        mutationID = UUID()
        return true
    }

}
struct ScratchConflict: Decodable, Error { let current: ScratchDocument; let conflictId: String }
struct ScratchCopy: Decodable, Identifiable { let id: String; let content: String; let createdAt: String }
struct ScratchCopies: Decodable { let conflicts: [ScratchCopy] }
struct ScratchImages: Decodable { let images: [SyncaMessage] }
