import Combine
import XCTest
import UIKit
@testable import Synca

final class SyncFixtureProtocol: URLProtocol {
    static let lock = NSLock()
    static let scheduleUnavailable = 8
    static let scheduleSaveToday = 9
    static var phase = 0
    static var paths: [String] = []
    private static var submitted: [[String:String]] = []
    static func setPhase(_ value: Int) { lock.lock(); phase = value; paths = []; submitted = []; lock.unlock() }
    static func writes() -> [[String:String]] { lock.lock(); defer { lock.unlock() }; return submitted }
    private func captureWrite() -> Int {
        var data = request.httpBody ?? Data()
        if data.isEmpty, let stream = request.httpBodyStream {
            stream.open()
            defer { stream.close() }
            var buffer = [UInt8](repeating: 0, count: 1024)
            while data.count < 64 * 1024 {
                let n = stream.read(&buffer, maxLength: buffer.count)
                if n <= 0 { break }
                data.append(contentsOf: buffer.prefix(n))
            }
        }
        let body = (try? JSONSerialization.jsonObject(with: data)) as? [String:Any]
        Self.lock.lock()
        defer { Self.lock.unlock() }
        Self.submitted.append(body?.compactMapValues { $0 as? String } ?? [:])
        return Self.submitted.count
    }
    static func capturedPaths() -> [String] { lock.lock(); defer { lock.unlock() }; return paths }
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        Self.lock.lock(); let phase = Self.phase; Self.paths.append(request.url!.absoluteString); Self.lock.unlock()
        let path = request.url!.path
        if phase == 4 && path == "/messages/schedule" { return } // Hold until cancelled.
        var status = 200
        let body: [String: Any]
        func message(_ id: String, _ text: String, cleared: Bool = false, deleted: Bool = false) -> [String: Any] {
            ["id": id, "userId": "visual-fixture", "type": "text", "textContent": text,
             "isCleared": cleared, "isDeleted": deleted, "categoryId": "0", "sourceDevice": "iPhone",
             "createdAt": "2026-11-24T05:30:00.000Z", "updatedAt": phase == 0 ? "2026-11-24T05:30:00.000Z" : "2026-11-24T05:31:00.000Z"]
        }
        if path == "/messages/one", phase == 5, request.httpMethod == "DELETE" {
            _ = captureWrite()
            status = 409
            body = ["error":"message_edit_conflict"]
        } else if path == "/messages", phase == 6, request.httpMethod == "POST" {
            let attempt = captureWrite()
            if attempt == 1 {
                status = 503
                body = ["error":"unavailable"]
            } else {
                body = message(attempt == 2 ? "three" : "four", "Retry")
            }
        } else if path == "/messages", phase == 7 {
            let args = URLComponents(url:request.url!, resolvingAgainstBaseURL:false)?.queryItems ?? []
            let cursor = "2026-11-24T05:30:00.000Z"
            if args.contains(URLQueryItem(name:"since", value:cursor)) {
                body = ["messages":[message("one","Removed",deleted:true), message("two","Updated")]]
            } else if args.contains(URLQueryItem(name:"pageSize",value:"500")) && args.contains(URLQueryItem(name:"batch",value:"1")) {
                body = ["messages":[message("one","Original")],"checkpoint":cursor,"needsDelta":true]
            } else {
                status = 400
                body = ["error":"invalid_query"]
            }
        } else if path == "/me/access-status", phase == 3 {
            status = 503
            body = ["error": "quota unavailable"]
        } else if path == "/messages/schedule" {
            if phase == Self.scheduleUnavailable {
                status = 503
                body = ["error": "schedule unavailable"]
            } else if phase == Self.scheduleSaveToday, request.httpMethod == "PATCH" {
                _ = captureWrite()
                body = ["today":"2026-12-17", "tomorrow":"2026-12-18", "zone":"Asia/Shanghai",
                        "range":"today", "shortcuts":[] as [String], "bounds":["today":["","2026-12-17"]],
                        "friday":false, "china":false, "smart":false, "scheduleBadge":false]
            } else if request.httpMethod == "PATCH" {
                status = 503
                body = ["error": "save failed"]
            } else {
                body = ["today":"2026-12-17", "tomorrow":"2026-12-18", "zone":"Asia/Shanghai",
                        "range":"all", "shortcuts":[] as [String], "bounds":["all":["","9999-12-31"]],
                        "friday":false, "china":false, "smart":false, "scheduleBadge":false]
            }
        } else if path == "/messages", request.httpMethod == "POST", phase == 3 {
            // The stream may have delivered the same ID before the HTTP acknowledgement.
            body = message("three", "New record")
        } else if path == "/messages" {
            if phase == 2 { status = 503; body = ["error":"unavailable"] }
            else if phase == 0 { body = ["messages": [message("one", "Original"), message("two", "Remove me")]] }
            else { body = ["messages": [message("one", "Edited", cleared: true), message("two", "Remove me", deleted: true), message("three", "New record")]] }
        } else if path == "/message-categories" {
            body = ["categories": [["id":"0","userId":"visual-fixture","name":phase == 0 ? "Default" : "Renamed","color":"slate","isDefault":true,"sortOrder":0,"createdAt":"2026-11-24T05:30:00.000Z","updatedAt":"2026-11-24T05:31:00.000Z"]]]
        } else if path == "/me/push-token" {
            body = ["ok":true]
        } else if path == "/me/access-status" {
            body = ["accessStatus": ["plan":"free","isUnlimited":false,"isTrial":false,"todayUsed":7,"todayLimit":20,"dailyResetAt":"2026-11-25T00:00:00Z"]]
        } else { status = 404; body = ["error":"unexpected test path"] }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url:request.url!,statusCode:status,httpVersion:nil,headerFields:["Content-Type":"application/json"])!,cacheStoragePolicy:.notAllowed)
        client?.urlProtocol(self,didLoad:try! JSONSerialization.data(withJSONObject:body))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

final class SyncIntegrationTests: XCTestCase {
    @MainActor func testLibrarySelectionTracksMessageMutations() {
        let sync = SyncManager.shared
        let original = sync.messages
        defer { sync.messages = original }
        func saved(_ id: String, category: String, at date: String) -> SyncaMessage {
            SyncaMessage(id: id, userId: "visual-fixture", type: .text, textContent: id,
                         categoryId: category, collectedAt: date, isCleared: false, isDeleted: false,
                         createdAt: date, updatedAt: date)
        }
        let first = "2026-12-01T09:00:00Z"
        sync.messages = [saved("b", category: "1", at: first), saved("a", category: "2", at: first),
                         saved("c", category: "1", at: "2026-12-02T09:00:00Z")]
        XCTAssertEqual(sync.libraryMessages(in: nil).map(\.id), ["a", "b", "c"])
        XCTAssertEqual(sync.libraryMessages(in: "1").map(\.id), ["b", "c"])
        sync.messages[0].textContent = "edited"
        XCTAssertEqual(sync.libraryMessages(in: "1").first?.textContent, "edited")
        sync.messages[0].categoryId = "2"
        XCTAssertEqual(sync.libraryMessages(in: "1").map(\.id), ["c"])
        sync.messages[2].isDeleted = true
        XCTAssertTrue(sync.libraryMessages(in: "1").isEmpty)
        sync.messages[0].collectedAt = nil
        XCTAssertEqual(sync.libraryMessages(in: nil).map(\.id), ["a"])
        sync.messages = []
        XCTAssertTrue(sync.libraryMessages(in: nil).isEmpty)
    }

    @MainActor func testStaleDeleteSendsPresentedRevisionAndRefreshesTheRecord() async throws {
        URLProtocol.registerClass(SyncFixtureProtocol.self)
        APIClient.shared.setToken("fixture", userId: "visual-fixture")
        let sync = SyncManager.shared
        sync.reset()
        defer { sync.reset(); URLProtocol.unregisterClass(SyncFixtureProtocol.self) }
        SyncFixtureProtocol.setPhase(0)
        let loaded = await sync.fullSync()
        XCTAssertTrue(loaded)
        let shown = try XCTUnwrap(sync.messages.first(where: { $0.id == "one" }))
        SyncFixtureProtocol.setPhase(1)
        _ = await sync.incrementalSync()
        XCTAssertNotEqual(sync.messages.first(where: { $0.id == "one" })?.updatedAt, shown.updatedAt)
        SyncFixtureProtocol.setPhase(5)
        await sync.deleteMessage(shown)
        XCTAssertEqual(SyncFixtureProtocol.writes(), [["expectedUpdatedAt":shown.updatedAt]])
        XCTAssertEqual(sync.messages.first(where: { $0.id == "one" })?.textContent, "Edited")
        XCTAssertEqual(sync.syncStatus, .error(String(syncaLocalized: "markdown.task_conflict")))
        XCTAssertTrue(SyncFixtureProtocol.capturedPaths().contains(where: { $0.contains("/messages?since=") }))
    }

    @MainActor func testTextRetryUsesOneOperationUntilAcknowledged() async throws {
        URLProtocol.registerClass(SyncFixtureProtocol.self)
        APIClient.shared.setToken("fixture", userId:"visual-fixture")
        let sync = SyncManager.shared
        sync.reset()
        defer { sync.reset(); URLProtocol.unregisterClass(SyncFixtureProtocol.self) }
        SyncFixtureProtocol.setPhase(0)
        _ = await sync.fullSync()
        SyncFixtureProtocol.setPhase(6)
        let first = await sync.sendText("Retry",categoryId:"0")
        let retry = await sync.sendText("Retry",categoryId:"0")
        let intentional = await sync.sendText("Retry",categoryId:"0")
        XCTAssertEqual(first,.failed)
        XCTAssertEqual(retry,.sent)
        XCTAssertEqual(intentional,.sent)
        let ids = try SyncFixtureProtocol.writes().map { try XCTUnwrap($0["mutationId"]) }
        XCTAssertEqual(ids.count,3)
        guard ids.count == 3 else { return }
        XCTAssertNotNil(UUID(uuidString:ids[0]))
        XCTAssertEqual(ids[0],ids[1])
        XCTAssertNotEqual(ids[0],ids[2])
    }

    @MainActor func testRacedSnapshotRequestsDeltaBeforeReturning() async throws {
        URLProtocol.registerClass(SyncFixtureProtocol.self)
        APIClient.shared.setToken("fixture",userId:"visual-fixture")
        SyncFixtureProtocol.setPhase(7)
        defer { URLProtocol.unregisterClass(SyncFixtureProtocol.self) }
        let page = try await APIClient.shared.messageSnapshot()
        XCTAssertEqual(page.messages.map(\.id), ["two"])
        XCTAssertEqual(page.messages.first?.textContent,"Updated")
        XCTAssertEqual(page.checkpoint,"2026-11-24T05:31:00.000Z")
    }

    @MainActor func testScheduleReadsStayQuietAndEditsStillPublish() async {
        URLProtocol.registerClass(SyncFixtureProtocol.self)
        APIClient.shared.setToken("fixture", userId: "visual-fixture")
        let sync = SyncManager.shared
        sync.reset()
        var changes: [Bool] = []
        let observer = sync.$changingSchedule.dropFirst().sink { changes.append($0) }
        defer {
            observer.cancel()
            sync.reset()
            SyncFixtureProtocol.setPhase(0)
            URLProtocol.unregisterClass(SyncFixtureProtocol.self)
        }

        let timestamp = "2026-12-17T08:00:00Z"
        sync.messages = ["2026-12-17", "2026-12-18"].map { due in
            SyncaMessage(id: due, userId: "visual-fixture", type: .text, textContent: due,
                         isCleared: false, isDeleted: false, createdAt: timestamp, deadline: due, updatedAt: timestamp)
        }
        SyncFixtureProtocol.setPhase(SyncFixtureProtocol.scheduleUnavailable)
        await sync.scheduleTick()
        XCTAssertNil(sync.schedule)
        XCTAssertTrue(SyncFixtureProtocol.capturedPaths().contains { $0.contains("/messages/schedule") })
        XCTAssertEqual(changes, [], "An unavailable calendar must not invalidate the feed")

        SyncFixtureProtocol.setPhase(0)
        await sync.scheduleTick()
        XCTAssertEqual(sync.schedule?.range, "all")
        XCTAssertFalse(sync.currentMinute.isEmpty)
        XCTAssertEqual(sync.agendaRows.map(\.id), ["2026-12-17", "2026-12-18"])
        await sync.refreshSchedule()
        XCTAssertEqual(changes, [], "Calendar reads must not publish editing state")

        SyncFixtureProtocol.setPhase(SyncFixtureProtocol.scheduleSaveToday)
        await sync.selectRange("today")
        XCTAssertEqual(SyncFixtureProtocol.writes(), [["range": "today"]])
        XCTAssertEqual(sync.schedule?.range, "today")
        XCTAssertEqual(sync.agendaRows.map(\.id), ["2026-12-17"])
        XCTAssertEqual(changes, [true, false])
    }

    @MainActor func testScheduleCancellationAndSessionReplacement() async throws {
        URLProtocol.registerClass(SyncFixtureProtocol.self)
        let api = APIClient.shared
        defer {
            api.cancelPendingRequests()
            SyncFixtureProtocol.setPhase(0)
            URLProtocol.unregisterClass(SyncFixtureProtocol.self)
        }
        for resetSession in [false, true] {
            SyncFixtureProtocol.setPhase(4)
            let request = Task { try await api.taskCalendar(nil) }
            for _ in 0..<200 {
                if SyncFixtureProtocol.capturedPaths().contains(where: { $0.contains("/messages/schedule") }) { break }
                try await Task.sleep(nanoseconds: 10_000_000)
            }
            XCTAssertTrue(SyncFixtureProtocol.capturedPaths().contains { $0.contains("/messages/schedule") })
            if resetSession { api.cancelPendingRequests() } else { request.cancel() }
            do {
                _ = try await request.value
                XCTFail("Cancelled request returned stale schedule")
            } catch is CancellationError {}
            SyncFixtureProtocol.setPhase(0)
            let fresh = try await api.taskCalendar(nil)
            XCTAssertEqual(fresh.range, "all")
        }
    }

    @MainActor func testRefreshSurvivesQuotaFailureAndRangeRollsBack() async {
        URLProtocol.registerClass(SyncFixtureProtocol.self)
        let sync = SyncManager.shared
        sync.reset()
        defer {
            sync.reset()
            URLProtocol.unregisterClass(SyncFixtureProtocol.self)
        }
        SyncFixtureProtocol.setPhase(3)
        await sync.refresh()
        XCTAssertFalse(sync.isRefreshing)
        XCTAssertFalse(sync.syncFailed)
        XCTAssertEqual(sync.unclearedCount, 1)
        let result = await sync.sendText("New record", categoryId: "0")
        XCTAssertEqual(result, .sent)
        XCTAssertEqual(sync.messages.filter { $0.id == "three" }.count, 1)
        XCTAssertFalse(sync.isSending)
        await sync.refreshSchedule()
        XCTAssertEqual(sync.schedule?.range, "all")
        await sync.selectRange("today")
        XCTAssertEqual(sync.schedule?.range, "all")
        XCTAssertFalse(sync.changingSchedule)
    }

    @MainActor func testPushSyncMergesAndFailurePreservesState() async throws {
        URLProtocol.registerClass(SyncFixtureProtocol.self)
        defer { URLProtocol.unregisterClass(SyncFixtureProtocol.self) }
        SyncFixtureProtocol.setPhase(0)
        let push = PushTokenManager.shared
        push.cacheDeviceToken(Data([1,2,3,4]))
        UserDefaults.standard.removeObject(forKey: "uploadedPushContext")
        await push.uploadCachedTokenIfPossible()
        await push.uploadCachedTokenIfPossible()
        XCTAssertEqual(SyncFixtureProtocol.capturedPaths().filter { $0.contains("/me/push-token") }.count, 1)
        XCTAssertNil(UserDefaults.standard.object(forKey:"uploadedPushAuthToken"))
        XCTAssertEqual(UserDefaults.standard.data(forKey:"uploadedPushSessionFingerprint")?.count,32)
        push.clearUploadedSessionMarker()
        let sync = SyncManager.shared
        sync.reset()
        SyncFixtureProtocol.setPhase(0)
        let loaded = await sync.fullSync()
        XCTAssertTrue(loaded); XCTAssertEqual(sync.unclearedCount,2)
        XCTAssertEqual(sync.messages.count,2)
        SyncFixtureProtocol.setPhase(1)
        let delegate = AppDelegate()
        let result = await withCheckedContinuation { continuation in
            delegate.application(UIApplication.shared,didReceiveRemoteNotification:["aps":["content-available":1]],fetchCompletionHandler:{ continuation.resume(returning:$0) })
        }
        XCTAssertEqual(result,.newData)
        XCTAssertEqual(sync.messages.count,2)
        XCTAssertEqual(sync.messages.first(where:{$0.id == "one"})?.textContent,"Edited")
        XCTAssertNil(sync.messages.first(where:{$0.id == "two"}))
        XCTAssertEqual(sync.unclearedCount,1)
        XCTAssertEqual(sync.categories.first?.name,"Renamed")
        XCTAssertTrue(SyncFixtureProtocol.capturedPaths().contains(where:{$0.contains("/messages?since=")}))
        let snapshot = sync.messages
        SyncFixtureProtocol.setPhase(2)
        let failure = await withCheckedContinuation { continuation in
            delegate.application(UIApplication.shared,didReceiveRemoteNotification:["aps":["content-available":1]],fetchCompletionHandler:{ continuation.resume(returning:$0) })
        }
        XCTAssertEqual(failure,.failed)
        XCTAssertTrue(sync.syncFailed)
        XCTAssertNotNil(sync.errorMessage)
        sync.errorMessage = nil
        _ = await sync.incrementalSync()
        XCTAssertNil(sync.errorMessage, "Repeated background failures do not repeat the toast")
        _ = await sync.incrementalSync(manual: true)
        XCTAssertNotNil(sync.errorMessage, "Manual refresh failure provides feedback again")
        XCTAssertEqual(sync.messages,snapshot)
        XCTAssertEqual(sync.unclearedCount,1)
        SyncFixtureProtocol.setPhase(1)
        let recovered = await sync.incrementalSync(manual: true)
        XCTAssertTrue(recovered)
        XCTAssertFalse(sync.syncFailed)
        XCTAssertNil(sync.errorMessage)
        SyncFixtureProtocol.setPhase(2)
        _ = await sync.incrementalSync()
        XCTAssertTrue(sync.syncFailed)
        sync.reset()
        XCTAssertFalse(sync.syncFailed)
    }
}
