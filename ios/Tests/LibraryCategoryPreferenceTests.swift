import Foundation

@main
struct LibraryCategoryPreferenceTests {
    @MainActor
    static func main() {
        let settings = SettingsManager.shared
        let firstAccount = UUID().uuidString
        let secondAccount = UUID().uuidString
        defer {
            settings.setSelectedMessageCategoryId(nil, for: firstAccount)
            settings.setSelectedLibraryCategoryId(nil, for: firstAccount)
            settings.setSelectedLibraryCategoryId(nil, for: secondAccount)
        }

        settings.setSelectedMessageCategoryId("existing-todo-category", for: firstAccount)
        precondition(settings.selectedLibraryCategoryId(for: firstAccount) == nil)

        settings.setSelectedLibraryCategoryId("research", for: firstAccount)
        settings.setSelectedLibraryCategoryId("travel", for: secondAccount)
        precondition(settings.selectedLibraryCategoryId(for: firstAccount) == "research")
        precondition(settings.selectedLibraryCategoryId(for: secondAccount) == "travel")
        precondition(settings.selectedMessageCategoryId(for: firstAccount) == "existing-todo-category")

        let firstPreferenceKey = "selectedLibraryCategoryId.\(firstAccount)"
        precondition(UserDefaults.standard.string(forKey: firstPreferenceKey) == "research")

        for account in [nil, ""] {
            settings.setSelectedLibraryCategoryId("temporary", for: account)
            precondition(settings.selectedLibraryCategoryId(for: account) == nil)
        }

        settings.setSelectedLibraryCategoryId(nil, for: firstAccount)
        settings.setSelectedLibraryCategoryId("", for: secondAccount)
        precondition(UserDefaults.standard.object(forKey: firstPreferenceKey) == nil)
        precondition(settings.selectedLibraryCategoryId(for: firstAccount) == nil)
        precondition(settings.selectedLibraryCategoryId(for: secondAccount) == nil)
        print("PASS per-account library category persistence")
    }
}
