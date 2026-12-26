import Foundation
@MainActor final class APIClient {
 static let shared = APIClient()
 static var accountBadgeMode = "all"
 var calls = 0
 var isAuthenticated = false
 var token: String?
 func registerPushToken(token: String, platform: String, apnsEnvironment: String, topic: String?) async throws { calls += 1 }
}
@main struct Tests {
 @MainActor static func main() async throws {
  let defaults = UserDefaults.standard
  let legacyKey = "uploadedPushAuthToken"
  defaults.set("old", forKey: legacyKey)
  let manager = PushTokenManager.shared
  let api = APIClient.shared
  let token = UUID().uuidString
  api.token = token
  api.isAuthenticated = true
  manager.cacheDeviceToken(Data([3, 4]))
  defer {
   manager.clearUploadedSessionMarker()
   defaults.removeObject(forKey:"cachedPushDeviceToken")
   defaults.removeObject(forKey:legacyKey)
  }
  await manager.uploadCachedTokenIfPossible()
  precondition(defaults.object(forKey:legacyKey) == nil, "remove old session marker")
  precondition(!defaults.dictionaryRepresentation().values.contains { ($0 as? String)?.contains(token) == true })
  await manager.uploadCachedTokenIfPossible()
  precondition(api.calls == 1)
  APIClient.accountBadgeMode = "schedule"
  await manager.uploadCachedTokenIfPossible()
  api.token = UUID().uuidString
  await manager.uploadCachedTokenIfPossible()
  manager.cacheDeviceToken(Data([1, 2]))
  await manager.uploadCachedTokenIfPossible()
  precondition(api.calls == 4)
  for environment in ["production", "development"] {
   let data = try PropertyListSerialization.data(fromPropertyList: ["Entitlements": ["aps-environment": environment]], format: .xml, options: 0)
   var profile = Data([0x30,0x82,0xff]); profile.append(data); profile.append(contentsOf:[0xff,0x00])
   precondition(PushTokenManager.environment(in: profile) == (environment == "production" ? "production" : "sandbox"))
  }
  precondition(PushTokenManager.environment(in: Data("malformed".utf8)) == nil)
  let unsupported = try PropertyListSerialization.data(fromPropertyList:["Entitlements":["aps-environment":"unknown"]],format:.xml,options:0)
  precondition(PushTokenManager.environment(in: unsupported) == nil)
  print("PASS provisioned APNs environment, whitespace, malformed profile and unknown value")
 }
}
