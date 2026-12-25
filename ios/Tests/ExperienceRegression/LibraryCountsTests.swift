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
        XCTAssertEqual(trigger.label, "生活、0 条资料")
        shot("library-counts-\(appearance)\(large ? "-large" : "")-zero-header")
        app.terminate()
    }

    @MainActor
    func testClearCompletedKeepsPendingVisible() {
        checkBulkClear(longFeed: true)
    }

    @MainActor
    func testClearCompletedLeavesShortFeedAtTop() {
        checkBulkClear(longFeed: false)
    }

    @MainActor
    private func checkBulkClear(longFeed: Bool) {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-qa-bulk-clear"]
        if longFeed { app.launchArguments.append("-qa-many-pending") }
        app.launch()
        defer { app.terminate() }
        let clear = app.buttons["phone-clear"]
        let last = app.buttons[longFeed ? "record-completion-pending-23" : "record-completion-2"]
        let library = app.buttons["inline-library-toggle"]
        func waitUntil(_ condition: @escaping () -> Bool) {
            let ready = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in condition() }, object: nil)
            XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 8), .completed)
        }
        XCTAssertTrue(clear.waitForExistence(timeout: 15))
        waitUntil { last.isHittable && clear.isEnabled }
        let feed = app.scrollViews["record-feed"]
        if !longFeed { feed.swipeDown() }
        shot("before-clear")
        clear.tap()
        app.alerts.buttons["删除"].tap()
        waitUntil { !clear.isEnabled && last.isHittable }
        shot("after-clear")
        app.buttons["phone-sync"].tap()
        waitUntil { last.isHittable && app.buttons["phone-sync"].isEnabled }
        if longFeed {
            for _ in 0..<8 where !library.isHittable { feed.swipeDown() }
        }
        XCTAssertTrue(library.isHittable)
        XCTAssertTrue((library.value as? String)?.contains("13") == true)
        XCTAssertTrue(app.buttons["record-completion-0"].isHittable)
        XCTAssertFalse(app.buttons["inline-completed-toggle"].exists)
    }

    @MainActor
    func testClearCompletedWhileReadingOlderTasks() {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans",
                               "-qa-bulk-clear", "-qa-many-pending"]
        app.launch()
        defer { app.terminate() }
        let feed = app.scrollViews["record-feed"]
        let clear = app.buttons["phone-clear"]
        let last = app.buttons["record-completion-pending-23"]
        XCTAssertTrue(last.waitForExistence(timeout: 15))
        feed.swipeDown()
        let visible = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'record-completion-pending-'"))
            .allElementsBoundByIndex.filter { $0.isHittable }.map(\.identifier)
        guard !visible.isEmpty else { return XCTFail("No pending tasks visible before clear") }
        let middle = app.buttons[visible[visible.count / 2]]
        XCTAssertFalse(last.isHittable)
        shot("reading-before")
        clear.tap()
        app.alerts.buttons["删除"].tap()
        let restored = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            !clear.isEnabled && middle.exists && middle.isHittable
        }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [restored], timeout: 8), .completed)
        shot("reading-after")
    }

    @MainActor
    func testBulkClearFailureAndCategorySwitch() {
        for flag in ["-qa-fail", "-qa-delay"] {
            let app = XCUIApplication()
            app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans", "-qa-bulk-clear", flag]
            app.launch()
            defer { app.terminate() }
            let clear = app.buttons["phone-clear"]
            XCTAssertTrue(clear.waitForExistence(timeout: 15))
            clear.tap()
            app.alerts.buttons["删除"].tap()
            if flag == "-qa-delay" {
                app.buttons["phone-categories"].tap()
                app.buttons["drawer-category-2"].tap()
                // Wait for the delayed clear to remove the completed section in the new category.
                let cleared = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                    !clear.isEnabled && app.buttons["record-completion-1"].isHittable
                }, object: nil)
                XCTAssertEqual(XCTWaiter.wait(for: [cleared], timeout: 12), .completed)
                XCTAssertTrue(app.buttons["record-completion-1"].isHittable)
                XCTAssertFalse(app.buttons["record-completion-0"].exists)
                XCTAssertFalse(clear.isEnabled)
            } else {
                sleep(2)
                XCTAssertTrue(clear.isEnabled)
                XCTAssertTrue(app.buttons["record-completion-2"].isHittable)
            }
            shot(flag)
        }
    }

    @MainActor
    func testLibraryAndTasksShareCategoryFeed() {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans"]
        app.launch()
        let drawer = app.buttons["phone-categories"]
        XCTAssertTrue(drawer.waitForExistence(timeout: 15))
        let toggle = app.buttons["inline-library-toggle"]
        func revealLibrary() {
            for _ in 0..<6 where !toggle.isHittable {
                app.scrollViews["record-feed"].swipeDown()
            }
            XCTAssertTrue(toggle.isHittable)
        }
        revealLibrary()
        XCTAssertTrue((toggle.value as? String)?.contains("13 · 已收起") == true, "\(String(describing: toggle.value))")
        toggle.tap()
        XCTAssertTrue((toggle.value as? String)?.contains("已展开") == true)
        app.terminate()
        app.launch()
        XCTAssertTrue(drawer.waitForExistence(timeout: 15))
        revealLibrary()
        XCTAssertTrue((toggle.value as? String)?.contains("已展开") == true)
        toggle.tap()
        XCTAssertTrue((toggle.value as? String)?.contains("已收起") == true)
        drawer.tap()
        app.buttons["drawer-category-0"].tap()

        let saved = app.otherElements["qa-record-saved-0"]
        let task = app.otherElements["qa-record-0"]
        XCTAssertTrue(toggle.waitForExistence(timeout: 5))
        XCTAssertTrue(saved.isHittable)
        XCTAssertTrue(task.isHittable)
        XCTAssertLessThan(saved.frame.minY, task.frame.minY)
        XCTAssertTrue((toggle.value as? String)?.contains("1 · 已展开") == true)
        shot("inline-library-expanded")

        toggle.tap()
        XCTAssertFalse(saved.exists)
        XCTAssertTrue(task.isHittable)
        shot("inline-library-collapsed")
        toggle.tap()
        XCTAssertTrue(saved.waitForExistence(timeout: 5))

        drawer.tap()
        app.buttons["drawer-category-2"].tap()
        XCTAssertFalse(toggle.exists, "A category without saved records has no disclosure")
    }

    func testLight() { checkCounts(appearance: "light") }
    func testDark() { checkCounts(appearance: "dark") }
    func testLargeText() { checkCounts(appearance: "dark", large: true) }

    func testLibraryCategoryOpensOnFirstTapAfterEverySelection() {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans"]
        app.launch()
        let drawer = app.buttons["phone-categories"]
        XCTAssertTrue(drawer.waitForExistence(timeout: 15))
        drawer.tap()
        app.buttons["drawer-category-__collections__"].tap()

        let trigger = app.buttons["collection-category"]
        XCTAssertTrue(trigger.waitForExistence(timeout: 5))
        for (index, category) in ["1", "2", "all", "2", "0", "all"].enumerated() {
            let target = app.buttons["library-category-\(category)"]
            let horizontalPosition = index.isMultiple(of: 2) ? 0.96 : 0.5
            trigger.coordinate(withNormalizedOffset: CGVector(dx: horizontalPosition, dy: 0.5)).tap()
            guard target.waitForExistence(timeout: 2) else {
                XCTFail("The dropdown did not open on the first tap at step \(index + 1)")
                return
            }
            target.tap()
            XCTAssertFalse(target.exists)
        }
    }
}
