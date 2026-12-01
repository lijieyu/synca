import XCTest

@MainActor final class IOSAcceptancePolishTests: XCTestCase {
 func launch(_ theme: String = "light", library: Bool = false) -> XCUIApplication {
  let app = XCUIApplication()
  _ = try? Data(contentsOf: URL(string: "http://127.0.0.1:54671/__qa/reset")!)
  app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-appAppearance", theme, "-qa-reset-note"]
  if library { app.launchArguments += ["-qa-library-feed"] }
  app.launch(); XCTAssertTrue(app.buttons["phone-categories"].waitForExistence(timeout: 15)); return app
 }
 func select(_ app: XCUIApplication, _ id: String) {
  app.buttons["phone-categories"].tap(); app.buttons["drawer-category-" + id].tap()
  XCTAssertTrue(settled(app.buttons["drawer-settings"], hittable: false))
  // Accessibility can update before the spring finishes drawing its last frames.
  RunLoop.current.run(until: Date().addingTimeInterval(0.35))
 }
 func edgeOpen(_ app: XCUIApplication) {
  app.coordinate(withNormalizedOffset: CGVector(dx: 0.015, dy: 0.55)).press(forDuration: 0.05,
   thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.54)), withVelocity: .slow, thenHoldForDuration: 0.2)
 }
 func settled(_ element: XCUIElement, hittable: Bool = true) -> Bool {
  let expectation = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hittable == %@", NSNumber(value: hittable)), object: element)
  return XCTWaiter.wait(for: [expectation], timeout: 3) == .completed
 }
 func shot(_ name: String) { let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a) }
 func testNoteEdgeDrawerAndHeader() {
  let app = launch(); select(app, "__scratchpad__")
  XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 12))
  XCTAssertTrue(app.webViews.staticTexts["iOS 便笺验收"].waitForExistence(timeout: 12))
  edgeOpen(app)
  XCTAssertTrue(settled(app.buttons["drawer-settings"]), "Note must support the same left-edge drawer gesture as records")
  // Title origins are reviewed in the full screenshot: SwiftUI merges single-title button AX frames.
  shot("note-edge-drawer")
  app.coordinate(withNormalizedOffset: CGVector(dx: 0.96, dy: 0.5)).tap()
  XCTAssertTrue(settled(app.buttons["drawer-settings"], hittable: false))
  let image = app.buttons["note-add-image"]
  XCTAssertTrue(image.exists)
  let search = app.buttons["search-open"], refresh = app.buttons["phone-sync"]
  XCTAssertGreaterThan(image.frame.midX, app.frame.midX)
  XCTAssertLessThan(image.frame.maxX, search.frame.midX)
  XCTAssertLessThan(search.frame.maxX, refresh.frame.midX)
  XCTAssertLessThanOrEqual(search.frame.minX - image.frame.maxX, 16.5)
  XCTAssertFalse(app.staticTexts["scratch-save-status"].exists)
  XCTAssertTrue(app.buttons["phone-categories"].staticTexts["便笺"].exists)
  shot("note-header-light")
  app.terminate()
  let dark = launch("dark"); select(dark, "__scratchpad__")
  XCTAssertTrue(dark.webViews.staticTexts["iOS 便笺验收"].waitForExistence(timeout: 12)); shot("note-header-dark")
  let editor = dark.webViews.textViews.firstMatch
  dark.webViews.staticTexts["iOS 便笺验收"].tap(); editor.typeText(" GestureOK ")
  dark.buttons["phone-sync"].tap()
  let saved = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
   guard let data = try? Data(contentsOf: URL(string: "http://127.0.0.1:54671/__qa/state")!),
         let state = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
         let note = state["note"] as? [String: Any], let text = note["content"] as? String else { return false }
   return text.contains("GestureOK")
  }, object: nil)
  XCTAssertEqual(XCTWaiter.wait(for: [saved], timeout: 10), .completed, "Note must remain editable and save after using the drawer")
 }
 func testLibraryDrawerAndCategoryMenu() {
  let app = launch("light", library: true); select(app, "__collections__")
  XCTAssertTrue(app.buttons["collection-category"].waitForExistence(timeout: 8))
  let feed = app.scrollViews["record-feed"]
  let initialRevision = feed.value as? String
  XCTAssertNotNil(initialRevision)
  for _ in 0..<3 {
   edgeOpen(app); XCTAssertTrue(settled(app.buttons["drawer-settings"]))
   app.coordinate(withNormalizedOffset: CGVector(dx: 0.96, dy: 0.55)).press(forDuration: 0.05,
    thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.54)), withVelocity: .slow, thenHoldForDuration: 0.2)
   XCTAssertTrue(settled(app.buttons["drawer-settings"], hittable: false))
   XCTAssertEqual(feed.value as? String, initialRevision, "Opening the sidebar must not register as a feed drag")
  }
  let sidebar = app.buttons["phone-categories"], category = app.buttons["collection-category"]
  XCTAssertLessThan(sidebar.frame.width, 70, "Library sidebar icon must not reserve the former 154 pt title width")
  XCTAssertLessThan(category.frame.minX - sidebar.frame.maxX, 24)
  shot("library-header-light")
  category.tap(); shot("library-category-menu-light")
  app.terminate()
  let dark = launch("dark", library: true); select(dark, "__collections__")
  dark.buttons["collection-category"].tap(); shot("library-category-menu-dark")
 }
 func testOtherHeaderLayouts() {
  let app = launch()
  let allTitle = app.buttons["phone-categories"].staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "全部")).firstMatch
  XCTAssertTrue(allTitle.exists); XCTAssertGreaterThan(allTitle.frame.width, 20)
  let titleX = allTitle.frame.minX
  shot("header-all-light")
  select(app, "1"); shot("header-category-light")
  select(app, "__collections__"); shot("header-library-light")
  let sidebar = app.buttons["phone-categories"], category = app.buttons["collection-category"]
  XCTAssertEqual(category.frame.minX, titleX, accuracy: 2, "Library and All titles share one start position")
  app.buttons["phone-categories"].tap(); shot("sidebar-library-icon-light")
  app.terminate()
  let large = XCUIApplication()
  large.launchArguments = ["-AppleLanguages", "(en)", "-appLanguage", "en", "-appAppearance", "dark",
   "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryXXXL", "-qa-long-category"]
  large.launch(); XCTAssertTrue(large.buttons["phone-categories"].waitForExistence(timeout: 12))
  select(large, "1"); shot("header-long-category-large-dark")
  XCTAssertTrue(large.buttons["search-open"].isHittable)
  XCTAssertTrue(large.buttons["phone-sync"].isHittable)
  select(large, "__collections__")
  large.buttons["collection-category"].tap()
  large.buttons["A long category name for project planning"].tap()
  shot("header-library-long-category-large-dark")
  XCTAssertTrue(large.buttons["search-open"].isHittable)
  XCTAssertTrue(large.buttons["phone-sync"].isHittable)
 }

}
