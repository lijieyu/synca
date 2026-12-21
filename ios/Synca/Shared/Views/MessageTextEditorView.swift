import SwiftUI
import PhotosUI
import ImageIO
#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

struct MessageTextEditorView: View {
    @State private var message: SyncaMessage
    @Environment(\.dismiss) private var dismiss
    @State private var deadline: String?
    @State private var choosingDeadline = false
    @ObservedObject private var syncManager = SyncManager.shared
    @State private var draft: String
    @State private var isSaving = false
    @State private var errorMessage: String?
    @State private var showDiscardConfirmation = false
    @FocusState private var isFocused: Bool
    private static let textLimit = MessageTextPolicy.maximumCharacters

    private struct EditorImage: Identifiable {
        let id: String
        var data: Data?
        var thumbnail: CGImage?
    }
    @State private var images: [EditorImage]
    @State private var dragScope = UUID().uuidString
    @State private var selection: [PhotosPickerItem] = []
    @State private var loadingImages = false
    @State private var confirmDelete = false
    @State private var mutation = UUID()
    @State private var ownerToken: String?
    private var originalParts: RecordComposition? { RecordComposition.split(message.textContent ?? "", ids: message.composedImageIds) }

    init(message: SyncaMessage) {
        _ownerToken = State(initialValue: APIClient.shared.token)
        _message = State(initialValue: message)
        _deadline = State(initialValue: message.deadline)
        let parts = RecordComposition.split(message.textContent ?? "", ids: message.composedImageIds)
        _draft = State(initialValue: parts?.caption ?? message.textContent ?? "")
        _images = State(initialValue: (parts?.imageIDs ?? []).map { EditorImage(id: $0) })
    }

    private var hasChanges: Bool {
        deadline != message.deadline || draft != (originalParts?.caption ?? message.textContent ?? "") || images.map(\.id) != (originalParts?.imageIDs ?? [])
    }
    private var characterCount: Int { RecordComposition.characterCount(draft, imageCount: images.count) }
    private var canSave: Bool {
        hasChanges && !isSaving && !loadingImages && characterCount <= Self.textLimit
    }

    var body: some View {
        #if os(macOS)
        VStack(spacing: 0) {
            MacSheetHeader(title: "message_edit.title", onClose: cancel)
                .disabled(isSaving)
            Divider()
            editorContent.padding(20)
            Divider()
            HStack(spacing: 8) {
                Spacer()
                cancelButton
                saveButton
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 14)
        }
        .frame(minWidth: 420, idealWidth: 520, minHeight: 340, idealHeight: 420)
        .modifier(discardConfirmation)
        .interactiveDismissDisabled(hasChanges || isSaving || loadingImages)
        #else
        NavigationStack {
            editorContent
                .padding(16)
                .navigationTitle(Text("message_edit.title"))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { cancelButton }
                    ToolbarItem(placement: .confirmationAction) { saveButton }
                }
                .modifier(discardConfirmation)
        }
        .interactiveDismissDisabled(hasChanges || isSaving || loadingImages)
        .onAppear { isFocused = true }
        #endif
    }

    private var toolColor: Color {
        #if os(iOS)
        .primary
        #else
        .accentColor
        #endif
    }

    private var editorContent: some View {
        VStack(alignment: .leading, spacing: 12) {
            #if os(macOS)
            MacPlainTextEditor(text: $draft, isEditable: !isSaving, focusesOnAppear: true, horizontalTextInset: 0, verticalTextInset: 0)
                .accessibilityLabel(Text("message_edit.content"))
                .accessibilityIdentifier("message-text-editor")
                .frame(minHeight: 180)
            #else
            TextEditor(text: $draft)
                .font(.body)
                .focused($isFocused)
                .accessibilityLabel(Text("message_edit.content"))
                .accessibilityIdentifier("message-text-editor")
                .disabled(isSaving)
                .frame(minHeight: 180)
            #endif
            imageControls
            if let errorMessage {
                Label(errorMessage, systemImage: "exclamationmark.circle")
                    .font(.callout).foregroundStyle(.red)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityLabel(errorMessage)
            }
        }
    }

    private var imageControls: some View {
        VStack(alignment: .leading) {
            if !images.isEmpty {
                AuthenticatedMarkdownAssets(account: message.userId, source: originalParts?.imageIDs.map { "![](synca-image:\($0))" }.joined(separator: " ") ?? "") { urls in
                    ScrollView(.horizontal) {
                        HStack {
                            ForEach(Array(images.enumerated()), id: \.element.id) { index, item in
                                ZStack(alignment: .topTrailing) {
                                    Menu {
                                        Button("message_edit.move_left") { images.swapAt(index, index - 1); mutation = UUID() }.disabled(index == 0)
                                        Button("message_edit.move_right") { images.swapAt(index, index + 1); mutation = UUID() }.disabled(index + 1 == images.count)
                                    } label: {
                                        ZStack(alignment: .bottomTrailing) {
                                            Group {
                                                if let thumb = item.thumbnail {
                                                    Image(decorative: thumb, scale: 1).resizable().scaledToFill()
                                                } else if let url = urls[item.id] {
                                                    CachedAsyncImage(url: url) { phase in
                                                        if let image = phase.image { image.resizable().scaledToFill() }
                                                        else { Image(systemName: "photo") }
                                                    }
                                                } else { Image(systemName: "photo") }
                                            }.frame(width: 80, height: 80).clipped()
                                            Image(systemName: "ellipsis.circle.fill").symbolRenderingMode(.palette).foregroundStyle(.white, .black)
                                        }.clipShape(RoundedRectangle(cornerRadius: 8))
                                    }
                                    .accessibilityIdentifier("record-edit-image-menu-\(item.id)")
                                    .draggable(dragScope + item.id)
                                    .dropDestination(for: String.self) { payloads, _ in
                                        guard !isSaving, !loadingImages, let payload = payloads.first, payload.hasPrefix(dragScope),
                                              let source = images.firstIndex(where: { dragScope + $0.id == payload }),
                                              let target = images.firstIndex(where: { $0.id == item.id }), source != target else { return false }
                                        images.insert(images.remove(at: source), at: target)
                                        mutation = UUID()
                                        return true
                                    }
                                    .accessibilityLabel(Text("message_edit.image_actions")).accessibilityValue(Text("\(index + 1) / \(images.count)"))
                                    Button(role: .destructive) {
                                        images.removeAll { $0.id == item.id }
                                        mutation = UUID()
                                    } label: {
                                        Image(systemName: "xmark.circle.fill")
                                            .symbolRenderingMode(.palette)
                                            .foregroundStyle(.white, .black.opacity(0.75))
                                            .padding(4)
                                            .frame(width: 44, height: 44, alignment: .topTrailing)
                                            .contentShape(Rectangle())
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityLabel(Text("message_edit.remove_image"))
                                    .accessibilityValue(Text("\(index + 1) / \(images.count)"))
                                    .accessibilityIdentifier("record-edit-remove-\(item.id)")
                                }
                            }
                        }
                    }
                }
            }
            HStack(spacing: 4) {
                if !message.isCleared, message.collectedAt == nil, let calendar = syncManager.schedule {
                    let label = deadline.map { calendar.label($0, now: syncManager.currentMinute) } ?? ""
                    Button { choosingDeadline = true } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "calendar")
                            if let deadline {
                                Text(label).font(.subheadline).lineLimit(1).truncationMode(.middle)
                                    .foregroundStyle(calendar.late(deadline, now: syncManager.currentMinute) ? Color.red : toolColor)
                            }
                        }
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(toolColor)
                    .accessibilityLabel(Text("agenda.due"))
                    .accessibilityValue(Text(label))
                    .accessibilityIdentifier("record-edit-deadline")
                    .sheet(isPresented: $choosingDeadline) {
                        DeadlineEditor(calendar: calendar, value: deadline) { next in
                            deadline = next
                            mutation = UUID()
                        }
                    }
                }
                Text("\(characterCount) / \(Self.textLimit)")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(characterCount > Self.textLimit ? Color.red : Color.secondary)
                    .frame(maxWidth: .infinity, alignment: .trailing)
                PhotosPicker(selection: $selection, maxSelectionCount: max(1, RecordComposition.maximumImages - images.count),
                             selectionBehavior: .ordered, matching: .images) {
                    Image(systemName: "photo.badge.plus")
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .foregroundStyle(toolColor)
                .disabled(images.count >= RecordComposition.maximumImages)
                .accessibilityLabel(Text("feedback.add_images"))
                .accessibilityIdentifier("record-edit-add")
            }
        }
        .disabled(isSaving || loadingImages)
        .onChange(of: draft) { _ in mutation = UUID() }
        .onChange(of: selection) { items in
            guard !items.isEmpty else { return }
            loadingImages = true
            Task {
                defer { loadingImages = false; selection = [] }
                var added: [EditorImage] = []
                var uploadBytes = images.reduce(0) { $0 + ($1.data?.count ?? 0) }
                do {
                    for item in items {
                        guard let data = try await item.loadTransferable(type: Data.self),
                              data.count <= PendingFileUpload.maxImageSize,
                              let source = CGImageSourceCreateWithData(data as CFData, nil),
                              let identifier = CGImageSourceGetType(source),
                              ["public.jpeg", "public.png", "com.compuserve.gif", "org.webmproject.webp", "public.heic", "public.heif"].contains(identifier as String)
                        else { throw APIError.invalidResponse }
                        guard RecordComposition.canAppendBytes(data.count, to: uploadBytes) else { throw APIError.fileTooLarge }
                        uploadBytes += data.count
                        added.append(EditorImage(id: UUID().uuidString, data: data, thumbnail: Self.thumbnail(data)))
                    }
                    guard images.count + added.count <= RecordComposition.maximumImages else { throw APIError.invalidResponse }
                    images.append(contentsOf: added); mutation = UUID(); errorMessage = nil
                } catch APIError.fileTooLarge { errorMessage = String(syncaLocalized: "composition.total_size") }
                catch { errorMessage = String(syncaLocalized: "message_edit.image_invalid") }
            }
        }
        .alert("message_edit.delete_empty", isPresented: $confirmDelete) {
            Button("common.delete", role: .destructive) { Task { await save(deleting: true) } }
            Button("common.cancel", role: .cancel) {}
        }
    }

    private static func thumbnail(_ data: Data) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: 128, kCGImageSourceCreateThumbnailWithTransform: true] as CFDictionary)
    }

    private var cancelButton: some View {
        Button("common.cancel", role: .cancel) { cancel() }
            .disabled(isSaving || loadingImages)
            #if os(macOS)
            .buttonStyle(.bordered)
            .foregroundStyle(.primary)
            #endif
            .keyboardShortcut(.cancelAction)
    }

    private var saveButton: some View {
        Button { Task { await save() } } label: {
            if isSaving { ProgressView().accessibilityLabel(Text("message_edit.saving")) }
            else { Text("common.save") }
        }
        .disabled(!canSave)
        .tint(.accentColor)
        #if os(macOS)
        .buttonStyle(MacPrimaryActionButtonStyle())
        #endif
        .keyboardShortcut("s", modifiers: .command)
    }

    private var discardConfirmation: some ViewModifier {
        DiscardChangesConfirmation(isPresented: $showDiscardConfirmation, onDiscard: { dismiss() })
    }

    private func cancel() {
        guard !isSaving && !loadingImages else { return }
        if hasChanges { showDiscardConfirmation = true } else { dismiss() }
    }

    @MainActor private func save(deleting: Bool = false) async {
        guard canSave else { return }
        if draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && images.isEmpty && !deleting { confirmDelete = true; return }
        isSaving = true
        errorMessage = nil
        defer { isSaving = false }
        do {
            guard let ownerToken, ownerToken == APIClient.shared.token else { throw APIError.textEditUnavailable }
            var uploads: [Data] = []
            let order = images.map { item -> String in
                guard let data = item.data else { return item.id }
                uploads.append(data)
                return "new:\(uploads.count - 1)"
            }
            try await SyncManager.shared.saveComposition(message, caption: draft, imageOrder: order, images: uploads, mutation: mutation, deleting: deleting, deadline: deadline)
            announce(String(syncaLocalized: "message_edit.saved"), success: true)
            dismiss()
        } catch {
            let message: String
            switch error {
            case APIError.textEditConflict, APIError.textEditUnavailable: message = error.localizedDescription
            default: message = String(syncaLocalized: "message_edit.failed")
            }
            errorMessage = message
            announce(message, success: false)
        }
    }

    @MainActor private func announce(_ message: String, success: Bool) {
        #if os(iOS)
        UINotificationFeedbackGenerator().notificationOccurred(success ? .success : .error)
        UIAccessibility.post(notification: .announcement, argument: message)
        #elseif os(macOS)
        NSAccessibility.post(element: NSApp.mainWindow as Any, notification: .announcementRequested,
            userInfo: [.announcement: message, .priority: NSAccessibilityPriorityLevel.high.rawValue])
        #endif
    }
}

struct DiscardChangesConfirmation: ViewModifier {
    @Binding var isPresented: Bool
    let onDiscard: () -> Void
    func body(content: Content) -> some View {
        #if os(macOS)
        content.alert("message_edit.discard_title", isPresented: $isPresented) {
            Button("message_edit.keep", role: .cancel) { }
            Button("message_edit.discard", role: .destructive, action: onDiscard)
        }
        #else
        content.confirmationDialog("message_edit.discard_title", isPresented: $isPresented, titleVisibility: .visible) {
            Button("message_edit.discard", role: .destructive, action: onDiscard)
            Button("message_edit.keep", role: .cancel) { }
        }
        #endif
    }
}

#if os(macOS)
/// Explicit content-aligned sheet titles avoid the navigation toolbar's leading reserved space.
struct MacSheetHeader: View {
    @Environment(\.dismiss) private var dismiss
    let title: LocalizedStringKey
    var onClose: (() -> Void)? = nil

    var body: some View {
        HStack(spacing: 12) {
            Text(title)
                .font(.headline.weight(.semibold))
                .foregroundStyle(.primary)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            Button {
                if let onClose { onClose() } else { dismiss() }
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.secondary)
                    .frame(width: 28, height: 28)
                    .background(Color.primary.opacity(0.06), in: Circle())
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text("common.close"))
            .help(Text("common.close"))
            .keyboardShortcut(.cancelAction)
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 14)
    }
}

/// Keep the primary action identifiable when macOS renders an inactive sheet.
struct MacPrimaryActionButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(isEnabled ? Color.syncaOnAccent : Color.secondary)
            .padding(.horizontal, 12)
            .padding(.vertical, 4)
            .background(
                isEnabled ? Color.accentColor : Color.primary.opacity(0.08),
                in: RoundedRectangle(cornerRadius: 6, style: .continuous)
            )
            .opacity(configuration.isPressed && isEnabled ? 0.8 : 1)
    }
}
#endif
