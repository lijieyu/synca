from pathlib import Path
import shutil, json, subprocess, sys
root=Path(__file__).resolve().parents[3]; dst=Path(sys.argv[1]).resolve(); src=root/'ios/Synca'
tests=Path(__file__).resolve().parent
integration='--integration' in sys.argv[2:]
compact_assets=[]
shutil.copytree(src,dst,ignore=shutil.ignore_patterns('*.log','xcuserdata','.DS_Store'))
def edit(f,a,b):
 p=dst/f;s=p.read_text();assert a in s,(f,a[:80]);p.write_text(s.replace(a,b))
edit('Shared/App/SyncaApp.swift','    #if os(iOS)\n    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate','    #if os(iOS)\n    // Isolated visual fixture has no APNs registration.')
(dst/'Shared/Core/KeychainHelper.swift').write_text('import Foundation\nenum KeychainHelper { static func load(key: String) -> String? { nil }; static func save(key: String, value: String) {}; static func delete(key: String) {} }')
edit('Shared/Core/APIClient.swift','self.token = KeychainHelper.load(key: "authToken")','self.token = "visual-fixture"')
edit('Shared/Core/APIClient.swift','self.currentUserId = UserDefaults.standard.string(forKey: currentUserIdKey)','self.currentUserId = "visual-fixture"')
edit('Shared/Core/APIClient.swift','self.currentUserEmail = UserDefaults.standard.string(forKey: currentUserEmailKey)','self.currentUserEmail = "alex@example.com"')
edit('Shared/Core/APIClient.swift','self.baseURL = (Bundle.main.object(forInfoDictionaryKey: "APIBaseURL") as? String) ?? "http://127.0.0.1:3000"','self.baseURL = "http://127.0.0.1:54671"')
edit('Shared/Core/PurchaseManager.swift','updatesTask = observeTransactionUpdates()','// No StoreKit observation in visual fixture')
edit('Shared/Core/PurchaseManager.swift','func loadProducts() async {','func loadProducts() async { if ProcessInfo.processInfo.arguments.contains("-qa-products-unavailable") { return };')
edit('Shared/Core/AccessManager.swift','func refresh() async -> Bool {','func refresh() async -> Bool { return true;')
edit('Shared/Core/AccessManager.swift','private init() {}','private init() { status = AccessStatus(storage: StorageAllowance(usedBytes: 25165824, limitBytes: 104857600, imageLimitBytes: 52428800, fileLimitBytes: 209715200, retentionDays: 3, canUploadFiles: false), plan: "free", isUnlimited: false, isTrial: false, unlimitedSource: nil, trialEndsAt: nil, daysLeft: nil, todayUsed: 7, todayLimit: 20, dailyResetAt: "2026-11-25T00:00:00Z", purchaseDate: nil, subscriptionExpiresAt: nil, storeProductId: nil, lifetimeUpgradeOffer: nil) }')
now='2026-11-24T05:30:00.000Z'
cats=[dict(id=str(i),userId='visual-fixture',name=n,color=c,isDefault=i==0,sortOrder=i,createdAt=now,updatedAt=now) for i,(n,c) in enumerate([('默认','slate'),('工作','sky'),('生活','mint'),('灵感','violet')])]
msgs=[dict(id=str(i),userId='visual-fixture',type='text',textContent=t,categoryId=str(c),categoryName=cats[c]['name'],categoryColor=cats[c]['color'],categoryIsDefault=c==0,isCleared=False,isDeleted=False,sourceDevice='iPhone',createdAt=now,updatedAt=now) for i,(t,c) in enumerate([('把零散的想法，留在一个地方。\nhttps://example.com',0),('周末去看新展览，记得提前预约。',2),('下一版：让记录和整理，都更轻松。',3)])]
# Optional image-heavy feed uses only deterministic loopback attachments.
if '--images' in sys.argv[2:]:
 msgs=[dict(id=str(i),userId='visual-fixture',type='image',imageUrl='http://127.0.0.1:54671/image/'+str(i)+'.png',categoryId='1',categoryName='工作',categoryColor='sky',categoryIsDefault=False,isCleared=False,isDeleted=False,sourceDevice='iPhone',createdAt=now,updatedAt=now) for i in range(6)]
if '--drawer' in sys.argv[2:]:
 # Same-timestamp records sort by string ID. Keep 49 last for the edge-drag check.
 msgs=[dict(msgs[0], id=f'{i:02d}', textContent=f'Gesture record {i:02d}\nA stable record for verifying horizontal and vertical movement.', categoryId='0') for i in range(50)]
if '--parity' in sys.argv[2:]:
 asset_ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222']
 assets=[dict(msgs[0],id=id,type='image',textContent=None,imageUrl=f'http://127.0.0.1:54671/image/{i}.png',isFixtureAsset=True) for i,id in enumerate(asset_ids)]
 msgs=[dict(msgs[0],id='mixed-record',textContent='图文验收：图片应完整显示，可以逐张预览。\n\n'+' '.join('![](synca-image:'+id+')' for id in asset_ids),composedImageIds=asset_ids),dict(msgs[0],id='library-record',textContent='长期保留的资料，不计入待办。',collectedAt=now)]
if '--compact-images' in sys.argv[2:]:
 compact_ids=['cccccccc-0000-4000-8000-00000000000'+str(i) for i in range(3)]
 compact_assets=[dict(msgs[0],id=id,type='image',textContent=None,imageUrl=f'http://127.0.0.1:54671/image/compact-{i}.png',isFixtureAsset=True,isFixtureCompact=True) for i,id in enumerate(compact_ids)]
 compact_msgs=[dict(msgs[0],id='compact-images',textContent='hi\n\n'+' '.join('![](synca-image:'+id+')' for id in compact_ids),composedImageIds=compact_ids,collectedAt=now)]
if '--library-counts' in sys.argv[2:]:
 msgs += [dict(msgs[0], id='saved-'+str(i), textContent='资料库计数验收 '+str(i+1), categoryId='1' if i else '0', categoryName=cats[1 if i else 0]['name'], categoryColor=cats[1 if i else 0]['color'], categoryIsDefault=not bool(i), collectedAt=now, isCleared=i==1) for i in range(13)]
if '--menu-polish' in sys.argv[2:]:
 cats += [dict(cats[2],id=str(i),name=name,color=color) for i,(name,color) in enumerate([('久念','rose'),('小店','mint'),('TinyWorks','amber')],start=len(cats))]
 next(m for m in msgs if m['id']=='saved-9')['textContent']='## 项目配置\n\n行内示例：`demo-value`，保持清晰可读。\n\n```text\nSYNCA_ENV=demo\nSYNC_INTERVAL=60\n```\n\n| 项目 | 状态 |\n| --- | --- |\n| 多端同步 | 已启用 |\n| 本地缓存 | 已启用 |'
seed='private init() { categories = try! JSONDecoder().decode([SyncaMessageCategory].self, from: Data(#"'+json.dumps(cats,ensure_ascii=False)+'"#.utf8)); messages = try! JSONDecoder().decode([SyncaMessage].self, from: Data(#"'+json.dumps(msgs,ensure_ascii=False).replace('#',r'\u0023')+'"#.utf8)); hasCompletedInitialLoad = true; unclearedCount = '+str(len(msgs))+'; selectedCategoryId = "__all__" }'
if '--library-counts' in sys.argv[2:]:
 completed = [dict(msgs[i % 3], id='done-'+str(i), textContent='已完成 '+str(i)+'。'+'任务详情。'*(i%8), isCleared=True) for i in range(60)]
 pending = [dict(msgs[i % 3], id=f'pending-{i:02}', textContent='剩余待办 '+str(i)+'。'+'列表换行。'*(i%7)) for i in range(24)]
 seed=seed[:-1]+'''
 if ProcessInfo.processInfo.arguments.contains("-qa-bulk-clear") {
     messages += try! JSONDecoder().decode([SyncaMessage].self, from: Data(#"'''+json.dumps(completed,ensure_ascii=False)+'''"#.utf8))
     if ProcessInfo.processInfo.arguments.contains("-qa-many-pending") {
         messages += try! JSONDecoder().decode([SyncaMessage].self, from: Data(#"'''+json.dumps(pending,ensure_ascii=False)+'''"#.utf8))
     }
     unclearedCount = messages.filter { !$0.isCleared && $0.collectedAt == nil }.count
 } }'''
 signature='func deleteCompletedMessages(categoryId: String? = nil) async throws -> Int {'
 edit('Shared/Core/APIClient.swift',signature,signature+'''
        if ProcessInfo.processInfo.arguments.contains("-qa-bulk-clear") {
            if ProcessInfo.processInfo.arguments.contains("-qa-fail") { throw URLError(.notConnectedToInternet) }
            if ProcessInfo.processInfo.arguments.contains("-qa-delay") { try await Task.sleep(nanoseconds: 5_000_000_000) }
            return categoryId == nil ? 60 : 20
        }''')
if '--compact-images' in sys.argv[2:]:
 seed=seed[:-1]+'; if ProcessInfo.processInfo.arguments.contains("-qa-compact-images") { messages = try! JSONDecoder().decode([SyncaMessage].self, from: Data(#"'+json.dumps(compact_msgs,ensure_ascii=False)+'"#.utf8)); unclearedCount = 0; selectedCategoryId = "__collections__" } }'
if '--feed-layout' in sys.argv[2:]:
 long_msgs=[dict(msgs[0], id=f'{i:02d}', textContent=f'Layout record {i:02d}\nKeep the existing latest-record behavior for a long feed.', categoryId='0') for i in range(50)]
 seed=seed[:-1]+'; if ProcessInfo.processInfo.arguments.contains("-qa-long-feed") { messages = try! JSONDecoder().decode([SyncaMessage].self, from: Data(#"'+json.dumps(long_msgs,ensure_ascii=False)+'"#.utf8)); unclearedCount = 50 } }'
if '--feed-layout' in sys.argv[2:]:
 library_msgs=[dict(msgs[0], id=f'{i:02d}', textContent=f'Library record {i:02d}', categoryId='0', collectedAt=f'2026-11-24T05:{i:02d}:00.000Z') for i in range(50)]
 seed=seed[:-1]+'; if ProcessInfo.processInfo.arguments.contains("-qa-library-feed") { messages = try! JSONDecoder().decode([SyncaMessage].self, from: Data(#"'+json.dumps(library_msgs,ensure_ascii=False)+'"#.utf8)); unclearedCount = 0 } }'
if '--drawer' in sys.argv[2:]:
 extra_cats=[dict(cats[1],id=str(i),name=f'项目 {i}',sortOrder=i) for i in range(len(cats),30)]
 seed=seed[:-1]+'; if ProcessInfo.processInfo.arguments.contains("-qa-many-categories") { categories += try! JSONDecoder().decode([SyncaMessageCategory].self, from: Data(#"'+json.dumps(extra_cats,ensure_ascii=False)+'"#.utf8)) } }'
seed=seed[:-1]+'; if ProcessInfo.processInfo.arguments.contains("-qa-long-category") { categories[1].name = "A long category name for project planning" } }'
edit('Shared/Core/SyncManager.swift','private init() {}',seed)
edit('Shared/Core/SyncManager.swift','func fullSync(manual: Bool = false, showSuccessStatus: Bool = true) async -> Bool {','func fullSync(manual: Bool = false, showSuccessStatus: Bool = true) async -> Bool { return true;')
edit('Shared/Core/SyncManager.swift','func startPolling() {','func startPolling() { return;')
# Every HTTP path, including AI, points only at a loopback test service.
for p in dst.rglob('*.swift'):
 s=p.read_text().replace('https://synca.haerth.cn','http://127.0.0.1:54671');p.write_text(s)
p=dst/'project.yml';s=p.read_text().replace('org.haerth.synca','org.haerth.synca.iospolishqa');s=s.replace('schemes:\n','  PolishUITests:\n    type: bundle.ui-testing\n    platform: iOS\n    sources: [UITests]\n    dependencies:\n      - target: Synca\n    settings:\n      base:\n        TEST_TARGET_NAME: Synca\n        GENERATE_INFOPLIST_FILE: YES\nschemes:\n');s=s.replace('    test:\n      config: Production','    test:\n      config: Production\n      targets: [PolishUITests]',1);p.write_text(s)
(dst/'UITests').mkdir();shutil.copy(tests/'PolishTests.swift',dst/'UITests/PolishTests.swift')
shutil.copy(tests/'UpgradePreview.storekit',dst/'UITests/UpgradePreview.storekit')
shutil.copy(tests/'IOSAcceptancePolishTests.swift',dst/'UITests/IOSAcceptancePolishTests.swift')
if '--library-counts' in sys.argv[2:]:
 shutil.copy(tests/'LibraryCountsTests.swift',dst/'UITests/LibraryCountsTests.swift')
if '--library-actions' in sys.argv[2:]:
 shutil.copy(tests/'LibraryActionTests.swift',dst/'UITests/LibraryActionTests.swift')
if '--compact-images' in sys.argv[2:]:
 shutil.copy(tests/'CompactImageTests.swift',dst/'UITests/CompactImageTests.swift')
 edit('Shared/Views/MarkdownDocumentView.swift',
      '.accessibilityLabel(Text("scratch.image")).accessibilityValue',
      '.accessibilityIdentifier("qa-record-image-" + String(starts[row] + column)).accessibilityLabel(Text("scratch.image")).accessibilityValue')
if integration:
 for name in ['SyncManager.swift','AccessManager.swift']: shutil.copy(src/'Shared/Core'/name,dst/'Shared/Core'/name)
 (dst/'Shared/App/SyncaApp.swift').write_text('import SwiftUI\n@main struct SyncaApp: App { var body: some Scene { WindowGroup { Text("Isolated sync verification") } } }')
 shutil.rmtree(dst/'UITests'); (dst/'IntegrationTests').mkdir()
 shutil.copy(tests/'SyncIntegrationTests.swift',dst/'IntegrationTests/SyncIntegrationTests.swift')
 shutil.copy(tests/'EmailAuthTests.swift',dst/'IntegrationTests/EmailAuthTests.swift')
 # Force a session switch during the StoreKit await, without adding test hooks to product code.
 edit('Shared/Core/PurchaseManager.swift','await Transaction.latest(for: productID)','await PurchaseSessionFixture.latest(for: productID)')
 (dst/'Shared/Core/PurchaseSessionFixture.swift').write_text('import StoreKit\n@MainActor enum PurchaseSessionFixture { static var switchSession = false; static func latest(for productID: String) async -> VerificationResult<Transaction>? { if switchSession { switchSession = false; APIClient.shared.setToken("next-session", userId: "next-user") }; return nil } }')
 p=dst/'project.yml';s=p.read_text().replace('PolishUITests','SyncIntegrationTests').replace('type: bundle.ui-testing','type: bundle.unit-test').replace('sources: [UITests]','sources: [IntegrationTests]').replace('TEST_TARGET_NAME: Synca','SWIFT_VERSION: 5.0');p.write_text(s)
else:
 # Permit only the loopback fixture origin, never a real account or external HTTP.
 edit('Shared/Core/EmbeddedAISession.swift','url.scheme?.lowercased() == "https"','url.scheme?.lowercased() == "http"')
 edit('Shared/Core/EmbeddedAISession.swift','url.host?.lowercased() == "synca.haerth.cn"','url.host?.lowercased() == "127.0.0.1"')
 edit('Shared/Core/EmbeddedAISession.swift','(url.port == nil || url.port == 443)','url.port == 54671')
 edit('Shared/Views/AIConnectionView.swift','if scheme == "https", url.user == nil','if scheme == "http", url.host == "127.0.0.1", url.port == 54671, url.user == nil')
if '--email' in sys.argv[2:]:
 edit('Shared/Core/APIClient.swift','self.token = "visual-fixture"','self.token = ProcessInfo.processInfo.arguments.contains("-qa-signed-out") ? nil : "visual-fixture"')
 shutil.copy(tests/'EmailUITests.swift',dst/'UITests/EmailUITests.swift')
if '--drawer' in sys.argv[2:]:
 shutil.copy(tests/'DrawerGestureTests.swift',dst/'UITests/DrawerGestureTests.swift')
 # Sample the drawer's last positive offset, before the release animation resets it to zero.
 edit('Shared/Views/MessageListView.swift', '@Published var translation: CGFloat = 0',
      'var qaTravel: CGFloat = 0\n    @Published var translation: CGFloat = 0 { didSet { if translation > 0 { qaTravel = translation } } }')
 edit('Shared/Views/MessageListView.swift', 'content.disabled(motion.suppressesActions).offset(x: offset)',
      'content.disabled(motion.suppressesActions).offset(x: offset)\n'
      '            if open && ProcessInfo.processInfo.arguments.contains("-qa-drawer-travel") {\n'
      '                Text(String(Double(motion.qaTravel))).accessibilityIdentifier("qa-drawer-travel").allowsHitTesting(false)\n'
      '            }')
if '--appearance' in sys.argv[2:]:
 shutil.copy(tests/'AppearanceTests.swift',dst/'UITests/AppearanceTests.swift')
 edit('Shared/App/SyncaApp.swift', 'RootView()', 'RootView().overlay(alignment: .bottomTrailing) { AppearanceProbe(identifier: "qa-root-scheme") }')
 edit('Shared/Views/AppSettingsView.swift',
      'ForEach(AppAppearance.allCases) { item in Text(LocalizedStringKey(item.labelKey)).tag(item) }\n                    }',
      'ForEach(AppAppearance.allCases) { item in Text(LocalizedStringKey(item.labelKey)).tag(item) }\n                    }.accessibilityIdentifier("qa-appearance-picker")')
 edit('Shared/Views/AppSettingsView.swift',
      '.tint(.primary)\n        .sheet(isPresented: $feedbackPresented)',
      '.overlay(alignment: .bottomTrailing) { AppearanceProbe(identifier: "qa-settings-scheme") }\n        .tint(.primary)\n        .sheet(isPresented: $feedbackPresented)')
 with (dst/'Shared/Core/SettingsManager.swift').open('a') as f:
  f.write('\nstruct AppearanceProbe: View { @Environment(\\.colorScheme) private var scheme; let identifier: String; var body: some View { Text(scheme == .dark ? "dark" : "light").font(.system(size: 8)).accessibilityIdentifier(identifier).allowsHitTesting(false) } }\n')
if any(flag in sys.argv[2:] for flag in ('--drawer', '--feed-layout', '--library-counts', '--library-actions')):
 # Stable row geometry is exposed only in the isolated test copy.
 edit('Shared/Views/MessageListView.swift',
      'onCompletion: { completePreservingViewport(message, proxy: proxy) })',
      'onCompletion: { completePreservingViewport(message, proxy: proxy) }).accessibilityElement(children: .contain).accessibilityIdentifier("qa-record-" + message.id)')
if '--feed-layout' in sys.argv[2:]:
 shutil.copy(tests/'FeedLayoutTests.swift',dst/'UITests/FeedLayoutTests.swift')
 edit('Shared/Views/MessageListView.swift', '.accessibilityIdentifier("record-feed")', '.accessibilityIdentifier("record-feed")\n                .accessibilityValue(ProcessInfo.processInfo.arguments.contains("-qa-library-feed") ? String(viewportInteractionRevision) : "")')
 edit('Shared/Views/MessageListView.swift', 'struct MessageListView: View {', 'struct MessageListView: View {\n    @State private var qaLateHeight: CGFloat = 0')
 edit('Shared/Views/MessageListView.swift', '                        Color.clear\n                            .frame(height: 1)', '                        if ProcessInfo.processInfo.arguments.contains("-qa-late-layout") {\n                            Color.clear.frame(height: qaLateHeight).onAppear {\n                                DispatchQueue.main.asyncAfter(deadline: .now() + 4) { qaLateHeight = 600 }\n                            }\n                            Text("End of feed").font(.system(size: 2)).accessibilityIdentifier("qa-feed-end")\n                        }\n                        Color.clear\n                            .frame(height: 1)')

if '--parity' in sys.argv[2:]:
 shutil.copy(tests/'ParityTests.swift',dst/'UITests/ParityTests.swift')
 edit('Shared/Core/APIClient.swift','import Foundation','import Foundation\nimport UIKit')
 edit('Shared/Core/APIClient.swift','self.token = "visual-fixture"','''self.token = "visual-fixture"
        if ProcessInfo.processInfo.arguments.contains("-qa-paste-files") {
            let data = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOz8AAAAASUVORK5CYII=")!
            let urls = (0..<2).map { FileManager.default.temporaryDirectory.appendingPathComponent("qa-paste-\($0).png") }
            for url in urls { try! data.write(to: url) }
            UIPasteboard.general.items = urls.map { ["public.file-url": $0.dataRepresentation] }
        }''')
 edit('Shared/Views/MessageListView.swift', '        workspaceNavigation\n', '        workspaceNavigation\n        .onAppear { if ProcessInfo.processInfo.arguments.contains("-qa-edit-record") { editingMessage = syncManager.messages.first { $0.id == "mixed-record" } } }\n')
 # Isolated fixture only: clear its own note draft before the real store initializes.
 edit('Shared/Core/ScratchpadStore.swift', '        do {\n            try FileManager.default.createDirectory', '        if ProcessInfo.processInfo.arguments.contains("-qa-reset-note") { try? FileManager.default.removeItem(at: file) }\n        do {\n            try FileManager.default.createDirectory')
 (dst/'fixture-records.json').write_text(json.dumps(msgs+assets+compact_assets,ensure_ascii=False))
else:
 (dst/'fixture-records.json').write_text(json.dumps(msgs+compact_assets,ensure_ascii=False))
subprocess.run(['xcodegen','generate'],cwd=dst,check=True)
