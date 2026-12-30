import Foundation
import Combine
import UserNotifications
#if os(macOS)
import AppKit
#endif
#if canImport(UIKit)
import UIKit
#endif

@MainActor
final class SyncManager: ObservableObject {
    static let shared = SyncManager()

    enum SendResult {
        case sent
        case blocked
        case failed
    }

    enum SyncStatus: Equatable {
        case idle
        case syncing
        case success
        case progress(String)
        case successMessage(String)
        case error(String)
        
        var isSyncing: Bool { self == .syncing }
    }

    @Published var messages: [SyncaMessage] = [] {
        didSet {
            cachedMessageIndex = nil
            cachedLibrary = nil
            orderedAgenda = nil
            syncState.changed()
            rebuildAgenda()
        }
    }
    private var cachedMessageIndex: MessageListIndex?
    // Keep only the last requested library view. A message mutation invalidates
    // the snapshot before any subsequent query, including on account switches.
    private var cachedLibrary: (category: String?, records: [SyncaMessage])?

    func libraryMessages(in categoryId: String?) -> [SyncaMessage] {
        if let cachedLibrary, cachedLibrary.category == categoryId { return cachedLibrary.records }
        let records = messages.filter {
            $0.collectedAt != nil && !$0.isDeleted && (categoryId == nil || $0.categoryId == categoryId)
        }.sorted { ($0.collectedAt ?? "", $0.id) < ($1.collectedAt ?? "", $1.id) }
        cachedLibrary = (categoryId, records)
        return records
    }

    // Only message changes affect eligibility and order. Range and clock changes reuse this list.
    private var orderedAgenda: [SyncaMessage]?

    private var messageIndex: MessageListIndex {
        if let cachedMessageIndex { return cachedMessageIndex }
        let index = MessageListIndex(messages: messages)
        cachedMessageIndex = index
        return index
    }
    @Published var categories: [SyncaMessageCategory] = [] {
        didSet { syncState.changed() }
    }
    private var syncState = MessageSyncState()
    private let snapshotStore = MessageSnapshotStore()
    private var storageRevision: UInt64 = 0
    private var messageWriteTask: Task<Void, Never>?
    private var categoryWriteTask: Task<Void, Never>?
    private var activeSendCount = 0
    @Published private(set) var agendaSentID: String?
    private var latestAgendaSend = UUID()

    // The server may assign a different deadline. Track the actual response, never a list position.
    private func agendaReceipt(for scope: String) -> (String) -> Void {
        guard showingAgenda, deadlineScope == scope else { return { _ in } }
        let request = UUID()
        latestAgendaSend = request
        let range = schedule?.range
        return { [weak self] id in
            guard let self, self.latestAgendaSend == request, self.showingAgenda,
                  self.deadlineScope == scope, self.schedule?.range == range else { return }
            self.agendaSentID = id
        }
    }

    private func beginSending() -> UUID {
        activeSendCount += 1
        isSending = true
        return syncState.generation
    }

    private func endSending(_ generation: UUID) {
        guard generation == syncState.generation else { return }
        activeSendCount = max(0, activeSendCount - 1)
        isSending = activeSendCount > 0
    }
    let agendaID = "__schedule__"
    var showingAgenda: Bool { selectedCategoryId == agendaID }
    @Published var agendaCategory: String?
    @Published private(set) var schedule: TaskCalendar?
    @Published private(set) var currentMinute = ""
    @Published private(set) var agendaRows: [SyncaMessage] = []
    @Published private(set) var agendaCounts = [String: TaskCalendar.CategoryCount]()
    private var badgeMode = APIClient.accountBadgeMode {
        didSet {
            UserDefaults.standard.set(badgeMode, forKey: "schedule.badge")
            applyBadge()
            Task {
                PushTokenManager.shared.clearUploadedSessionMarker()
                await PushTokenManager.shared.uploadCachedTokenIfPossible()
            }
        }
    }
    var badgeCount: Int {
        let scheduled = schedule?.scheduleBadge ?? (badgeMode == "schedule")
        return scheduled ? agendaRows.count : unclearedCount
    }
    func applyBadge() {
        #if os(macOS)
        NSApp.dockTile.badgeLabel = badgeCount > 0 ? String(badgeCount) : nil
        #else
        UNUserNotificationCenter.current().setBadgeCount(badgeCount) { _ in }
        #endif
    }
    private var scheduleRequest = UUID()
    @Published private(set) var changingSchedule = false
    private var queuedRange: String?

    private func displayCalendar(_ value: TaskCalendar) {
        guard value != schedule else { return }
        let previousScope = schedule?.scheduleBadge
        schedule = value
        rebuildAgenda(scopeChanged: previousScope != value.scheduleBadge)
    }

    // Apply the filter locally. Serialize writes so a slow reply cannot undo a later selection.
    func selectRange(_ range: String) async {
        guard var value = schedule, value.range != range, TaskCalendar.ranges.contains(range) else { return }
        if changingSchedule {
            queuedRange = range
            value.range = range
            displayCalendar(value)
        } else {
            await refreshSchedule(["range": range])
        }
    }

    func refreshSchedule(_ patch: [String: Any]? = nil) async {
        guard let owner = api.currentUserId, !changingSchedule else { return }
        let request = UUID()
        scheduleRequest = request
        // Even a false-to-false @Published write invalidates the feed during a background read.
        if patch != nil { changingSchedule = true }
        defer {
            if patch != nil, request == scheduleRequest { changingSchedule = false }
        }
        var confirmed = schedule
        var change = patch
        if let range = change?["range"] as? String, var preview = confirmed {
            preview.range = range
            displayCalendar(preview)
        }
        repeat {
            do {
                var value = try await api.taskCalendar(change)
                guard api.currentUserId == owner, scheduleRequest == request else { return }
                let hasCachedCalendar = UserDefaults.standard.data(forKey: "agenda." + owner) != nil
                if badgeMode == "schedule", value.scheduleBadge == nil, hasCachedCalendar {
                    if let migrated = try? await api.taskCalendar(["inheritScheduleBadge": true]) {
                        value = migrated
                    }
                    guard api.currentUserId == owner, scheduleRequest == request else { return }
                }
                if badgeMode == "schedule", value.scheduleBadge != nil || !hasCachedCalendar {
                    badgeMode = "all"
                }
                confirmed = value
                UserDefaults.standard.set(try? JSONEncoder().encode(value), forKey: "agenda." + owner)
            } catch {
                guard api.currentUserId == owner, scheduleRequest == request else { return }
                if change != nil && (queuedRange == nil || change?["range"] == nil) {
                    updateStatus(.error(AppLocalization.string("agenda.failed")))
                }
            }
            if let next = queuedRange {
                queuedRange = nil
                change = ["range": next]
            } else {
                if let confirmed { displayCalendar(confirmed) }
                return
            }
        } while true
    }
    func scheduleTick() async {
        guard let schedule else { await refreshSchedule(); return }
        let next = schedule.minute()
        if next != currentMinute { rebuildAgenda() }
        if !next.hasPrefix(schedule.today) { await refreshSchedule() }
    }
    private func rebuildAgenda(scopeChanged: Bool = false) {
        let now = schedule?.minute() ?? ""
        if currentMinute != now { currentMinute = now }
        if schedule != nil && orderedAgenda == nil { orderedAgenda = TaskCalendar.orderedPending(messages) }
        let rows = schedule?.pending(inOrdered: orderedAgenda ?? [], now: now) ?? []
        let counts = schedule?.categoryCounts(in: rows, now: now) ?? [:]
        if counts != agendaCounts { agendaCounts = counts }
        let countChanged = rows.count != agendaRows.count
        if rows != agendaRows { agendaRows = rows }
        if scopeChanged || countChanged { applyBadge() }
    }
    func reschedule(_ row: SyncaMessage, to due: String?) async throws {
        let generation = syncState.generation
        let result = try await api.setDeadline(row, due)
        guard generation == syncState.generation else { return }
        if let i = messages.firstIndex(where: { $0.id == row.id }),
           MessageSyncState.acceptingMutation(result, over: messages[i]) {
            messages[i] = result
            persistMessages()
        }
    }
    var deadlineScope: String { showingAgenda ? "agenda:" + (agendaCategory ?? "all") : selectedCategoryId ?? "all" }
    @Published var manualDates: [String: String] = [:]
    var draftDeadline: String? {
        if let value = manualDates[deadlineScope] { return value.isEmpty ? nil : value }
        return showingAgenda ? schedule?.defaultDate : nil
    }
    var autoDeadline: Bool { manualDates[deadlineScope] == nil && schedule?.smart == true }
    @Published var unclearedCount: Int = 0 { didSet { applyBadge() } }
    @Published var isLoading = false
    @Published var hasCompletedInitialLoad = false
    @Published var isSending = false
    @Published private(set) var syncFailed = false
    @Published var isRefreshing = false
    @Published var syncStatus: SyncStatus = .idle 
    @Published var lastRefreshDate: Date?       
    @Published var errorMessage: String?
    @Published var sessionExpired = false
    @Published var remoteAppendEvent = UUID()
    @Published var collectionCategoryId: String? = nil
    var scratchpadPseudoId: String { "__scratchpad__" }
    var showingScratchpad: Bool { selectedCategoryId == scratchpadPseudoId }
    var collectionsPseudoId: String { "__collections__" }
    var showingCollections: Bool { selectedCategoryId == collectionsPseudoId }
    @Published var selectedCategoryId: String? = nil
    @Published var selectedCategoryIDsForTiledLayout: [String] = []

    var imageMessages: [SyncaMessage] {
        messages.filter { $0.type == .image && !$0.isDeleted && !$0.isAttachmentExpired }
    }

    var orderedMessages: [SyncaMessage] { messageIndex.ordered }

    func todoCount(for categoryId: String? = nil) -> Int {
        guard let categoryId, categoryId != allCategoryPseudoId else { return messageIndex.todoCount }
        return messageIndex.todoCountsByCategory[categoryId, default: 0]
    }

    func libraryCount(for categoryId: String? = nil) -> Int {
        guard let categoryId else { return messageIndex.libraryCount }
        return messageIndex.libraryCountsByCategory[categoryId, default: 0]
    }

    var allCategoryPseudoId: String { "__all__" }

    var defaultCategory: SyncaMessageCategory? {
        categories.first(where: \.isDefault)
    }

    private var notifications: SyncNotifications?
    private var confirmedServerState: SyncServerState?
    private var lastSyncTimestamp: String?
    private let api = APIClient.shared
    private var statusResetTask: Task<Void, Never>?
    private var feedbackOperationID = UUID()
    private var isSyncingInternal = false // Concurrency lock
    private var refreshWaiters: [CheckedContinuation<Void, Never>] = []
    private let cacheDirectoryURL: URL = {
        let baseURL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let directoryURL = baseURL.appendingPathComponent("Synca", isDirectory: true)
        try? FileManager.default.createDirectory(at: directoryURL, withIntermediateDirectories: true)
        return directoryURL
    }()

    private init() {}

    func restoreCachedDataIfAvailable() async {
        guard api.isAuthenticated, messages.isEmpty,
              let messagesURL = messagesCacheURL(), let categoriesURL = categoriesCacheURL() else { return }
        let ticket = syncState.ticket
        if let id = api.currentUserId, let data = UserDefaults.standard.data(forKey: "agenda." + id) {
            schedule = try? JSONDecoder().decode(TaskCalendar.self, from: data)
            rebuildAgenda()
        }
        let cachedCategories = await snapshotStore.read([SyncaMessageCategory].self, from: categoriesURL)
        let cachedMessages = await snapshotStore.read([SyncaMessage].self, from: messagesURL)
        guard syncState.accepts(ticket), api.isAuthenticated else { return }
        if let cachedCategories { categories = cachedCategories }
        if let cachedMessages, !cachedMessages.isEmpty {
            messages = cachedMessages
            unclearedCount = cachedMessages.filter { !$0.isCleared && $0.collectedAt == nil && !$0.isDeleted }.count
            // A cache contains visible messages, not the complete change stream (including deletions).
            lastSyncTimestamp = nil
            hasCompletedInitialLoad = true
        }
        restoreLocalCategorySelections()
    }

    // MARK: - Full Sync

    @discardableResult
    func fullSync(manual: Bool = false, showSuccessStatus: Bool = true) async -> Bool {
        guard api.isAuthenticated else { return false }
        guard !isSyncingInternal else { return false }
        
        let ticket = syncState.ticket
        isSyncingInternal = true
        isLoading = messages.isEmpty && manual
        errorMessage = nil
        
        defer {
            if ticket.generation == syncState.generation {
                if manual && syncFailed { updateStatus(.idle) }
                isLoading = false
                hasCompletedInitialLoad = true
                isSyncingInternal = false
                resumeRefreshWaiters()
            }
        }
        
        if manual { updateStatus(.syncing) }

        do {
            Task { await refreshSchedule() }
            let existingIDs = Set(messages.map(\.id))
            let snapshot = try await api.messageSnapshot()
            let allMessages = snapshot.messages
            let allCategories = try await api.listMessageCategories()
            guard syncState.accepts(ticket) else {
                if ticket.generation == syncState.generation && manual { updateStatus(.idle) }
                return false
            }
            if messages != allMessages { messages = allMessages; persistMessages() }
            if categories != allCategories { categories = allCategories; persistCategories() }
            unclearedCount = allMessages.filter { !$0.isCleared && $0.collectedAt == nil && !$0.isDeleted }.count
            lastSyncTimestamp = allMessages.reduce(snapshot.checkpoint ?? "1970-01-01T00:00:00.000Z") {
                max($0, $1.updatedAt)
            }
            lastRefreshDate = Date()
            normalizeCategorySelections()
            let appendedRemotely = hasCompletedInitialLoad && allMessages.contains { !existingIDs.contains($0.id) && !$0.isDeleted }
            AccessManager.shared.refreshAfterMutation()
            guard ticket.generation == syncState.generation else { return false }
            if appendedRemotely {
                remoteAppendEvent = UUID()
            }
            clearSyncFailure()
            if manual && showSuccessStatus { updateStatus(.success) }
            return true
        } catch {
            guard ticket.generation == syncState.generation else { return false }
            if isCancellationError(error) { return false }
            handleError(error, contextKey: "sync.error_context.sync", silent: true)
            if manual {
                if api.isAuthenticated { reportSyncFailure(manual: true) }
                updateStatus(.idle)
            }
            return false
        }
    }

    // MARK: - Incremental Sync

    @discardableResult
    func incrementalSync(manual: Bool = false, state: SyncServerState? = nil) async -> Bool {
        if lastSyncTimestamp == nil { return await fullSync(manual: manual, showSuccessStatus: manual) }
        guard api.isAuthenticated else { return false }
        guard !isSyncingInternal else { return false }
        
        let ticket = syncState.ticket
        isSyncingInternal = true
        defer {
            if ticket.generation == syncState.generation {
                if manual && syncFailed { updateStatus(.idle) }
                isSyncingInternal = false
                resumeRefreshWaiters()
            }
        }
        
        if manual { updateStatus(.syncing) }

        do {
            let since = lastSyncTimestamp.map(SyncServerState.overlap)
            let recordsChanged = state == nil || state?.messages != confirmedServerState?.messages
            let categoriesChanged = state == nil || state?.categories != confirmedServerState?.categories
            if categoriesChanged { Task { await refreshSchedule() } }
            let newMessages = recordsChanged ? try await api.listMessages(since: since) : []
            let allCategories = categoriesChanged ? try await api.listMessageCategories() : categories
            guard syncState.accepts(ticket) else {
                if ticket.generation == syncState.generation && manual { updateStatus(.idle) }
                return false
            }
            var appendedRemotely = false

            if !newMessages.isEmpty {
                let existingIDs = Set(messages.map(\.id))
                let merged = MessageSyncState.merging(newMessages, into: messages)
                appendedRemotely = newMessages.contains { !$0.isDeleted && !existingIDs.contains($0.id) }
                if merged != messages { messages = merged; persistMessages() }
                // Advance from the response, including tombstones, never from locally edited rows.
                lastSyncTimestamp = ([lastSyncTimestamp].compactMap { $0 } + newMessages.map(\.updatedAt)).max()
                lastRefreshDate = Date()
            }
            if categories != allCategories { categories = allCategories; persistCategories() }
            normalizeCategorySelections()
            unclearedCount = messages.filter { !$0.isCleared && $0.collectedAt == nil && !$0.isDeleted }.count
            if state == nil || state?.access != confirmedServerState?.access {
                AccessManager.shared.refreshAfterMutation()
            }
            guard ticket.generation == syncState.generation else { return false }
            if appendedRemotely && hasCompletedInitialLoad {
                remoteAppendEvent = UUID()
            }
            clearSyncFailure()
            if manual { updateStatus(.success) }
            return true
        } catch {
            guard ticket.generation == syncState.generation else { return false }
            if isCancellationError(error) { return false }
            handleError(error, contextKey: "sync.error_context.sync", silent: true)
            if manual {
                if api.isAuthenticated { reportSyncFailure(manual: true) }
                updateStatus(.idle)
            }
            return false
        }
    }

    // MARK: - Pull to Refresh

    func refresh() async {
        guard !isRefreshing, api.isAuthenticated else { return }
        let generation = syncState.generation
        isRefreshing = true
        defer { if generation == syncState.generation { isRefreshing = false } }
        await waitForCurrentSyncIfNeeded()
        guard generation == syncState.generation, api.isAuthenticated else { return }
        stopPolling()
        await incrementalSync(manual: true)
        guard generation == syncState.generation, api.isAuthenticated else { return }
        startPolling()
    }

    // MARK: - Polling

    private var hasSyncedTimezone = false

    // Retain the lifecycle entry point name; no high-frequency polling remains.
    func startPolling() {
        guard api.isAuthenticated else { return }
        if let notifications { notifications.hint(); return }
        if !hasSyncedTimezone {
            hasSyncedTimezone = true
            Task { try? await api.updateTimezone(offsetSeconds: TimeZone.current.secondsFromGMT()) }
        }
        guard let request = api.syncNotificationRequest() else { return }
        let generation = syncState.generation
        notifications = SyncNotifications(request: request) { [weak self] in
            guard let self, generation == self.syncState.generation else { return true }
            return await self.checkForChanges()
        }
        notifications?.start()
    }

    private func checkForChanges() async -> Bool {
        guard api.isAuthenticated else { return true }
        guard !isSyncingInternal else { return false }
        let generation = syncState.generation
        do {
            let state = try await api.getSyncState()
            guard generation == syncState.generation else { return true }
            if state == confirmedServerState && !syncFailed { return true }
            let reset = confirmedServerState.map { (state.latestMessage ?? "") < ($0.latestMessage ?? "") } ?? false
            let success = reset ? await fullSync(manual: false, showSuccessStatus: false) : await incrementalSync(state: syncFailed ? nil : state)
            guard success, generation == syncState.generation else { return false }
            confirmedServerState = state
            return true
        } catch {
            guard generation == syncState.generation else { return true }
            handleError(error, contextKey: "sync.error_context.sync", silent: true)
            return false
        }
    }

    // APNs can arrive during a foreground sync; wait rather than dropping it.
    @discardableResult
    func syncAfterNotification() async -> Bool {
        let generation = syncState.generation
        await waitForCurrentSyncIfNeeded()
        guard generation == syncState.generation, api.isAuthenticated else { return false }
        return await incrementalSync()
    }

    func stopPolling() {
        notifications?.stop()
        notifications = nil
    }

    // MARK: - Status Helper

    @discardableResult
    func beginProgressFeedback(_ message: String) -> UUID {
        feedbackOperationID = UUID()
        updateStatus(.progress(message))
        return feedbackOperationID
    }

    func showSuccessFeedback(_ message: String, for operationID: UUID? = nil) {
        guard operationID == nil || operationID == feedbackOperationID else { return }
        if operationID == nil { feedbackOperationID = UUID() }
        updateStatus(.successMessage(message))
    }

    func showErrorFeedback(_ message: String, for operationID: UUID? = nil) {
        guard operationID == nil || operationID == feedbackOperationID else { return }
        if operationID == nil { feedbackOperationID = UUID() }
        updateStatus(.error(message))
    }
    
    private func updateStatus(_ status: SyncStatus) {
        switch status {
        case .progress, .successMessage:
            break
        default:
            feedbackOperationID = UUID()
        }
        syncStatus = status
        statusResetTask?.cancel()
        
        if status != .syncing && status != .idle,
           !isProgressStatus(status) {
            statusResetTask = Task {
                try? await Task.sleep(nanoseconds: 1_600_000_000)
                if !Task.isCancelled {
                    syncStatus = .idle
                }
            }
        }
    }

    private func isProgressStatus(_ status: SyncStatus) -> Bool {
        if case .progress = status { return true }
        return false
    }

    @Published var uploadProgress: Double?
    @Published var failedFile: PendingFileUpload?
    private var failedFileIsCollected = false
    private var failedFileCategory: String?
    private var failedFileDeadline: (scope: String, value: String?)?
    private var fileUploadTask: Task<SyncaMessage, Error>?
    private var uploadOperationID: UUID?
    private var uploadCancellationID = UUID()

    func cancelFileUpload() {
        uploadCancellationID = UUID()
        uploadOperationID = nil
        uploadProgress = nil
        fileUploadTask?.cancel()
        api.cancelUploads()
    }

    private func beginUploadProgress() -> UUID {
        let id = UUID()
        uploadOperationID = id
        uploadProgress = 0
        return id
    }

    private func finishUploadProgress(_ id: UUID) {
        guard uploadOperationID == id else { return }
        uploadOperationID = nil
        uploadProgress = nil
    }

    private func uploadProgressHandler(_ id: UUID, generation: UUID,
                                       index: Int = 0, count: Int = 1) -> @Sendable (Double) -> Void {
        { value in Task { @MainActor in
            guard self.uploadOperationID == id, self.syncState.generation == generation else { return }
            let fraction = (Double(index) + min(1, max(0, value))) / Double(count)
            self.uploadProgress = max(self.uploadProgress ?? 0, fraction)
        } }
    }
    func retryFileUpload() async {
        guard let file = failedFile, !isSending else { return }
        await sendFile(file: file, categoryId: failedFileCategory, isCollected: failedFileIsCollected, retryDeadline: failedFileDeadline)
    }

    // MARK: - Send Messages

    private var textAttempts = TextSendAttempts()

    func composerChanged(scope: String, text: String) {
        textAttempts.discardEdited(scope: scope, text: text)
    }

    func sendText(_ text: String, categoryId: String? = nil, isCollected: Bool? = nil, composer: String? = nil) async -> SendResult {
        let scope = deadlineScope, due = draftDeadline
        let reportSent = agendaReceipt(for: scope)
        let targetIsCollected = isCollected ?? showingCollections
        let targetCategory = resolvedSendCategoryId(explicitCategoryId: categoryId)
        let operationGeneration = syncState.generation
        let trimmedText = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedText.isEmpty else { return .failed }
        guard MessageTextPolicy.accepts(trimmedText) else {
            updateStatus(.error(String(format: String(syncaLocalized: "message_list.error_too_long", bundle: .main), MessageTextPolicy.maximumCharacters)))
            return .failed
        }
        let sendGeneration = beginSending()
        defer { endSending(sendGeneration) }

        let origin = composer ?? scope
        let recognize = !targetIsCollected && autoDeadline
        let mutation = textAttempts.begin(scope: origin, text: trimmedText, category: targetCategory,
                                          collected: targetIsCollected, deadline: due, recognize: recognize)
        do {
            let message = try await api.sendTextMessage(
                text: trimmedText, mutationId: mutation,
                sourceDevice: currentDeviceName(),
                categoryId: targetCategory,
                isCollected: targetIsCollected, deadline: due, recognize: recognize
            )
            guard operationGeneration == syncState.generation else { return .failed }
            textAttempts.finish(scope: origin, mutation: mutation)
            if !message.isDeleted {
                if !messages.contains(where: { $0.id == message.id }) { messages.append(message) }
                reportSent(message.id)
            }
            manualDates[scope] = nil
            unclearedCount = messageIndex.todoCount
            lastRefreshDate = Date()
            persistMessages()
            AccessManager.shared.refreshAfterMutation()
            return .sent
        } catch APIError.dailyLimitReached(let status) {
            guard operationGeneration == syncState.generation else { return .failed }
            AccessManager.shared.presentUpgrade(using: status)
            return .blocked
        } catch APIError.messageTooLong(let limit) {
            guard operationGeneration == syncState.generation else { return .failed }
            updateStatus(.error(String(format: String(syncaLocalized: "message_list.error_too_long", bundle: .main), limit)))
            return .failed
        } catch {
            guard operationGeneration == syncState.generation else { return .failed }
            handleError(error, contextKey: "sync.error_context.send")
            return .failed
        }
    }

    func compositionCategoryId(_ explicit: String?) -> String? {
        resolvedSendCategoryId(explicitCategoryId: explicit)
    }

    func sendComposition(text: String, images: [Data], uploadID: UUID, categoryId: String?, isCollected: Bool) async -> SendResult {
        guard !images.isEmpty, images.count <= RecordComposition.maximumImages else { return .failed }
        guard RecordComposition.characterCount(text, imageCount: images.count) <= MessageTextPolicy.maximumCharacters else {
            updateStatus(.error(String(format: String(syncaLocalized: "message_list.error_too_long"), MessageTextPolicy.maximumCharacters)))
            return .failed
        }
        let generation = beginSending()
        let operation = beginUploadProgress()
        let cancellation = uploadCancellationID
        defer { endSending(generation); finishUploadProgress(operation) }
        let scope = deadlineScope
        let reportSent = agendaReceipt(for: scope)
        var fields = ["textContent": text, "sourceDevice": currentDeviceName(), "isCollected": String(isCollected)]
        fields["deadline"] = draftDeadline
        if !isCollected && autoDeadline { fields["recognizeDeadline"] = "true" }
        fields["categoryId"] = categoryId
        let task = Task {
            try await api.uploadComposition(path: "/messages/composed", fields: fields, images: images, mutation: uploadID,
                                            progress: uploadProgressHandler(operation, generation: generation))
        }
        fileUploadTask = task
        defer { if uploadOperationID == operation { fileUploadTask = nil } }
        do {
            let record = try await withTaskCancellationHandler { try await task.value } onCancel: { task.cancel() }
            guard generation == syncState.generation, cancellation == uploadCancellationID else { return .failed }
            ScratchpadStore.shared(account: record.userId).invalidatePreviewImages()
            if let index = messages.firstIndex(where: { $0.id == record.id }) {
                if MessageSyncState.acceptingMutation(record, over: messages[index]) { messages[index] = record }
            } else { messages.append(record) }
            reportSent(record.id)
            manualDates[scope] = nil
            unclearedCount = messageIndex.todoCount
            lastRefreshDate = Date()
            persistMessages()
            AccessManager.shared.refreshAfterMutation()
            return .sent
        } catch {
            guard generation == syncState.generation, cancellation == uploadCancellationID, !isCancellationError(error) else { return .failed }
            if case APIError.dailyLimitReached(let status) = error { AccessManager.shared.presentUpgrade(using: status); return .blocked }
            handleError(error, contextKey: "sync.error_context.send_image")
            return .failed
        }
    }

    func saveComposition(_ original: SyncaMessage, caption: String, imageOrder: [String], images: [Data],
                         mutation: UUID, deleting: Bool, deadline: String?) async throws {
        guard original.canEditText, api.currentUserId == original.userId else { throw APIError.textEditUnavailable }
        let generation = syncState.generation
        if deleting {
            try await api.deleteMessage(id: original.id, expectedUpdatedAt: original.updatedAt)
            guard generation == syncState.generation else { throw CancellationError() }
            messages.removeAll { $0.id == original.id }
        } else {
            let order = try JSONEncoder().encode(imageOrder)
            var fields = ["textContent": caption, "expectedUpdatedAt": original.updatedAt, "imageOrder": String(decoding: order, as: UTF8.self)]
            if deadline != original.deadline { fields["deadline"] = deadline ?? "" }
            let record = try await api.uploadComposition(path: "/messages/\(original.id)/composition", fields: fields,
                                                         images: images, mutation: mutation, progress: { _ in })
            guard generation == syncState.generation else { throw CancellationError() }
            ScratchpadStore.shared(account: record.userId).invalidatePreviewImages()
            if let index = messages.firstIndex(where: { $0.id == record.id }), MessageSyncState.acceptingMutation(record, over: messages[index]) {
                messages[index] = record
            }
        }
        unclearedCount = messageIndex.todoCount
        persistMessages()
    }

    func sendImage(_ imageData: Data, categoryId: String? = nil) async {
        let scope = deadlineScope, due = draftDeadline
        let reportSent = agendaReceipt(for: scope)
        let targetIsCollected = showingCollections
        let targetCategory = resolvedSendCategoryId(explicitCategoryId: categoryId)
        let operationGeneration = syncState.generation
        let cancellationID = uploadCancellationID
        errorMessage = nil
        let sendGeneration = beginSending()
        let uploadID = beginUploadProgress()
        defer { endSending(sendGeneration); finishUploadProgress(uploadID) }

        do {
            let message = try await api.sendImageMessage(
                imageData: imageData,
                sourceDevice: currentDeviceName(),
                categoryId: targetCategory,
                isCollected: targetIsCollected, deadline: due,
                progress: uploadProgressHandler(uploadID, generation: operationGeneration)
            )
            guard operationGeneration == syncState.generation, cancellationID == uploadCancellationID else { return }
            if !messages.contains(where: { $0.id == message.id }) { messages.append(message) }
            reportSent(message.id)
            manualDates[scope] = nil
            unclearedCount = messageIndex.todoCount
            lastRefreshDate = Date()
            persistMessages()
            AccessManager.shared.refreshAfterMutation()
        } catch APIError.dailyLimitReached(let status) {
            guard operationGeneration == syncState.generation, cancellationID == uploadCancellationID else { return }
            AccessManager.shared.presentUpgrade(using: status)
        } catch {
            guard operationGeneration == syncState.generation, cancellationID == uploadCancellationID else { return }
            if isCancellationError(error) { return }
            handleError(error, contextKey: "sync.error_context.send_image")
        }

    }

    func sendFile(file: PendingFileUpload, categoryId: String? = nil, isCollected: Bool? = nil,
                  retryDeadline: (scope: String, value: String?)? = nil) async {
        guard !isSending else { return }
        let (scope, due) = retryDeadline ?? (deadlineScope, draftDeadline)
        let reportSent = agendaReceipt(for: scope)
        let targetIsCollected = isCollected ?? showingCollections
        let targetCategory = resolvedSendCategoryId(explicitCategoryId: categoryId)
        let operationGeneration = syncState.generation
        let cancellationID = uploadCancellationID
        guard file.fileSize <= PendingFileUpload.maxFileSize else {
            errorMessage = String(syncaLocalized: "message_file.error_too_large", bundle: .main)
            return
        }

        let sendGeneration = beginSending()
        let uploadID = beginUploadProgress()
        defer { endSending(sendGeneration); finishUploadProgress(uploadID) }
        await AccessManager.shared.refresh()
        guard operationGeneration == syncState.generation,
              cancellationID == uploadCancellationID, !Task.isCancelled else { return }
        if let status = AccessManager.shared.status, !(status.storage?.canUploadFiles ?? (!status.isTrial && status.isUnlimited)) {
            failedFile = file
            failedFileCategory = targetCategory
            failedFileDeadline = (scope, due)
            failedFileIsCollected = targetIsCollected
            AccessManager.shared.presentUpgrade(using: nil)
            return
        }
        failedFile = nil
        failedFileDeadline = nil
        uploadProgress = 0

        do {
            let task = Task { try await api.sendFileMessage(
                file: file,
                sourceDevice: currentDeviceName(),
                categoryId: targetCategory,
                isCollected: targetIsCollected, deadline: due,
                progress: uploadProgressHandler(uploadID, generation: operationGeneration)
            ) }
            fileUploadTask = task
            defer { fileUploadTask = nil }
            let message = try await task.value
            guard operationGeneration == syncState.generation else { return }
            if !messages.contains(where: { $0.id == message.id }) { messages.append(message) }
            reportSent(message.id)
            if manualDates[scope] == (due ?? "") { manualDates[scope] = nil }
            unclearedCount = messages.filter { !$0.isCleared && $0.collectedAt == nil && !$0.isDeleted }.count
            lastRefreshDate = Date()
            persistMessages()
            AccessManager.shared.refreshAfterMutation()
        } catch APIError.dailyLimitReached(let status) {
            guard operationGeneration == syncState.generation else { return }
            AccessManager.shared.presentUpgrade(using: status)
        } catch {
            guard operationGeneration == syncState.generation else { return }
            failedFile = file
            failedFileCategory = targetCategory
            failedFileDeadline = (scope, due)
            failedFileIsCollected = targetIsCollected
            if case APIError.fileRequiresPaid = error { AccessManager.shared.presentUpgrade(using: nil) }
            handleError(error, contextKey: "sync.error_context.send_file")
        }

    }

    func sendImages(_ imageDatas: [Data], categoryId: String? = nil) async {
        await sendImages(count: imageDatas.count, categoryId: categoryId) { imageDatas[$0] }
    }

    /// Load just the next original, so a selection does not retain nine full images.
    func sendImages(count: Int, categoryId: String? = nil,
                    loadImage: (Int) async -> Data?) async {
        let scope = deadlineScope, due = draftDeadline
        let reportSent = agendaReceipt(for: scope)
        let targetIsCollected = showingCollections
        let targetCategory = resolvedSendCategoryId(explicitCategoryId: categoryId)
        let operationGeneration = syncState.generation
        let cancellationID = uploadCancellationID
        guard count > 0 else { return }
        errorMessage = nil
        let sendGeneration = beginSending()
        let uploadID = beginUploadProgress()
        defer { endSending(sendGeneration); finishUploadProgress(uploadID) }
        let targetCategoryId = targetCategory
        var lastSentID: String?
        var sentCount = 0
        var firstError: Error?
        var wasBlocked = false

        var unavailableCount = 0
        for index in 0..<count {
            guard operationGeneration == syncState.generation,
                  cancellationID == uploadCancellationID, !Task.isCancelled else { return }
            guard let imageData = await loadImage(index) else { unavailableCount += 1; continue }
            guard operationGeneration == syncState.generation,
                  cancellationID == uploadCancellationID else { return }
            do {
                try Task.checkCancellation()
                let message = try await api.sendImageMessage(
                    imageData: imageData,
                    sourceDevice: currentDeviceName(),
                    categoryId: targetCategoryId,
                    isCollected: targetIsCollected, deadline: due,
                    progress: uploadProgressHandler(uploadID, generation: operationGeneration, index: index, count: count)
                )
                guard operationGeneration == syncState.generation, cancellationID == uploadCancellationID else { return }
                messages.append(message)
                lastSentID = message.id
                manualDates[scope] = nil
            unclearedCount = messageIndex.todoCount
                sentCount += 1
                persistMessages()
            } catch APIError.dailyLimitReached(let status) {
                guard operationGeneration == syncState.generation, cancellationID == uploadCancellationID else { return }
                AccessManager.shared.presentUpgrade(using: status)
                wasBlocked = true
                break
            } catch APIError.unauthorized {
                guard operationGeneration == syncState.generation, cancellationID == uploadCancellationID else { return }
                handleError(APIError.unauthorized, contextKey: "sync.error_context.send_image")
                return
            } catch {
                guard operationGeneration == syncState.generation, cancellationID == uploadCancellationID else { return }
                if isCancellationError(error) { return }
                if firstError == nil { firstError = error }
            }
        }

        if let lastSentID { reportSent(lastSentID); lastRefreshDate = Date() }
        if let firstError {
            let key = sentCount == 0 ? "sync.images_send_failed" : "sync.batch_send_partial_failure"
            let format = String(syncaLocalized: String.LocalizationValue(key), bundle: .main)
            errorMessage = sentCount == 0
                ? String(format: format, firstError.localizedDescription)
                : String(format: format, sentCount, count - unavailableCount - sentCount, firstError.localizedDescription)
        } else if wasBlocked && sentCount > 0 {
            errorMessage = String(format: String(syncaLocalized: "sync.images_send_limit", bundle: .main), sentCount, count - unavailableCount - sentCount)
        }
        if sentCount > 0 { AccessManager.shared.refreshAfterMutation() }
    }

    // MARK: - Clear

    @Published private(set) var completionUpdates: Set<String> = []

    func clearMessage(_ id: String) async {
        guard !completionUpdates.contains(id), let current = messages.first(where: { $0.id == id }), current.collectedAt == nil else { return }
        completionUpdates.insert(id)
        defer { completionUpdates.remove(id) }
        let operationGeneration = syncState.generation
        do {
            let updated = try await api.setMessageCompletion(id: id, isCleared: !current.isCleared)
            guard operationGeneration == syncState.generation else { return }
            if let index = messages.firstIndex(where: { $0.id == id }),
               MessageSyncState.acceptingMutation(updated, over: messages[index]) {
                messages[index] = updated
                objectWillChange.send()
                persistMessages()
            }
            unclearedCount = messages.filter { !$0.isCleared && $0.collectedAt == nil && !$0.isDeleted }.count
            #if canImport(UIKit)
            UISelectionFeedbackGenerator().selectionChanged()
            UIAccessibility.post(notification: .announcement, argument: String(syncaLocalized: updated.isCleared ? "message_bubble.completed" : "message_bubble.restored"))
            #endif
        } catch {
            guard operationGeneration == syncState.generation else { return }
            handleError(error, contextKey: "sync.error_context.clear")
        }
    }

    func collectMessage(_ message: SyncaMessage) async {
        let generation = syncState.generation
        do {
            let updated = try await api.collectMessage(id: message.id, expectedUpdatedAt: message.updatedAt)
            guard generation == syncState.generation else { return }
            if let index = messages.firstIndex(where: { $0.id == message.id }),
               MessageSyncState.acceptingMutation(updated, over: messages[index]) {
                messages[index] = updated
                unclearedCount = messageIndex.todoCount
                persistMessages()
            }
            showSuccessFeedback(String(syncaLocalized: "collections.saved"))
            #if canImport(UIKit)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            UIAccessibility.post(notification: .announcement, argument: String(syncaLocalized: "collections.saved"))
            #endif
        } catch {
            guard generation == syncState.generation else { return }
            handleError(error, contextKey: "collections.move")
        }
    }

    func deleteMessage(_ original: SyncaMessage) async {
        guard original.userId == api.currentUserId, !original.updatedAt.isEmpty else { return }
        let id = original.id
        let operationGeneration = syncState.generation
        do {
            try await api.deleteMessage(id: id, expectedUpdatedAt: original.updatedAt)
            guard operationGeneration == syncState.generation else { return }
            messages.removeAll { $0.id == id }
            unclearedCount = messages.filter { !$0.isCleared && $0.collectedAt == nil && !$0.isDeleted }.count
            persistMessages()
        } catch {
            guard operationGeneration == syncState.generation else { return }
            if case APIError.textEditConflict = error {
                _ = await incrementalSync()
                guard operationGeneration == syncState.generation else { return }
                showErrorFeedback(String(syncaLocalized: "markdown.task_conflict"))
            } else {
                handleError(error, contextKey: "sync.error_context.delete")
            }
        }
    }

    func updateMessageText(_ original: SyncaMessage, textContent: String) async throws {
        let operationGeneration = syncState.generation
        guard original.canEditText else { throw APIError.textEditUnavailable }
        // An editor may outlive a category write or a poll. Rebase only unchanged
        // text onto an actual server revision; a failed read leaves its draft intact.
        let ticket = syncState.ticket
        let authoritative = try await api.listMessages()
        guard syncState.accepts(ticket) else { throw CancellationError() }
        guard let current = authoritative.first(where: { $0.id == original.id }),
              let revision = MessageSyncState.textEditRevision(original: original, current: current) else {
            throw APIError.textEditConflict
        }
        let updated = try await api.updateMessageText(id: original.id, textContent: textContent, expectedUpdatedAt: revision)
        guard operationGeneration == syncState.generation else { throw CancellationError() }
        if let index = messages.firstIndex(where: { $0.id == original.id }),
           MessageSyncState.acceptingMutation(updated, over: messages[index]) {
            messages[index] = updated
            persistMessages()
        }
    }

    func updateMessageCategory(_ messageId: String, categoryId: String?) async {
        let operationGeneration = syncState.generation
        do {
            let updated = try await api.updateMessageCategoryAssignment(messageId: messageId, categoryId: categoryId)
            guard operationGeneration == syncState.generation else { return }
            if let index = messages.firstIndex(where: { $0.id == messageId }),
               MessageSyncState.acceptingMutation(updated, over: messages[index]) {
                messages[index] = updated
                persistMessages()
            }
        } catch {
            guard operationGeneration == syncState.generation else { return }
            handleError(error, contextKey: "sync.error_context.send")
        }
    }

    func createCategory(name: String, color: MessageCategoryColor, colorHex: String? = nil) async -> SyncaMessageCategory? {
        let operationGeneration = syncState.generation
        do {
            let category = try await api.createMessageCategory(name: name, color: color, colorHex: colorHex)
            guard operationGeneration == syncState.generation else { return nil }
            categories.append(category)
            categories.sort { lhs, rhs in
                if lhs.isDefault != rhs.isDefault { return lhs.isDefault }
                if lhs.sortOrder != rhs.sortOrder { return lhs.sortOrder < rhs.sortOrder }
                return lhs.createdAt < rhs.createdAt
            }
            persistCategories()
            normalizeCategorySelections()
            return category
        } catch {
            guard operationGeneration == syncState.generation else { return nil }
            handleError(error, contextKey: "sync.error_context.send")
            return nil
        }
    }

    @discardableResult
    func updateCategory(id: String, name: String? = nil, color: MessageCategoryColor? = nil, colorHex: String? = nil) async -> Bool {
        let operationGeneration = syncState.generation
        do {
            let updated = try await api.updateMessageCategory(id: id, name: name, color: color, colorHex: colorHex)
            guard operationGeneration == syncState.generation else { return false }
            if let index = categories.firstIndex(where: { $0.id == id }) {
                categories[index] = updated
                persistCategories()
            }
            // Category writes advance each assigned message independently. Never
            // synthesize those revisions from the category timestamp.
            let ticket = syncState.ticket
            do {
                let authoritative = try await api.listMessages()
                guard syncState.accepts(ticket) else { return operationGeneration == syncState.generation }
                messages = authoritative
                unclearedCount = messages.filter { !$0.isCleared && $0.collectedAt == nil && !$0.isDeleted }.count
                persistMessages()
            } catch {
                guard operationGeneration == syncState.generation else { return false }
                // The category is already committed. Text saves perform their own
                // guarded read and retain the editor draft if recovery is offline.
            }
            return true
        } catch {
            guard operationGeneration == syncState.generation else { return false }
            handleError(error, contextKey: "sync.error_context.send")
            return false
        }
    }

    @discardableResult
    func reorderCategories(ids: [String]) async -> Bool {
        let operationGeneration = syncState.generation
        do {
            try await api.reorderMessageCategories(categoryIds: ids)
            guard operationGeneration == syncState.generation else { return false }
            let orderById = Dictionary(uniqueKeysWithValues: ids.enumerated().map { ($0.element, ($0.offset + 1) * 1000) })
            for index in categories.indices {
                if let sortOrder = orderById[categories[index].id] {
                    categories[index].sortOrder = sortOrder
                }
            }
            categories.sort { lhs, rhs in
                if lhs.isDefault != rhs.isDefault { return lhs.isDefault }
                if lhs.sortOrder != rhs.sortOrder { return lhs.sortOrder < rhs.sortOrder }
                return lhs.createdAt < rhs.createdAt
            }
            persistCategories()
            normalizeCategorySelections()
            return true
        } catch {
            guard operationGeneration == syncState.generation else { return false }
            handleError(error, contextKey: "sync.error_context.send")
            return false
        }
    }

    @discardableResult
    func deleteCategory(id: String) async -> Bool {
        let operationGeneration = syncState.generation
        do {
            try await api.deleteMessageCategory(id: id)
            guard operationGeneration == syncState.generation else { return false }
            categories.removeAll { $0.id == id }
            if let defaultCategory {
                for index in messages.indices where messages[index].categoryId == id {
                    messages[index].categoryId = defaultCategory.id
                    messages[index].categoryName = defaultCategory.name
                    messages[index].categoryColor = defaultCategory.color
                    messages[index].categoryColorHex = defaultCategory.colorHex
                    messages[index].categoryIsDefault = true
                }
            }
            persistCategories()
            normalizeCategorySelections()
            persistMessages()
            return true
        } catch {
            guard operationGeneration == syncState.generation else { return false }
            handleError(error, contextKey: "sync.error_context.delete")
            return false
        }
    }

    func clearCompleted(categoryId: String? = nil) async {
        let operationGeneration = syncState.generation
        do {
            _ = try await api.deleteCompletedMessages(categoryId: categoryId)
            guard operationGeneration == syncState.generation else { return }
            messages.removeAll { message in
                guard message.isCleared && message.collectedAt == nil else { return false }
                guard let categoryId else { return true }
                return message.categoryId == categoryId
            }
            unclearedCount = messages.filter { !$0.isCleared && $0.collectedAt == nil && !$0.isDeleted }.count
            persistMessages()
        } catch {
            guard operationGeneration == syncState.generation else { return }
            handleError(error, contextKey: "sync.error_context.delete")
        }
    }

    func clearCurrentList(categoryId: String? = nil) async {
        let operationGeneration = syncState.generation
        do {
            _ = try await api.clearAllMessages(categoryId: categoryId)
            guard operationGeneration == syncState.generation else { return }
            for index in messages.indices {
                guard !messages[index].isCleared && messages[index].collectedAt == nil else { continue }
                if let categoryId, messages[index].categoryId != categoryId {
                    continue
                }
                messages[index].isCleared = true
                messages[index].updatedAt = Date().ISO8601Format()
            }
            unclearedCount = messages.filter { !$0.isCleared && $0.collectedAt == nil && !$0.isDeleted }.count
            persistMessages()
        } catch {
            guard operationGeneration == syncState.generation else { return }
            handleError(error, contextKey: "sync.error_context.clear")
        }
    }

    // MARK: - Helpers

    func reset() {
        scheduleRequest = UUID()
        queuedRange = nil
        changingSchedule = false
        schedule = nil
        agendaCategory = nil
        textAttempts = TextSendAttempts()
        manualDates.removeAll()
        rebuildAgenda()
        fileUploadTask?.cancel()
        failedFile = nil
        failedFileDeadline = nil
        uploadProgress = nil
        syncState.reset()
        api.cancelPendingRequests()
        messageWriteTask?.cancel()
        categoryWriteTask?.cancel()
        statusResetTask?.cancel()
        isSyncingInternal = false
        isRefreshing = false
        isLoading = false
        activeSendCount = 0
        agendaSentID = nil
        latestAgendaSend = UUID()
        isSending = false
        hasSyncedTimezone = false
        errorMessage = nil
        stopPolling()
        messages = []
        unclearedCount = 0
        hasCompletedInitialLoad = false
        categories = []
        collectionCategoryId = nil
        selectedCategoryId = nil
        selectedCategoryIDsForTiledLayout = []
        lastSyncTimestamp = nil
        confirmedServerState = nil
        sessionExpired = false
        syncStatus = .idle
        syncFailed = false
        lastRefreshDate = nil
        removeCachedMessages()
        removeCachedCategories()
        resumeRefreshWaiters()
    }

    private func waitForCurrentSyncIfNeeded() async {
        guard isSyncingInternal else { return }

        await withCheckedContinuation { continuation in
            refreshWaiters.append(continuation)
        }
    }

    private func resumeRefreshWaiters() {
        let waiters = refreshWaiters
        refreshWaiters.removeAll()
        for waiter in waiters {
            waiter.resume()
        }
    }

    private func reportSyncFailure(manual: Bool = false) {
        let shouldNotify = !syncFailed || manual
        syncFailed = true
        if shouldNotify && !showingScratchpad {
            errorMessage = String(syncaLocalized: "sync.recovery_notice")
        }
    }

    private func clearSyncFailure() {
        syncFailed = false
        if errorMessage == String(syncaLocalized: "sync.recovery_notice") { errorMessage = nil }
    }

    private func handleError(_ error: Error, contextKey: String, silent: Bool = false) {
        let context = String(syncaLocalized: String.LocalizationValue(contextKey), bundle: .main)
        if isCancellationError(error) {
            print("[SyncManager] CANCELLED in \(context): \(error)")
            Task { @MainActor in
                SyncDebugLogger.shared.log("\(context) cancelled and ignored")
            }
            return
        }

        print("[SyncManager] ERROR in \(context): \(error)")

        if case APIError.unauthorized = error {
            sessionExpired = true
            api.clearToken()
            return
        }

        if contextKey == "sync.error_context.sync" { reportSyncFailure() }

        let nsError = error as NSError
        let errorDescription = nsError.localizedDescription
        let errorCode = nsError.code
        let domain = nsError.domain
        
        let fullErrorMsg = String(
            format: String(syncaLocalized: "sync.error_format", bundle: .main),
            context,
            errorDescription,
            errorCode,
            domain
        )
        
        if !silent {
            errorMessage = fullErrorMsg
        }
        
        print("[SyncManager] ERROR in \(context): \(fullErrorMsg)")
        if let underlyingError = nsError.userInfo[NSUnderlyingErrorKey] as? NSError {
            print("[SyncManager] Underlying error: \(underlyingError)")
        }
    }

    private func isCancellationError(_ error: Error) -> Bool {
        if error is CancellationError {
            return true
        }

        let nsError = error as NSError
        return nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled
    }

    private func currentDeviceName() -> String {
        DeviceInfo.displayModelName
    }

    func messages(for categoryId: String?) -> [SyncaMessage] {
        guard let categoryId, categoryId != allCategoryPseudoId else { return messageIndex.ordered }
        return messageIndex.byCategory[categoryId, default: []]
    }

    func selectLibraryCategory(_ categoryId: String?) {
        collectionCategoryId = categoryId
        SettingsManager.shared.setSelectedLibraryCategoryId(categoryId, for: api.currentUserId)
    }

    func selectCategory(_ categoryId: String?) {
        selectedCategoryId = categoryId ?? allCategoryPseudoId
        SettingsManager.shared.setSelectedMessageCategoryId(selectedCategoryId, for: api.currentUserId)
        normalizeCategorySelections()
    }

    func setDefaultSendCategoryId(_ categoryId: String?) {
        objectWillChange.send()
        SettingsManager.shared.setDefaultSendCategoryId(categoryId, for: api.currentUserId)
    }

    func defaultSendCategoryId() -> String? {
        let stored = SettingsManager.shared.defaultSendCategoryId(for: api.currentUserId)
        if let stored, categories.contains(where: { $0.id == stored }) {
            return stored
        }
        return defaultCategory?.id
    }

    private func resolvedSendCategoryId(explicitCategoryId: String?) -> String? {
        if showingCollections { return explicitCategoryId ?? collectionCategoryId ?? defaultCategory?.id }
        if let explicitCategoryId, explicitCategoryId != allCategoryPseudoId {
            return explicitCategoryId
        }

        if showingAgenda { return agendaCategory ?? defaultSendCategoryId() }
        if selectedCategoryId == allCategoryPseudoId {
            return defaultSendCategoryId()
        }

        return selectedCategoryId ?? defaultCategory?.id
    }

    private func restoreLocalCategorySelections() {
        collectionCategoryId = SettingsManager.shared.selectedLibraryCategoryId(for: api.currentUserId)
        selectedCategoryId = SettingsManager.shared.selectedMessageCategoryId(for: api.currentUserId)
            ?? allCategoryPseudoId
    }

    private func normalizeCategorySelections() {
        if categories.isEmpty {
            selectedCategoryId = allCategoryPseudoId
            selectedCategoryIDsForTiledLayout = []
            return
        }

        let validIds = Set(categories.map(\.id))
        if let agendaCategory, !validIds.contains(agendaCategory) { self.agendaCategory = nil }
        if let collectionCategoryId, !validIds.contains(collectionCategoryId) { selectLibraryCategory(nil) }
        if let selectedCategoryId, selectedCategoryId != allCategoryPseudoId, selectedCategoryId != collectionsPseudoId, selectedCategoryId != scratchpadPseudoId, selectedCategoryId != agendaID, !validIds.contains(selectedCategoryId) {
            self.selectedCategoryId = allCategoryPseudoId
        } else if self.selectedCategoryId == nil {
            restoreLocalCategorySelections()
            if self.selectedCategoryId == nil {
                self.selectedCategoryId = allCategoryPseudoId
            }
        }

        if let storedDefault = SettingsManager.shared.defaultSendCategoryId(for: api.currentUserId), !validIds.contains(storedDefault) {
            SettingsManager.shared.setDefaultSendCategoryId(defaultCategory?.id, for: api.currentUserId)
        } else if SettingsManager.shared.defaultSendCategoryId(for: api.currentUserId) == nil {
            SettingsManager.shared.setDefaultSendCategoryId(defaultCategory?.id, for: api.currentUserId)
        }

        let nonDefaultCategoryIds = categories.filter { !$0.isDefault }.map(\.id)
        if selectedCategoryIDsForTiledLayout.isEmpty {
            selectedCategoryIDsForTiledLayout = nonDefaultCategoryIds
        } else {
            selectedCategoryIDsForTiledLayout = selectedCategoryIDsForTiledLayout.filter { validIds.contains($0) }
        }
    }

    private func persistMessages() {
        guard api.isAuthenticated, let url = messagesCacheURL() else { return }
        messageWriteTask?.cancel()
        storageRevision &+= 1
        let revision = storageRevision
        let snapshot = messages
        let store = snapshotStore
        messageWriteTask = Task {
            try? await Task.sleep(nanoseconds: 150_000_000)
            guard !Task.isCancelled else { return }
            do { try await store.write(snapshot, to: url, revision: revision) }
            catch { print("[cache] Message write failed: \(error)") }
        }
    }

    private func removeCachedMessages() {
        guard let url = messagesCacheURL() else { return }
        storageRevision &+= 1
        let revision = storageRevision
        Task { try? await snapshotStore.remove(url, revision: revision) }
    }

    private func messagesCacheURL() -> URL? {
        guard let userID = api.currentUserId, !userID.isEmpty else { return nil }
        return cacheDirectoryURL.appendingPathComponent("messages-\(userID).json")
    }

    private func persistCategories() {
        guard api.isAuthenticated, let url = categoriesCacheURL() else { return }
        categoryWriteTask?.cancel()
        storageRevision &+= 1
        let revision = storageRevision
        let snapshot = categories
        let store = snapshotStore
        categoryWriteTask = Task {
            try? await Task.sleep(nanoseconds: 150_000_000)
            guard !Task.isCancelled else { return }
            do { try await store.write(snapshot, to: url, revision: revision) }
            catch { print("[cache] Category write failed: \(error)") }
        }
    }

    private func removeCachedCategories() {
        guard let url = categoriesCacheURL() else { return }
        storageRevision &+= 1
        let revision = storageRevision
        Task { try? await snapshotStore.remove(url, revision: revision) }
    }

    private func categoriesCacheURL() -> URL? {
        guard let userID = api.currentUserId, !userID.isEmpty else { return nil }
        return cacheDirectoryURL.appendingPathComponent("categories-\(userID).json")
    }
}
