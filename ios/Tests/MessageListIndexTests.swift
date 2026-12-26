import Foundation

@main
struct MessageListIndexTests {
    static func message(_ id: String, category: String?, cleared: Bool = false, date: String = "2026-10-22T00:00:00Z") -> SyncaMessage {
        SyncaMessage(id: id, userId: "test", type: .text, categoryId: category,
                     isCleared: cleared, isDeleted: false, createdAt: date, updatedAt: date)
    }

    static func testCompositionDraft() throws {
        // Real, locally staged PNG data must survive timeout and navigation until acknowledgement.
        let pngSample = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOz8AAAAASUVORK5CYII=")!
        var draft = CompositionDraft()
        try draft.append([pngSample, pngSample])
        do { try draft.append(Array(repeating: pngSample, count: 11)); preconditionFailure("cap exceeded") }
        catch CompositionDraft.ValidationError.images {}
        do { try draft.append([Data("no image".utf8)]); preconditionFailure("invalid image") }
        catch CompositionDraft.ValidationError.images {}
        let first = draft.beginSend(text: "draft", categoryId: "original", isCollected: true)
        let retry = draft.beginSend(text: "draft", categoryId: nil, isCollected: false)
        precondition(retry.id == first.id && retry.categoryId == "original" && retry.isCollected && retry.images.count == 2)
        draft.remove(at: 1)
        let edited = draft.beginSend(text: "edited", categoryId: nil, isCollected: false)
        precondition(!draft.finish(first, currentText: "draft") && draft.items.count == 1)
        precondition(edited.id != first.id && edited.categoryId == "original" && edited.images == [pngSample])
        precondition(!draft.finish(edited, currentText: "new unsent caption") && draft.items.isEmpty)
        for currentText in ["sent caption", "new caption"] {
            try draft.append([pngSample])
            let sending = draft.beginSend(text: "sent caption", categoryId: nil, isCollected: false)
            try draft.append([pngSample])
            let pastedID = draft.items[1].id
            let clearText = draft.finish(sending, currentText: currentText)
            precondition(draft.items.map(\.id) == [pastedID], "A late paste must retain only the new item even when its bytes match")
            precondition(clearText == (currentText == sending.text))
            precondition(!draft.finish(sending, currentText: currentText))
            draft.remove(at: 0)
        }
        let megabyte = 1024 * 1024
        precondition(RecordComposition.canAppendBytes(20 * megabyte, to: 180 * megabyte))
        precondition(!RecordComposition.canAppendBytes(45 * megabyte, to: 180 * megabyte))
        precondition(!RecordComposition.canAppendBytes(Int.max, to: Int.max))
    }

    static func testCompactImageRows() {
        let ratios: [CGFloat] = [4 / 3, 0.46, 0.75]
        let widths = RecordComposition.imagePreviewWidths(aspectRatios: ratios, compactMultiImage: true)
        let sameRow = RecordComposition.imagePreviewRows(aspectRatios: ratios, available: 338, compactMultiImage: true)
        precondition(sameRow.count == 1 && sameRow[0].count == 3, "Prefer one row when every image remains at least 56 pt wide")
        let sameRowHeights = zip(sameRow[0], ratios).map { $0 / $1 }
        precondition(sameRow[0].allSatisfy { $0 >= 56 })
        precondition(sameRowHeights.allSatisfy { abs($0 - 126.6055) < 0.01 }, "Mixed ratios must shrink together into one row")
        let rows = RecordComposition.imagePreviewRows(aspectRatios: ratios, available: 300, compactMultiImage: true)
        precondition(rows.map(\.count) == [2, 1], "Wrap before the tall image would fall below 56 pt")
        precondition(rows.flatMap { $0 } == widths, "Mixed images must keep their order and natural preview widths when they fit")
        var index = 0
        let heights = rows.map { row in
            row.map { width -> CGFloat in
                defer { index += 1 }
                return width / ratios[index]
            }.max() ?? 0
        }
        precondition(heights.reduce(8, +) <= 328.001, "Mixed image previews must stay compact without cropping")
        for available: CGFloat in [40, 70, 100, 180, 300, 338, 500] {
            let packed = RecordComposition.imagePreviewRows(aspectRatios: ratios, available: available, compactMultiImage: true)
            precondition(packed.flatMap { $0 }.count == ratios.count)
            precondition(packed.allSatisfy { $0.reduce(0, +) + CGFloat($0.count - 1) * 8 <= available + 0.001 })
            for (width, ratio) in zip(packed.flatMap { $0 }, ratios) {
                precondition(width <= 220 && width / ratio <= 160.001,
                             "Narrow layouts must shrink previews while preserving original image ratios")
                precondition(width >= min(available, 56), "Wrap instead of shrinking an image below the readability threshold")
            }
        }
        precondition(RecordComposition.imagePreviewWidths(aspectRatios: [0.75], compactMultiImage: true) == [165],
                     "Single-image previews must keep their existing size")
        precondition(RecordComposition.imagePreviewWidths(aspectRatios: ratios, compactMultiImage: false) == [260, 101.2, 165],
                     "Desktop sizing must remain unchanged")
        precondition(RecordComposition.imagePreviewRows(aspectRatios: ratios, available: 338, compactMultiImage: false) == [[260], [101.2, 165]])
        precondition(RecordComposition.imagePreviewRows(aspectRatios: [0.75], available: 338, compactMultiImage: true) == [[165]])
        print("PASS: compact mixed images share one row at 338 pt and wrap below 56 pt per image; narrow, single-image and desktop sizing protected")
    }

    @MainActor
    static func testMessagePages() async throws {
        let checkpoint = "2026-12-05T12:34:56.789Z"
        let first = MessagesResponse(messages: [message("b", category: nil), message("c", category: nil)],
                                     checkpoint: checkpoint, nextCursor: "next")
        let last = MessagesResponse(messages: [message("d", category: nil)], checkpoint: checkpoint)
        var deleted = message("b", category: nil)
        deleted.updatedAt = "2026-12-06T01:00:00.000Z"
        deleted.isDeleted = true
        var edited = message("c", category: nil)
        edited.textContent = "new"
        edited.updatedAt = deleted.updatedAt
        var calls = [[String:String]]()
        let result = try await MessagesResponse.snapshot { params in
            calls.append(params)
            if calls.count == 1 { return first }
            if calls.count == 2 { return last }
            return MessagesResponse(messages: [deleted, edited, message("a", category: nil)])
        }
        precondition(calls == [["pageSize":"500","batch":"1"],["pageSize":"500","cursor":"next","batch":"1"],["since":checkpoint]])
        precondition(result.messages.map(\.id) == ["a","c","d"])
        let raced = try await MessagesResponse.snapshot { params in
            if params["since"] == checkpoint { return MessagesResponse(messages:[deleted, edited]) }
            return MessagesResponse(messages:first.messages,checkpoint:checkpoint,needsDelta:true)
        }
        precondition(raced.messages == [edited] && raced.checkpoint == edited.updatedAt)
        precondition(result.messages[1].textContent == "new" && result.checkpoint == edited.updatedAt)
        do {
            _ = try await MessagesResponse.snapshot { _ in first }
            preconditionFailure("Repeated cursor accepted")
        } catch URLError.badServerResponse {}
        let legacy = try await MessagesResponse.snapshot { _ in MessagesResponse(messages: [edited]) }
        precondition(legacy.messages == [edited])
        do {
            _ = try await MessagesResponse.snapshot { params in
                if params["cursor"] != nil { throw URLError(.timedOut) }
                return first
            }
            preconditionFailure("Published incomplete snapshot")
        } catch URLError.timedOut {}
        print("PASS: paged sync, concurrent edits and deletion, interrupted sync and legacy servers")
    }

    static func main() async throws {
        try await testMessagePages()
        let agenda = TaskCalendar(today: "2026-12-17", tomorrow: "2026-12-18", zone: "Asia/Shanghai", range: "today",
                                  shortcuts: [], bounds: ["today": ["", "2026-12-17"]], smart: false, friday: false, china: false)
        let friday = TaskCalendar(today: "2026-12-18", tomorrow: "2026-12-19", zone: "Asia/Shanghai", range: "all",
                                  shortcuts: ["2026-12-21"], bounds: [
                                    "today": ["", "2026-12-18"], "tomorrow": ["2026-12-19", "2026-12-19"],
                                    "week": ["", "2026-12-18"], "nextWeek": ["2026-12-21", "2026-12-25"],
                                    "month": ["", "2026-12-31"]
                                  ], smart: false, friday: true, china: true)
        precondition(TaskCalendar.quickRanges.map { friday.quickDeadline($0, time: nil) } ==
                     ["2026-12-18", "2026-12-19", "2026-12-18", "2026-12-25", "2026-12-31"])
        let time = TaskCalendar.format(true).date(from: "2026-12-18T15:30")
        precondition(friday.quickDeadline("nextWeek", time: time) == "2026-12-25T15:30")
        var draft = DeadlineDraft(value: nil, today: friday.today)
        precondition(draft.deadline == friday.today && draft.shortcut(in: friday) == "today")
        draft.select("week", in: friday)
        draft.selectDate(draft.date)
        precondition(draft.shortcut(in: friday) == "today")
        draft.select("week", in: friday)
        precondition(draft.shortcut(in: friday) == "week" && draft.deadline == "2026-12-18")
        draft.select("today", in: friday)
        precondition(draft.shortcut(in: friday) == "today")
        draft = DeadlineDraft(value: "2026-12-18T15:30", today: friday.today)
        draft.select("nextWeek", in: friday)
        precondition(draft.deadline == "2026-12-25T15:30")
        draft.timed = false
        precondition(draft.deadline == "2026-12-25")
        draft.select("tomorrow", in: friday)
        precondition(draft.deadline == "2026-12-19")
        let now = "2026-12-17T10:00"
        var sampleRows = ["2026-12-17", "2026-12-17T10:00", "2026-12-16", "2026-12-18", "2026-12-15", "2026-12-14", "2026-12-13"].map { day in
            var row = message(day, category: nil)
            row.deadline = day
            return row
        }
        for index in sampleRows.indices { sampleRows[index].categoryId = index == 1 ? "B" : "A" }
        sampleRows[4].isCleared = true
        sampleRows[5].collectedAt = now
        sampleRows[6].isDeleted = true
        let ordered = TaskCalendar.orderedPending(sampleRows)
        precondition(agenda.pending(inOrdered: ordered, now: now).map(\.id) == ["2026-12-16", "2026-12-17T10:00", "2026-12-17"])
        var scoped = agenda
        let scopedRows = scoped.pending(inOrdered: ordered, now: now)
        precondition(scoped.categoryCounts(in: scopedRows, now: now).isEmpty)
        scoped.scheduleBadge = true
        precondition(scoped.categoryCounts(in: scopedRows, now: now) == [
            "A": .init(count: 2, overdue: true), "B": .init(count: 1, overdue: false)
        ])
        precondition(scoped.categoryCounts(in: scopedRows, now: "2026-12-17T10:01")["B"]?.overdue == true)
        precondition(agenda.label("2026-12-25", now: now) == "12-25")
        precondition(AgendaReveal.anchor(frame: nil, viewportHeight: 500) == .center)
        for (y, height, expected) in [(0, 500, nil), (40, 100, nil), (-50, 100, AgendaReveal.center),
                                       (470, 100, .center), (50, 800, .top), (0, 800, nil)] {
            let frame = CGRect(x: 0, y: y, width: 300, height: height)
            precondition(AgendaReveal.anchor(frame: frame, viewportHeight: 500) == expected)
        }
        let sameYear = agenda.label("2026-12-25T14:30", now: now, agenda: true)
        precondition(!sameYear.contains("2026") && sameYear.hasSuffix("14:30"))
        precondition(agenda.label("2027-01-04", now: now, agenda: true).contains("2027"))
        precondition(agenda.late("2026-12-17T09:59", now: now))
        precondition(!agenda.late("2026-12-17T10:00", now: now))
        precondition(!agenda.late("2026-12-17", now: now))
        precondition(!agenda.late("2026-12-17", now: "2026-12-17T23:59"))
        precondition(agenda.late("2026-12-17", now: "2026-12-18T00:00"))
        precondition(agenda.defaultDate == "2026-12-17")
        var attempts = TextSendAttempts()
        func start(_ due: String? = nil) -> UUID {
            attempts.begin(scope: "inbox", text: "hello", category: "work", collected: false, deadline: due, recognize: false)
        }
        let firstSend = start()
        precondition(start() == firstSend)
        attempts.discardEdited(scope: "inbox", text: "new")
        let editedSend = start()
        precondition(editedSend != firstSend)
        let scheduled = start("2027-01-01")
        precondition(scheduled != editedSend)
        attempts.finish(scope: "inbox", mutation: editedSend)
        precondition(start("2027-01-01") == scheduled)
        attempts.finish(scope: "inbox", mutation: scheduled)
        precondition(start("2027-01-01") != scheduled)
        try testCompositionDraft()
        testCompactImageRows()
        let assetID = UUID().uuidString.lowercased()
        let suffix = "![](synca-image:\(assetID))"
        precondition(RecordComposition.split("Unclosed `\n\n" + suffix, ids: [assetID])?.caption == "Unclosed `")
        precondition(RecordComposition.split(suffix, ids: []) == nil)
        precondition(RecordComposition.split(suffix + " extra", ids: [assetID]) == nil)
        precondition(RecordComposition.characterCount("", imageCount: 2) == (suffix + " " + suffix).count)
        let legacyRecord = try JSONDecoder().decode(SyncaMessage.self, from: Data(#"{"id":"r","userId":"u","type":"text","isCleared":false,"isDeleted":false,"createdAt":"now","updatedAt":"now"}"#.utf8))
        precondition(legacyRecord.composedImageIds == nil)
        var composedRecord = legacyRecord
        composedRecord.composedImageIds = [assetID]
        let restored = try JSONDecoder().decode(SyncaMessage.self, from: JSONEncoder().encode(composedRecord))
        precondition(restored.composedImageIds == [assetID])
        let rows = RecordComposition.rowWidths([180, 180, 180], available: 300)
        precondition(rows == [[146, 146], [146]])
        precondition(RecordComposition.rowWidths([180, 180], available: 100) == [[100], [100]])
        let drag = CategoryReorderDrag.payload(for: "work")
        let nextDrag = CategoryReorderDrag.payload(for: "work")
        precondition(drag != nextDrag, "Each new drag must invalidate the prior session payload")
        precondition(CategoryReorderDrag.validatedID(from: Data(drag.utf8), expected: drag) == "work")
        for unrelated in ["work", "unrelated external text", nextDrag, CategoryReorderDrag.payload(for: "life")] {
            precondition(CategoryReorderDrag.validatedID(from: Data(unrelated.utf8), expected: drag) == nil,
                         "Unrelated text and stale or foreign drag sessions must never select a category")
        }
        precondition(CategoryReorderDrag.validatedID(from: nil, expected: drag) == nil)
        precondition(CategoryReorderDrag.validatedID(from: Data("work\ninvalid-nonce".utf8), expected: "work\ninvalid-nonce") == nil)
        let acceptsText = CategoryReorderDrag.load([NSItemProvider(object: "external text" as NSString)], expected: drag) { _ in
            preconditionFailure("Generic text must not reach reorder callback")
        }
        precondition(!acceptsText)
        let acceptedID: String = await withCheckedContinuation { continuation in
            let accepted = CategoryReorderDrag.load([CategoryReorderDrag.provider(drag)], expected: drag) { id in
                continuation.resume(returning: id)
            }
            precondition(accepted, "The app's registered category provider must be accepted")
        }
        precondition(acceptedID == "work", "Verified provider bytes must deliver the dragged category")
        let decoder = JSONDecoder()
        let legacyCategory = Data(#"{"id":"category","userId":"test","name":"Work","color":"sky","isDefault":false,"createdAt":"2026-11-09T00:00:00Z","updatedAt":"2026-11-09T00:00:00Z"}"#.utf8)
        let legacy = try decoder.decode(SyncaMessageCategory.self, from: legacyCategory)
        precondition(legacy.color == .sky && legacy.colorHex == nil && legacy.sortOrder == 0)
        for color in MessageCategoryColor.allCases {
            let canonical = CategoryColorPreset.all.first { $0.legacy == color }!
            precondition(CategoryColorPreset.resolved(legacy: color, hex: nil).hex == canonical.hex)
            precondition(CategoryColorPreset.resolved(legacy: color, hex: "#not-a-color").hex == canonical.hex)
        }
        for preset in CategoryColorPreset.all {
            var payload = try JSONSerialization.jsonObject(with: legacyCategory) as! [String: Any]
            payload["color"] = preset.legacy.rawValue
            payload["colorHex"] = preset.hex
            let decoded = try decoder.decode(SyncaMessageCategory.self, from: JSONSerialization.data(withJSONObject: payload))
            precondition(decoded.color == preset.legacy && decoded.colorHex == preset.hex)
            precondition(CategoryColorPreset.matching(preset.hex.uppercased())?.hex == preset.hex)
            precondition(CategoryColorPreset.resolved(legacy: preset.legacy, hex: preset.hex.uppercased()).hex == preset.hex)
            precondition(CategoryColorPreset.resolved(legacy: .slate, hex: preset.hex).hex == preset.hex,
                         "An explicit shade must take precedence over the compatibility token")
            let roundtrip = try decoder.decode(SyncaMessageCategory.self, from: JSONEncoder().encode(decoded))
            precondition(roundtrip == decoded)
        }
        precondition(CategoryColorPreset.all.count == 16 && MessageCategoryColor.allCases.count == 8)
        precondition(CategoryColorPreset.matching("#abcdef") == nil)
        var metadata = message("metadata", category: "category")
        metadata.categoryColor = .sky; metadata.categoryColorHex = "#4169a8"
        let decodedMessage = try decoder.decode(SyncaMessage.self, from: JSONEncoder().encode(metadata))
        precondition(decodedMessage.categoryColor == .sky && decodedMessage.categoryColorHex == "#4169a8")
        print("PASS: category drag validates actual payload and nonce, rejects stale/foreign/generic text and malformed data")
        print("PASS: legacy category decode, all 16 compatible presets, cache roundtrip, invalid hex fallback and record color metadata")
        for character in ["a", "中", "👩🏽‍💻", "e\u{301}"] {
            let boundary = String(repeating: character, count: 10000)
            precondition(MessageTextPolicy.accepts(boundary))
            precondition(!MessageTextPolicy.accepts(boundary + character))
        }
        print("PASS: message limit accepts 10000 graphemes and rejects 10001 for ASCII, CJK and composed emoji")
        var editable = message("edit", category: "one", cleared: true)
        precondition(editable.canEditText)
        editable.imagePath = "legacy.png"
        precondition(!editable.canEditText)
        editable.imagePath = nil
        editable.fileUrl = "https://synca.example/api/media/file"
        precondition(!editable.canEditText)
        editable.fileUrl = nil
        editable.isDeleted = true
        precondition(!editable.canEditText)
        let image = SyncaMessage(id: "image", userId: "test", type: .image, isCleared: false, isDeleted: false,
                                 createdAt: "2026-11-06T00:00:00Z", updatedAt: "2026-11-06T00:00:00Z")
        precondition(!image.canEditText)
        print("PASS: pure text editing allows completed text but rejects attachments and deleted records")
        var collected = message("collected", category: "one")
        collected.collectedAt = "2026-11-26T00:00:00Z"
        let collectionIndex = MessageListIndex(messages: [collected, message("todo", category: "one")])
        precondition(collectionIndex.ordered.map(\.id) == ["todo"])
        precondition(collectionIndex.todoCount == 1 && collectionIndex.todoCountsByCategory["one"] == 1)
        var savedDone = message("saved-done", category: "one")
        savedDone.collectedAt = collected.collectedAt
        savedDone.isCleared = true
        var deletedSaved = message("deleted-saved", category: "one")
        deletedSaved.collectedAt = collected.collectedAt
        deletedSaved.isDeleted = true
        var compositionSaved = message("saved-composition", category: "two")
        compositionSaved.collectedAt = collected.collectedAt
        compositionSaved.categoryId = "two"
        compositionSaved.composedImageIds = ["a", "b", "c"]
        let savedRows = [collected, savedDone, deletedSaved, compositionSaved, message("task", category: "one")]
        let savedIndex = MessageListIndex(messages: savedRows)
        precondition(savedIndex.libraryCount == 3 && savedIndex.libraryCountsByCategory == ["one": 2, "two": 1])
        precondition(savedIndex.todoCount == 1)
        var movedSaved = collected
        movedSaved.categoryId = "two"
        let changedSaved = MessageListIndex(messages: [movedSaved, compositionSaved, deletedSaved])
        precondition(changedSaved.libraryCount == 2 && changedSaved.libraryCountsByCategory == ["two": 2])
        precondition(MessageListIndex(messages: []).libraryCount == 0)
        print("PASS: library counts include completed saved records, count compositions once, exclude deleted/tasks and follow mutations")
        let collectionRoundtrip = try decoder.decode(SyncaMessage.self, from: JSONEncoder().encode(collected))
        precondition(collectionRoundtrip.collectedAt == collected.collectedAt)
        print("PASS: collections survive cache and stay outside task lists and counts")
        let order = ["all", "one", "two"]
        precondition(CategorySwipeNavigation.target(order: order, selected: "one", horizontal: -80, vertical: 10) == "two")
        precondition(CategorySwipeNavigation.target(order: order, selected: "one", horizontal: 80, vertical: 10) == "all")
        precondition(CategorySwipeNavigation.target(order: order, selected: "one", horizontal: 80, vertical: 100) == nil)
        precondition(CategorySwipeNavigation.target(order: order, selected: "one", horizontal: 20, vertical: 0) == nil)
        precondition(CategorySwipeNavigation.target(order: order, selected: "all", horizontal: 80, vertical: 0) == nil)
        precondition(CategorySwipeNavigation.target(order: order, selected: "two", horizontal: -80, vertical: 0) == nil)
        let empty = MessageListIndex(messages: [])
        precondition(empty.ordered.isEmpty && empty.byCategory.isEmpty && empty.todoCount == 0)

        let sample = [message("b", category: "one"), message("a", category: "two"),
                      message("c", category: "one", cleared: true), message("d", category: nil)]
        let index = MessageListIndex(messages: sample)
        precondition(index.ordered.map(\.id) == ["c", "a", "b", "d"])
        precondition(index.byCategory["one"]?.map(\.id) == ["c", "b"])
        precondition(index.byCategory["missing"] == nil)
        precondition(index.todoCount == 3 && index.todoCountsByCategory["one"] == 1)
        precondition(MessageListIndex(messages: sample.reversed()).ordered == index.ordered)

        var edited = sample
        edited[0].categoryId = "two"
        edited[0].isCleared = true
        edited.removeLast()
        let changed = MessageListIndex(messages: edited)
        precondition(changed.todoCount == 1)
        precondition(changed.byCategory["one"]?.map(\.id) == ["c"])
        precondition(changed.byCategory["two"]?.map(\.id) == ["b", "a"])

        precondition(PendingFileUpload.maxFileSize == 200 * 1024 * 1024)
        precondition(PendingFileUpload.maxImageSize == 50 * 1024 * 1024)
        var expired = message("expiry", category: nil)
        expired.attachmentExpiresAt = "2000-01-01T00:00:00.000Z"
        precondition(expired.isAttachmentExpired)
        expired.attachmentExpiresAt = "2999-01-01T00:00:00.000Z"
        precondition(!expired.isAttachmentExpired)
        expired.attachmentExpired = true
        precondition(expired.isAttachmentExpired)
        let decoded = try JSONDecoder().decode(SyncaMessage.self, from: JSONEncoder().encode(expired))
        precondition(decoded == expired)

        expired.attachmentExpired = false
        expired.attachmentExpiresAt = "2000-01-01T00:00:00Z"
        precondition(expired.isAttachmentExpired)
        let origin = URL(string: "https://synca.example/api")!
        precondition(AttachmentOrigin.matches(URL(string: "https://synca.example:443/api/media/a")!, baseURL: origin))
        for invalid in ["https://evil.example/a", "http://synca.example/a", "https://synca.example:8443/a", "https://user@synca.example/a", "file:///tmp/a"] {
            precondition(!AttachmentOrigin.matches(URL(string: invalid)!, baseURL: origin))
        }
        let saveDirectory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: saveDirectory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: saveDirectory) }
        let existing = saveDirectory.appendingPathComponent("report.pdf")
        try Data("original".utf8).write(to: existing)
        let target = AttachmentFileName.availableURL(in: saveDirectory, suggestedName: "report.pdf")
        precondition(target.lastPathComponent == "report (2).pdf")
        let existingContents = try String(contentsOf: existing, encoding: .utf8)
        precondition(existingContents == "original")
        let localizedName = AttachmentFileName.sanitized(String(repeating: "中文📁", count: 100) + ".pdf")
        precondition(localizedName.utf8.count <= 160 && localizedName.hasSuffix(".pdf"))
        let hostile = AttachmentFileName.availableURL(in: saveDirectory, suggestedName: "../../file.pdf")
        precondition(hostile.deletingLastPathComponent().path == saveDirectory.path)
        print("PASS: timestamp variants, authenticated media origin restrictions, safe filenames, duplicate save preservation")

        let newer = message("mutation", category: "two", date: "2026-11-02T00:00:02.000Z")
        let delayed = message("mutation", category: "one", cleared: true, date: "2026-11-02T00:00:01Z")
        precondition(!MessageSyncState.acceptingMutation(delayed, over: newer))
        precondition(MessageSyncState.acceptingMutation(newer, over: delayed))
        var originalText = delayed
        originalText.isCleared = false
        originalText.textContent = "original draft source"
        var categoryUpdated = originalText
        categoryUpdated.categoryName = "Renamed"
        categoryUpdated.updatedAt = newer.updatedAt
        precondition(MessageSyncState.textEditRevision(original: originalText, current: categoryUpdated) == newer.updatedAt)
        var concurrentText = categoryUpdated
        concurrentText.textContent = "another device"
        precondition(MessageSyncState.textEditRevision(original: originalText, current: concurrentText) == nil)
        precondition(MessageSyncState.textEditRevision(original: categoryUpdated, current: originalText) == nil)
        var deletedText = categoryUpdated
        deletedText.isDeleted = true
        precondition(MessageSyncState.textEditRevision(original: originalText, current: deletedText) == nil)
        print("PASS: category metadata rebase uses authoritative revision; concurrent text, stale response and deletion remain protected")
        var state = MessageSyncState()
        let initial = state.ticket
        precondition(state.accepts(initial))
        state.changed()
        precondition(!state.accepts(initial))
        let beforeLogout = state.ticket
        state.reset()
        precondition(!state.accepts(beforeLogout))
        precondition(MessageSyncState.overlappingCursor("2026-10-22T00:00:01.000Z") == "2026-10-22T00:00:00.000Z")
        precondition(MessageSyncState.overlappingCursor("2026-10-22T00:00:01Z") == "2026-10-22T00:00:00.000Z")
        var tombstone = sample[0]
        tombstone.isDeleted = true
        let delta = [tombstone, message("new", category: "two")]
        let merged = MessageSyncState.merging(delta, into: sample)
        precondition(!merged.contains { $0.id == tombstone.id })
        precondition(merged.count == sample.count)
        precondition(MessageSyncState.merging(delta, into: merged) == merged)
        let cache = MessageSnapshotStore()
        let cacheURL = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: cacheURL) }
        try await cache.write(merged, to: cacheURL, revision: 2)
        try await cache.write(sample, to: cacheURL, revision: 1)
        let snapshot = await cache.read([SyncaMessage].self, from: cacheURL)
        precondition(snapshot == merged)
        try await cache.remove(cacheURL, revision: 4)
        try await cache.write(sample, to: cacheURL, revision: 3)
        precondition(!FileManager.default.fileExists(atPath: cacheURL.path))
        print("PASS: mutation/session fences, overlapping cursor, tombstones, idempotent merge, ordered cache writes and logout removal")

        let large = (0..<10_000).map {
            message(String(format: "%05d", $0), category: "category-\($0 % 20)", cleared: $0 % 3 == 0,
                    date: String(format: "%08d", $0))
        }
        let start = Date()
        let largeIndex = MessageListIndex(messages: large.reversed())
        for category in 0..<20 {
            let id = "category-\(category)"
            let expected = large.filter { $0.categoryId == id }.sorted {
                if $0.isCleared != $1.isCleared { return $0.isCleared }
                return $0.createdAt < $1.createdAt
            }
            precondition(largeIndex.byCategory[id] == expected)
            precondition(largeIndex.todoCountsByCategory[id] == expected.filter { !$0.isCleared }.count)
        }
        precondition(largeIndex.ordered.count == 10_000)
        print("PASS: empty, stable ordering, categories, edits, deletion, counts, and 10,000-message dataset (\(Date().timeIntervalSince(start))s)")
    }
}
