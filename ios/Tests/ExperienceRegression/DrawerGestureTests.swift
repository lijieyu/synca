import XCTest

@MainActor final class DrawerGestureTests: XCTestCase {
    func isOpen(_ app: XCUIApplication) -> Bool {
        let check = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hittable == true"), object: app.buttons["drawer-settings"])
        return XCTWaiter.wait(for: [check], timeout: 3) == .completed
    }
    func drag(_ app: XCUIApplication, from: CGVector, to: CGVector, hold: TimeInterval = 0.4) {
        app.coordinate(withNormalizedOffset: from).press(forDuration: 0.05,
            thenDragTo: app.coordinate(withNormalizedOffset: to), withVelocity: .slow, thenHoldForDuration: hold)
    }
    func marker(_ app: XCUIApplication) throws -> XCUIElement {
        let feed = app.scrollViews["record-feed"].frame
        let candidates = app.otherElements.matching(NSPredicate(format: "identifier BEGINSWITH 'qa-record-'")).allElementsBoundByIndex
            .filter { $0.frame.midY > feed.minY + 50 && $0.frame.midY < feed.maxY - 50 }
        return try XCTUnwrap(candidates.first, "Need a visible stable record anchor")
    }

    func testEdgeDragCountsTravelBeforeRecognition() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-qa-long-feed", "-qa-drawer-travel"]
        app.launch()
        let newest = app.buttons["record-completion-49"]
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hittable == true"), object: newest)
        XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 12), .completed)

        let origin = CGVector(dx: 0.015, dy: 0.54)
        let target = CGVector(dx: 0.565, dy: origin.dy)
        let distance = app.frame.width * (target.dx - origin.dx)
        drag(app, from: origin, to: target, hold: 0)
        let sample = app.staticTexts["qa-drawer-travel"]
        guard sample.waitForExistence(timeout: 4) else { return XCTFail("Expected the drawer to open") }
        let travel = try XCTUnwrap(Double(sample.label))
        XCTAssertEqual(travel, Double(distance), accuracy: 2, "The drawer must include travel from touch-down")
    }

    func testDrawerDragDoesNotScrollFeed() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-appAppearance", "light", "-qa-long-feed"]
        app.launch()
        XCTAssertTrue(app.buttons["phone-categories"].waitForExistence(timeout: 12))
        // Start away from either scroll boundary; otherwise clamping could hide this bug.
        drag(app, from: CGVector(dx: 0.5, dy: 0.4), to: CGVector(dx: 0.5, dy: 0.67))
        let anchor = try marker(app); let y = anchor.frame.midY
        drag(app, from: CGVector(dx: 0.015, dy: 0.55), to: CGVector(dx: 0.78, dy: 0.35))
        XCTAssertTrue(app.buttons["drawer-settings"].waitForExistence(timeout: 4))
        let opened = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); opened.name = "drawer-diagonal-open"; opened.lifetime = .keepAlways; add(opened)
        app.buttons["drawer-close"].tap()
        XCTAssertTrue(anchor.waitForExistence(timeout: 4))
        XCTAssertEqual(anchor.frame.midY, y, accuracy: 2, "Horizontal opening must not change the underlying feed offset")
        let cancelledY = anchor.frame.midY
        drag(app, from: CGVector(dx: 0.015, dy: 0.55), to: CGVector(dx: 0.09, dy: 0.54), hold: 1)
        XCTAssertFalse(app.buttons["drawer-settings"].isHittable)
        XCTAssertEqual(anchor.frame.midY, cancelledY, accuracy: 2, "Cancelling a partial opening must preserve the feed offset")
        drag(app, from: CGVector(dx: 0.015, dy: 0.4), to: CGVector(dx: 0.05, dy: 0.61))
        XCTAssertFalse(app.buttons["drawer-settings"].isHittable, "A mostly vertical edge drag must remain a scroll")
        XCTAssertGreaterThan(abs(anchor.frame.midY - cancelledY), 20, "Ordinary vertical scrolling must remain responsive")
    }
    func testScrimDismissesBySwipeAndTapWithoutMovingFeed() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-appAppearance", "light", "-qa-long-feed"]
        app.launch()
        XCTAssertTrue(app.buttons["phone-categories"].waitForExistence(timeout: 12))
        drag(app, from: CGVector(dx: 0.5, dy: 0.4), to: CGVector(dx: 0.5, dy: 0.67))
        let anchor = try marker(app); let y = anchor.frame.midY
        app.buttons["phone-categories"].tap()
        XCTAssertTrue(app.buttons["drawer-settings"].waitForExistence(timeout: 4))
        drag(app, from: CGVector(dx: 0.96, dy: 0.55), to: CGVector(dx: 0.20, dy: 0.54))
        XCTAssertFalse(app.buttons["drawer-settings"].isHittable, "Left swipe beginning in scrim must dismiss")
        XCTAssertEqual(anchor.frame.midY, y, accuracy: 2)
        app.buttons["phone-categories"].tap()
        drag(app, from: CGVector(dx: 0.96, dy: 0.55), to: CGVector(dx: 0.90, dy: 0.55), hold: 1)
        XCTAssertTrue(isOpen(app), "Short drag must settle open")
        drag(app, from: CGVector(dx: 0.96, dy: 0.40), to: CGVector(dx: 0.94, dy: 0.65))
        XCTAssertTrue(isOpen(app), "Vertical scrim drag must not dismiss")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.96, dy: 0.55)).tap()
        XCTAssertFalse(app.buttons["drawer-settings"].isHittable, "Scrim tap remains supported")
        XCTAssertEqual(anchor.frame.midY, y, accuracy: 2)
    }

    func testLongCategoryListScrollsWithoutClosingOrSelecting() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-qa-many-categories"]
        app.launch()
        let menu = app.buttons["phone-categories"]
        XCTAssertTrue(menu.waitForExistence(timeout: 12))
        menu.tap()
        XCTAssertTrue(isOpen(app))
        let last = app.buttons["drawer-category-29"]
        XCTAssertFalse(last.isHittable)
        let settings = app.buttons["drawer-settings"]
        let settingsY = settings.frame.midY
        for _ in 0..<5 {
            if last.isHittable { break }
            drag(app, from: CGVector(dx: 0.32, dy: 0.78), to: CGVector(dx: 0.32, dy: 0.22))
            XCTAssertTrue(settings.isHittable)
        }
        XCTAssertTrue(last.isHittable)
        XCTAssertEqual(settings.frame.midY, settingsY, accuracy: 2)
        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = "Long category drawer"
        screenshot.lifetime = .keepAlways
        add(screenshot)
        last.tap()
        XCTAssertTrue(menu.label.contains("项目 29"))
    }

    func testDraggingAcrossCategoryNeverSelectsIt() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-qa-long-feed"]
        app.launch()
        XCTAssertTrue(app.buttons["phone-categories"].waitForExistence(timeout: 12))
        let originalTitle = app.buttons["phone-categories"].label
        for delta in [80.0, -35.0, -220.0] {
            if !isOpen(app) { app.buttons["phone-categories"].tap() }
            let row = app.buttons["drawer-category-2"]
            XCTAssertTrue(row.waitForExistence(timeout: 3))
            let start = row.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5))
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: delta, dy: 0)), withVelocity: .slow, thenHoldForDuration: 0)
            if isOpen(app) { app.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.5)).tap() }
            XCTAssertEqual(app.buttons["phone-categories"].label, originalTitle, "Dragging over a category must not select it")
        }
        app.buttons["phone-categories"].tap()
        app.buttons["drawer-category-2"].tap()
        XCTAssertNotEqual(app.buttons["phone-categories"].label, originalTitle, "A subsequent intentional tap must still work")
    }

}
