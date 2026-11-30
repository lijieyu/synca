import XCTest

final class LibraryActionTests: XCTestCase {
    @MainActor
    private func captureMenu() {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = "library-move-menu"
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    @MainActor
    func testMoveToLibraryFromPaddedTapTarget() {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans"]
        app.launch()
        let completion = app.buttons["record-completion-0"]
        XCTAssertTrue(completion.waitForExistence(timeout: 10))
        // The lock occupies the 44pt cell immediately to the left of completion.
        // Tap 16pt left of its center, outside the visible 18pt glyph.
        completion.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            .withOffset(CGVector(dx: -60, dy: 0)).tap()
        let removed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: completion)
        XCTAssertEqual(XCTWaiter.wait(for: [removed], timeout: 5), .completed)
        app.buttons["phone-categories"].tap()
        app.buttons["drawer-category-__collections__"].tap()
        XCTAssertTrue(app.otherElements["qa-record-0"].waitForExistence(timeout: 5))
    }

    @MainActor
    func testMoveToLibraryIsThirdInTextRecordMenu() {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-appLanguage", "zh-Hans"]
        app.launch()
        let record = app.otherElements["qa-record-0"]
        XCTAssertTrue(record.waitForExistence(timeout: 10))
        record.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.2)).press(forDuration: 1)
        let menu = app.collectionViews.containing(.button, identifier: "编辑").firstMatch
        let edit = menu.buttons["编辑"]
        let copy = menu.buttons["拷贝"]
        let collect = menu.buttons["移入资料库"]
        let delete = menu.buttons["删除"]
        guard edit.waitForExistence(timeout: 5), copy.exists, collect.exists, delete.exists else {
            captureMenu()
            return XCTFail("Expected the record context menu")
        }
        XCTAssertLessThan(edit.frame.minY, copy.frame.minY)
        XCTAssertLessThan(copy.frame.minY, collect.frame.minY)
        XCTAssertLessThan(collect.frame.minY, delete.frame.minY)
        captureMenu()
    }
}
