import XCTest
@MainActor final class FeedLayoutTests: XCTestCase {
 func testShortFeedStartsBelowToolbar() {
  let app = XCUIApplication()
  app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-appAppearance", "dark"]
  app.launch()
  XCTAssertTrue(app.buttons["phone-categories"].waitForExistence(timeout: 10))
  Thread.sleep(forTimeInterval: 2)
  XCTAssertTrue(app.textViews.firstMatch.isHittable, "Composer remains visible")
  let header = app.buttons["inline-inbox-toggle"]
  XCTAssertTrue(header.exists)
  XCTAssertEqual(header.label, "待处理")
  let gap = header.frame.minY - app.buttons["phone-categories"].frame.maxY
  print("SHORT_FEED_TOP_GAP=\(gap)")
  let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); attachment.name="short-feed-initial";attachment.lifetime = .keepAlways;add(attachment)
  XCTAssertLessThan(gap, 60, "Short feed must start below toolbar, not be bottom-aligned")
  app.buttons["phone-categories"].tap()
  let drawer = XCTAttachment(screenshot: XCUIScreen.main.screenshot());drawer.name="single-category-icon";drawer.lifetime = .keepAlways;add(drawer)
  app.buttons["drawer-category-2"].tap()
  Thread.sleep(forTimeInterval: 1)
  XCTAssertLessThan(header.frame.minY - app.buttons["phone-categories"].frame.maxY, 60)
 }
 func testLongFeedStillRevealsLatestRecord() {
  let app = XCUIApplication()
  app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-appAppearance", "light", "-qa-long-feed"]
  app.launch()
  XCTAssertTrue(app.buttons["phone-categories"].waitForExistence(timeout: 10))
  let latest = app.buttons["record-completion-49"]
  let visible = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in latest.exists && latest.isHittable }, object: nil)
  XCTAssertEqual(XCTWaiter.wait(for: [visible], timeout: 8), .completed)
  XCTAssertTrue(app.textViews.firstMatch.isHittable)
  let capture = XCTAttachment(screenshot: XCUIScreen.main.screenshot());capture.name="long-feed-latest";capture.lifetime = .keepAlways;add(capture)
 }
 func testCategorySwitchRevealsEntireNewestRecord() {
  let app = XCUIApplication()
  app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-qa-long-feed"]
  app.launch()
  XCTAssertTrue(app.buttons["phone-categories"].waitForExistence(timeout: 10))
  for _ in 0..<3 {
   app.buttons["phone-categories"].tap()
   app.buttons["drawer-category-2"].tap()
   app.buttons["phone-categories"].tap()
   app.buttons["drawer-category-0"].tap()
   let latest = app.buttons["record-completion-49"]
   let atBottom = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
    let feed = app.scrollViews["record-feed"].frame
    return latest.exists && latest.isHittable && latest.frame.maxY <= feed.maxY - 4
   }, object: nil)
   XCTAssertEqual(XCTWaiter.wait(for: [atBottom], timeout: 6), .completed)
  }
  let capture = XCTAttachment(screenshot: XCUIScreen.main.screenshot());capture.name="category-switch-full-bottom";capture.lifetime = .keepAlways;add(capture)
 }
 func testLibraryOpensAtNewestAndKeepsUserReadingPosition() {
  let app = XCUIApplication()
  app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-qa-library-feed"]
  app.launch()
  XCTAssertTrue(app.buttons["phone-categories"].waitForExistence(timeout: 10))
  app.buttons["phone-categories"].tap()
  app.buttons["drawer-category-__collections__"].tap()
  let newest = app.otherElements["qa-record-49"]
  let atBottom = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
    newest.exists && newest.isHittable && newest.frame.midY > app.scrollViews["record-feed"].frame.midY && newest.frame.maxY < app.scrollViews["record-feed"].frame.maxY
  }, object: nil)
  XCTAssertEqual(XCTWaiter.wait(for: [atBottom], timeout: 6), .completed)
  app.scrollViews["record-feed"].swipeDown()
  XCTAssertFalse(newest.isHittable)
  Thread.sleep(forTimeInterval: 3)
  XCTAssertFalse(newest.isHittable, "Reading older content must not be interrupted")
  let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.015, dy: 0.55))
  let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.78, dy: 0.55))
  for _ in 0..<2 {
   edge.press(forDuration: 0.05, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.2)
   let close = app.buttons["drawer-close"]
   XCTAssertTrue(close.waitForExistence(timeout: 4))
   close.tap()
   XCTAssertTrue(app.buttons["collection-category"].waitForExistence(timeout: 4))
   XCTAssertFalse(newest.isHittable, "Reopening the drawer must preserve library reading position")
  }
 }

 func testLateLayoutStillKeepsBottomVisible() {
  let app = XCUIApplication()
  app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-qa-long-feed", "-qa-late-layout"]
  app.launch()
  XCTAssertTrue(app.buttons["phone-categories"].waitForExistence(timeout: 10))
  let end = app.staticTexts["qa-feed-end"]
  XCTAssertTrue(end.waitForExistence(timeout: 6))
  Thread.sleep(forTimeInterval: 6)
  let frame = app.scrollViews["record-feed"].frame
  XCTAssertTrue(end.isHittable, "Delayed content height changes must retain the visible bottom")
  XCTAssertLessThanOrEqual(end.frame.maxY, frame.maxY)
 }

}
