import Foundation

@MainActor
final class AccessManager: ObservableObject {
    static let shared = AccessManager()

    @Published var status: AccessStatus?
    @Published var isLoading = false
    @Published var showAccessCenter = false
    @Published var shouldHighlightUpgrade = false

    private var refreshID = UUID()

    private init() {}

    private var pendingRefresh: Task<Void, Never>?

    // Quota is ancillary to an acknowledged send or a successful records sync.
    func refreshAfterMutation() {
        pendingRefresh?.cancel()
        pendingRefresh = Task {
            guard !Task.isCancelled else { return }
            _ = await refresh()
        }
    }

    @discardableResult
    func refresh() async -> Bool {
        guard APIClient.shared.isAuthenticated else {
            clear()
            return false
        }

        let requestID = UUID()
        refreshID = requestID
        isLoading = true
        defer { if refreshID == requestID { isLoading = false } }

        do {
            let result = try await APIClient.shared.getAccessStatus()
            guard refreshID == requestID, APIClient.shared.isAuthenticated else { return false }
            status = result
            return true
        } catch {
            print("[access] refresh failed: \(error)")
            return false
        }
    }

    func apply(_ newStatus: AccessStatus) {
        pendingRefresh?.cancel()
        refreshID = UUID()
        isLoading = false
        status = newStatus
    }

    func presentUpgrade(using newStatus: AccessStatus?) {
        if let newStatus {
            status = newStatus
        }
        shouldHighlightUpgrade = true
        showAccessCenter = true
    }

    func clear() {
        pendingRefresh?.cancel()
        refreshID = UUID()
        status = nil
        isLoading = false
        showAccessCenter = false
        shouldHighlightUpgrade = false
    }

    func clearUpgradeHighlight() {
        shouldHighlightUpgrade = false
    }
}
