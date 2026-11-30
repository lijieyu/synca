import XCTest

final class LibraryCountsTests: XCTestCase {
    func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name; attachment.lifetime = .keepAlways; add(attachment)
    }

    func checkCounts(appearance: String, large: Bool = false) {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-appAppearance", appearance]
        if large { app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-qa-long-category"] }
        app.launch()
        XCTAssertTrue(app.buttons["phone-categories"].waitForExistence(timeout: 15))
        app.buttons["phone-categories"].tap()
        app.buttons["drawer-category-__collections__"].tap()
        let trigger = app.buttons["collection-category"]
        XCTAssertTrue(trigger.waitForExistence(timeout: 5))
        XCTAssertTrue(trigger.label.contains("13 条资料"), trigger.label)
        shot("library-content-\(appearance)\(large ? "-large" : "")")
        trigger.tap()
        let all = app.buttons["library-category-all"]
        XCTAssertTrue(all.waitForExistence(timeout: 5))
        XCTAssertTrue(all.label.contains("13 条资料"), all.label)
        XCTAssertTrue(app.buttons["library-category-0"].label.contains("1 条资料"))
        XCTAssertTrue(app.buttons["library-category-1"].label.contains("12 条资料"))
        XCTAssertEqual(app.buttons["library-category-2"].label, "生活")
        shot("library-counts-\(appearance)\(large ? "-large" : "")-menu")
        app.buttons["library-category-1"].tap()
        XCTAssertTrue(trigger.label.contains("12 条资料"), trigger.label)
        XCTAssertTrue(trigger.isHittable)
        XCTAssertTrue(app.buttons["phone-sync"].isHittable)
        shot("library-counts-\(appearance)\(large ? "-large" : "")-header")
        trigger.tap()
        let empty = app.buttons["library-category-2"]
        if !empty.isHittable { app.scrollViews.containing(.button, identifier: "library-category-2").firstMatch.swipeUp() }
        empty.tap()
        XCTAssertEqual(trigger.label, "生活")
        app.terminate()
    }

    func testLight() { checkCounts(appearance: "light") }
    func testDark() { checkCounts(appearance: "dark") }
    func testLargeText() { checkCounts(appearance: "dark", large: true) }
}
