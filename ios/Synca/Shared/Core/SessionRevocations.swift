import Foundation
import CryptoKit

/// Only logout proofs survive an offline sign-out. Authenticated requests and their
/// cancellation belong to APIClient, so a new sign-in can't cancel a pending logout.
@MainActor
final class SessionRevocations {
    private let key: String
    private let baseURL: String
    private var inFlight = Set<String>()
    private var pending: [String: TimeInterval] = [:]
    private let lifetime: TimeInterval = 365 * 86400

    init(baseURL: String) {
        self.baseURL = baseURL
        self.key = "synca.pendingLogout.v1." + baseURL
        if let saved = KeychainHelper.load(key: key),
           let decoded = try? JSONDecoder().decode([String: TimeInterval].self, from: Data(saved.utf8)) {
            pending = decoded
        }
    }

    private func persist() {
        if pending.isEmpty { KeychainHelper.delete(key: key) }
        else if let data = try? JSONEncoder().encode(pending) {
            KeychainHelper.save(key: key, value: String(decoding: data, as: UTF8.self))
        }
    }

    func enqueue(_ token: String) {
        let proof = SHA256.hash(data: Data("synca-logout-v1:\(token)".utf8)).map { String(format: "%02x", $0) }.joined()
        pending[proof] = Date().timeIntervalSince1970 + lifetime
        persist()
    }

    func flush(using send: (URLRequest) async -> Bool) async {
        guard let url = URL(string: baseURL + "/me/logout") else { return }
        for (proof, expires) in pending {
            guard inFlight.insert(proof).inserted else { continue }
            defer { inFlight.remove(proof) }
            if expires > Date().timeIntervalSince1970 {
                var request = URLRequest(url: url)
                request.httpMethod = "POST"
                request.setValue("Logout " + proof, forHTTPHeaderField: "Authorization")
                guard await send(request) else { continue }
            }
            pending.removeValue(forKey: proof)
            persist()
        }
    }

    func retry() {
        guard !pending.isEmpty else { return }
        Task {
            await flush { request in
                await withCheckedContinuation { continuation in
                    Self.session.dataTask(with: request) { _, response, error in
                        continuation.resume(returning: error == nil && (response as? HTTPURLResponse)?.statusCode == 204)
                    }.resume()
                }
            }
        }
    }

    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.waitsForConnectivity = true
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 120
        return URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
    }()

    private final class NoRedirect: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }
}
