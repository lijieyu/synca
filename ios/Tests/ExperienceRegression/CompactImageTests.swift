import XCTest

@MainActor final class CompactImageTests: XCTestCase {
 func testLibraryMixedImagesStayCompactAndOpenInOrder() {
  let app = XCUIApplication()
  app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans",
                         "-appAppearance", "light", "-qa-compact-images"]
  app.launch()
  XCTAssertTrue(app.buttons["phone-categories"].waitForExistence(timeout: 15))
  if !app.buttons["collection-category"].exists {
   app.buttons["phone-categories"].tap()
   app.buttons["drawer-category-__collections__"].tap()
  }
  XCTAssertTrue(app.buttons["collection-category"].waitForExistence(timeout: 5))
  let images = (0..<3).map { app.buttons["qa-record-image-\($0)"] }
  let ratios: [CGFloat] = [4 / 3, 0.46, 0.75]
  let loaded = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
   zip(images, ratios).allSatisfy { image, ratio in
    image.exists && image.isEnabled && image.frame.height > 0
     && abs(image.frame.width / image.frame.height - ratio) < 0.01
   }
  }, object: nil)
  XCTAssertEqual(XCTWaiter.wait(for: [loaded], timeout: 15), .completed, app.debugDescription)
  var bounds = CGRect.null
  for (index, image) in images.enumerated() {
   XCTAssertTrue(image.isHittable)
   XCTAssertLessThanOrEqual(image.frame.height, 160.5)
   XCTAssertLessThanOrEqual(image.frame.width, 220.5)
   bounds = bounds.union(image.frame)
   print("COMPACT_IMAGE_\(index)_BOUNDS=\(image.frame)")
  }
  XCTAssertLessThanOrEqual(bounds.height, 328.5, "Three mixed images must fit in two compact rows")
  print("COMPACT_IMAGE_GROUP_BOUNDS=\(bounds)")
  let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
  shot.name = "library-compact-mixed-images-light"; shot.lifetime = .keepAlways; add(shot)
  images[2].tap()
  XCTAssertTrue(app.staticTexts["3 / 3"].waitForExistence(timeout: 5), "Tapped image must open at its original index")
  let viewer = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
  viewer.name = "compact-images-third-original-preview"; viewer.lifetime = .keepAlways; add(viewer)
 }
}
