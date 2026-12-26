import Foundation
import CryptoKit

@MainActor
enum KeychainHelper {
    static var values: [String:String] = [:]
    static func save(key: String, value: String) { values[key] = value }
    static func load(key: String) -> String? { values[key] }
    static func delete(key: String) { values.removeValue(forKey: key) }
}

@main struct SessionRevocationTests {
    @MainActor static func main() async {
        let base = "https://fixture.invalid"
        let token = UUID().uuidString
        let expected = SHA256.hash(data: Data("synca-logout-v1:\(token)".utf8)).map { String(format: "%02x", $0) }.joined()
        let offline = SessionRevocations(baseURL: base)
        offline.enqueue(token)
        offline.enqueue(token)
        precondition(KeychainHelper.values.count == 1)
        precondition(!KeychainHelper.values.description.contains(token))
        await offline.flush { request in
            precondition(request.url?.absoluteString == base + "/me/logout")
            precondition(request.httpMethod == "POST")
            precondition(request.value(forHTTPHeaderField: "Authorization") == "Logout " + expected)
            return false
        }
        let reopened = SessionRevocations(baseURL: base)
        var calls = 0
        await reopened.flush { _ in
            calls += 1
            await reopened.flush { _ in preconditionFailure("duplicate delivery") }
            reopened.enqueue("next")
            return true
        }
        precondition(calls == 1 && !KeychainHelper.values.isEmpty)
        await reopened.flush { _ in calls += 1; return true }
        precondition(calls == 2 && KeychainHelper.values.isEmpty)
        print("PASS offline logout proof, restart, overlapping attempts and account switch")
    }
}
