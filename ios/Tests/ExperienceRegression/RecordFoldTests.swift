import XCTest
@MainActor final class RecordFoldTests: XCTestCase {
 func capture(_ name:String) { let item=XCTAttachment(screenshot:XCUIScreen.main.screenshot());item.name=name;item.lifetime = .keepAlways;add(item) }
 func testCompactAndExpanded() {
  let app=XCUIApplication();app.launchArguments=["-AppleLanguages","(zh-Hans)","-appLanguage","zh-Hans","-appAppearance","light"];app.launch()
  let text=app.otherElements["fold-body-text"],mixed=app.otherElements["fold-body-mixed"]
  XCTAssertTrue(text.waitForExistence(timeout:10));XCTAssertTrue(mixed.waitForExistence(timeout:10))
  let compact=NSPredicate { _,_ in (text.value as? String)?.hasPrefix("true|")==true && (mixed.value as? String)?.hasPrefix("true|")==true }
  expectation(for:compact,evaluatedWith:nil);waitForExpectations(timeout:8)
  XCTAssertEqual(text.frame.height,mixed.frame.height,accuracy:1);XCTAssertLessThan(text.frame.height,150);capture("ios-fold-light")
  app.buttons["fold-toggle-mixed"].tap();XCTAssertTrue((mixed.value as? String)?.hasPrefix("false|")==true)
  app.swipeUp();app.buttons["fold-toggle-mixed"].tap();XCTAssertTrue((mixed.value as? String)?.hasPrefix("true|")==true)
  app.terminate();app.launchArguments = ["-AppleLanguages","(zh-Hans)","-appLanguage","zh-Hans","-appAppearance","dark"];app.launch();XCTAssertTrue(mixed.waitForExistence(timeout:10));capture("ios-fold-dark")
 }
 func testUnfoldedAndLargeType() {
  let app=XCUIApplication();app.launchArguments=["-fold-other","-AppleLanguages","(zh-Hans)","-appLanguage","zh-Hans"];app.launch()
  XCTAssertTrue(app.otherElements["fold-body-moderate"].waitForExistence(timeout:10));XCTAssertFalse(app.buttons["fold-toggle-moderate"].exists);XCTAssertFalse(app.buttons["fold-toggle-images"].exists);capture("ios-fold-unfolded")
  app.terminate();app.launchArguments=["-UIPreferredContentSizeCategoryName","UICTContentSizeCategoryAccessibilityXXXL","-appAppearance","dark"];app.launch()
  let text=app.otherElements["fold-body-text"];XCTAssertTrue(text.waitForExistence(timeout:10));XCTAssertGreaterThan(text.frame.height,132);capture("ios-fold-large-type")
 }
}
