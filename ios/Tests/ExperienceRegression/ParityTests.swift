import XCTest
import UIKit
final class ParityTests: XCTestCase {
 func launch(_ appearance:String="light", reset:Bool=true, extra:[String]=[]) -> XCUIApplication {
  let app=XCUIApplication(); app.terminate()
  if reset { _ = try? Data(contentsOf:URL(string:"http://127.0.0.1:54671/__qa/reset")!) }
  app.launchArguments=["-AppleLanguages","(zh-Hans)","-appLanguage","zh-Hans","-appAppearance",appearance,"-qa-reset-note"] + extra
  app.launch(); XCTAssertTrue(app.buttons["search-open"].waitForExistence(timeout:15));return app
 }
 func shot(_ name:String) { let a=XCTAttachment(screenshot:XCUIScreen.main.screenshot());a.name=name;a.lifetime = .keepAlways;add(a) }
 func select(_ app:XCUIApplication,_ id:String,_ label:String) {
  if app.buttons["phone-categories"].exists { app.buttons["phone-categories"].tap();app.buttons["drawer-category-"+id].tap() }
  else { app.buttons.matching(NSPredicate(format:"label BEGINSWITH %@",label)).firstMatch.tap() }
 }
 func testNativeNoteSearchAndAppearance() {
  let app=launch()
  shot("ios-record-mixed-light")
  select(app,"__scratchpad__","便笺")
  XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout:15))
  let heading=app.webViews.staticTexts["iOS 便笺验收"]
  XCTAssertTrue(heading.waitForExistence(timeout:12), app.debugDescription)
  XCTAssertEqual(app.segmentedControls.count, 0)
  shot("ios-note-light")
  let editor = app.webViews.textViews.firstMatch
  XCTAssertTrue(editor.waitForExistence(timeout:5), app.debugDescription)
  editor.tap();editor.typeText(" NativeEdit121 ")
  app.buttons["phone-sync"].tap()
  let saved = XCTNSPredicateExpectation(predicate:NSPredicate { _,_ in
   guard let data = try? Data(contentsOf:URL(string:"http://127.0.0.1:54671/__qa/state")!),
         let state = try? JSONSerialization.jsonObject(with:data) as? [String:Any],
         let note = state["note"] as? [String:Any], let text = note["content"] as? String else { return false }
   return text.contains("NativeEdit121")
  },object:nil)
  XCTAssertEqual(XCTWaiter.wait(for:[saved],timeout:10),.completed)
  app.buttons["search-open"].tap()
  let field=app.textFields["search-query"]
  XCTAssertTrue(field.waitForExistence(timeout:5));field.tap();field.typeText("验收")
  let result=app.buttons["search-result-note"]
  XCTAssertTrue(result.waitForExistence(timeout:10),app.debugDescription)
  shot("ios-note-search-results")
  result.tap()
  XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout:5))
  XCTAssertTrue(app.buttons["下一处"].waitForExistence(timeout:5))
  shot("ios-note-search-overlay")
  app.buttons["关闭"].tap()
  select(app,"__all__","全部记录");select(app,"__scratchpad__","便笺")
  XCTAssertFalse(app.buttons["下一处"].exists, "Dismissed note search must not reappear")
  app.terminate()
  let dark=launch("dark", reset:false);select(dark,"__scratchpad__","便笺")
  let reopened=XCTNSPredicateExpectation(predicate:NSPredicate(format:"value CONTAINS 'NativeEdit121'"),object:dark.webViews.textViews.firstMatch)
  XCTAssertEqual(XCTWaiter.wait(for:[reopened],timeout:12),.completed)
  shot("ios-note-dark")
  select(dark,"__collections__","资料库")
  XCTAssertTrue(dark.buttons["collection-category"].waitForExistence(timeout:5))
  XCTAssertFalse(dark.staticTexts.matching(NSPredicate(format:"label CONTAINS '保存到'")).firstMatch.exists)
  shot("ios-library-dark")
 }
 func testStagesMultiplePastedImagesUntilSend() {
  let app=launch()
  let old=UIPasteboard.general.items;defer { UIPasteboard.general.items=old }
  let image=UIGraphicsImageRenderer(size:CGSize(width:100,height:70)).pngData { c in UIColor.systemTeal.setFill();c.fill(CGRect(x:0,y:0,width:100,height:70)) }
  UIPasteboard.general.items=[["public.png":image,"public.utf8-plain-text":"一起粘贴"],["org.webmproject.webp":image]]
  let input=app.textViews["record-composer"];input.tap();input.press(forDuration:1.2)
  let paste=app.menuItems["粘贴"]
  if paste.waitForExistence(timeout:3) { paste.tap() } else { app.buttons["粘贴"].tap() }
  if app.buttons["允许粘贴"].waitForExistence(timeout:2) { app.buttons["允许粘贴"].tap() }
  let staged=app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH 'staged-image-remove-'"))
  let expected=XCTNSPredicateExpectation(predicate:NSPredicate { _,_ in staged.count==2 },object:nil)
  XCTAssertEqual(XCTWaiter.wait(for:[expected],timeout:8),.completed,app.debugDescription)
  XCTAssertTrue((input.value as? String ?? "").contains("一起粘贴"))
  XCTAssertLessThanOrEqual(input.frame.maxY,app.buttons["record-send"].frame.minY + 1)
  let previews=app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH 'staged-image-preview-'"))
  previews.firstMatch.tap()
  let close=app.buttons["image-preview-close"]
  XCTAssertTrue(close.waitForExistence(timeout:4))
  app.swipeLeft()
  XCTAssertTrue(app.staticTexts["2 / 2"].waitForExistence(timeout:3))
  close.tap()
  XCTAssertTrue(previews.firstMatch.waitForExistence(timeout:3))
  XCTAssertEqual(staged.count,2)
  XCTAssertTrue((input.value as? String ?? "").contains("一起粘贴"))
  select(app,"__collections__","资料库")
  XCTAssertEqual(staged.count,0)
  select(app,"__all__","全部记录")
  XCTAssertEqual(staged.count,2)
  input.tap();input.typeText("一次发送两张图片")
  shot("ios-compose-staged-two-images")
  app.buttons["record-send"].tap()
  let sent=XCTNSPredicateExpectation(predicate:NSPredicate { _,_ in staged.count==0 && (input.value as? String ?? "").isEmpty },object:nil)
  XCTAssertEqual(XCTWaiter.wait(for:[sent],timeout:10),.completed)
  shot("ios-compose-sent-one-record")
 }
 func testStagesMultipleFileURLImages() {
  let old=UIPasteboard.general.items;defer { UIPasteboard.general.items=old }
  let app=launch(extra:["-qa-paste-files"])
  let input=app.textViews["record-composer"];input.tap();input.press(forDuration:1.2)
  let paste=app.menuItems["粘贴"]
  if paste.waitForExistence(timeout:3) { paste.tap() } else { app.buttons["粘贴"].tap() }
  if app.buttons["允许粘贴"].waitForExistence(timeout:1) { app.buttons["允许粘贴"].tap() }
  let staged=app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH 'staged-image-remove-'"))
  let expected=XCTNSPredicateExpectation(predicate:NSPredicate { _,_ in staged.count==2 },object:nil)
  XCTAssertEqual(XCTWaiter.wait(for:[expected],timeout:8),.completed,app.debugDescription)
  XCTAssertTrue((input.value as? String ?? "").isEmpty)
 }
 func testImageEditorEmptySaveRequiresConfirmation() {
  let app=launch(extra:["-qa-edit-record"])
  let editor=app.textViews["message-text-editor"]
  XCTAssertTrue(editor.waitForExistence(timeout:8))
  XCTAssertFalse((editor.value as? String ?? "").contains("synca-image:"))
  XCTAssertTrue(app.buttons["record-edit-add"].exists)
  shot("ios-record-editor-images")
  let removes=app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH 'record-edit-remove-'"))
  XCTAssertEqual(removes.count,2)
  removes.firstMatch.tap();removes.firstMatch.tap()
  let text=editor.value as? String ?? ""
  editor.tap();editor.typeText(String(repeating:XCUIKeyboardKey.delete.rawValue,count:text.count+2))
  app.buttons["保存"].tap()
  XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout:5))
  shot("ios-empty-record-delete-confirmation")
  app.alerts.buttons["取消"].tap()
  XCTAssertTrue(editor.exists)
 }
 func testIPadLandscapeAndLargeType() {
  guard UIDevice.current.userInterfaceIdiom == .pad else { return }
  XCUIDevice.shared.orientation = .landscapeLeft
  defer { XCUIDevice.shared.orientation = .portrait }
  let app=launch()
  XCTAssertGreaterThan(app.frame.width,app.frame.height)
  select(app,"__scratchpad__","便笺")
  XCTAssertTrue(app.webViews.staticTexts["iOS 便笺验收"].waitForExistence(timeout:12))
  shot("ipad-note-landscape")
  select(app,"__collections__","资料库")
  XCTAssertTrue(app.buttons["collection-category"].exists)
  shot("ipad-library-landscape")
  app.terminate()
  XCUIDevice.shared.orientation = .portrait
  let large=launch("dark", extra:["-UIPreferredContentSizeCategoryName","UICTContentSizeCategoryAccessibilityXXXL"])
  select(large,"__scratchpad__","便笺")
  XCTAssertTrue(large.webViews.staticTexts["iOS 便笺验收"].waitForExistence(timeout:12))
  XCTAssertTrue(large.buttons["search-open"].isHittable)
  shot("ipad-note-large-type-dark")
 }

}
