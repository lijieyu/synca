import SwiftUI
#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

struct MessageBubbleView: View {
    let message: SyncaMessage
    let categories: [SyncaMessageCategory]
    var showsSeparator: Bool = true
    var inAgenda = false
    var isUpdatingCompletion: Bool = false
    var onEdit: (() -> Void)? = nil
    var onTextCollapse: (() -> Void)? = nil
    let onClear: () -> Void
    let onDelete: (SyncaMessage) -> Void
    let onCategoryChange: ((String) -> Void)?
    let onImageTap: () -> Void
    let onImageLoaded: () -> Void

    var textExpansion: Binding<Bool>? = nil
    var revealSearchText = false
    var searchMatchedText: String? = nil
    @State private var searchTextOffset: CGFloat = 0

    @State private var markdownTaskBusy = false
    @State private var markdownTaskError: String?
    @State private var optimisticMarkdown: String?
    @State private var recordBodyHeight: CGFloat = 0
    @State private var choosingDeadline = false
    @State private var copied = false
    @State private var localTextExpanded = false
    private var isTextExpanded: Bool {
        get { textExpansion?.wrappedValue ?? localTextExpanded }
        nonmutating set {
            if let textExpansion { textExpansion.wrappedValue = newValue }
            else { localTextExpanded = newValue }
        }
    }
    @State private var saveStatus: SaveStatus = .none
    @State private var resolvingImageSave = false
    @State private var pendingDeletion: SyncaMessage?
    @State private var photoSaveError: String?
    @State private var loadID = UUID() // #1: 重显失败图片的关键

    private var messageText: String {
        optimisticMarkdown ?? message.textContent ?? ""
    }

    private var fileName: String {
        message.fileName ?? String(syncaLocalized: "message_file.attachment")
    }

    private var fileSizeText: String {
        guard let fileSize = message.fileSize else { return "" }
        let formatter = ByteCountFormatter()
        formatter.allowedUnits = [.useKB, .useMB]
        formatter.countStyle = .file
        return formatter.string(fromByteCount: Int64(fileSize))
    }

    private var fileExtensionText: String {
        URL(fileURLWithPath: fileName).pathExtension.uppercased()
    }

    enum SaveStatus { case none, saving, success, error }

    @ViewBuilder private var messageCategory: some View {
        if let name = message.categoryName, let id = message.categoryId {
            categoryMenu(name: message.categoryIsDefault == true ? String(syncaLocalized: "message_category.default_badge") : name, categoryId: id)
        }
    }

    @ViewBuilder private func deadlineButton(compact: Bool = false) -> some View {
        if let due = message.deadline, !message.isCleared, message.collectedAt == nil,
           let c = SyncManager.shared.schedule {
            let now = SyncManager.shared.currentMinute
            let color: Color = c.late(due, now: now) ? .red : due.hasPrefix(c.today) ? .accentColor : .secondary
            Button { choosingDeadline = true } label: {
                Label(c.label(due, now: now, agenda: inAgenda && !compact), systemImage: "calendar")
                    .font(.caption.weight(.regular)).foregroundStyle(color)
                    .padding(.vertical, 6).contentShape(Rectangle())
            }.buttonStyle(.plain)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: contentSpacing) {
            // Content
            Group {
                if message.type != .text && message.isAttachmentExpired {
                    Label("storage.expired", systemImage: "clock.badge.xmark").foregroundStyle(.secondary)
                } else {
                switch message.type {
                case .text:
                    textContent
                case .image:
                    imageContent
                case .file:
                    fileContent
                }
                }
            }

            if message.type != .text, !message.isAttachmentExpired, let expiry = message.attachmentExpiryDate {
                Text("\(String(syncaLocalized: "storage.expires")): \(expiry.formatted(.dateTime.year().month().day().hour().minute().locale(AppLocalization.locale)))")
                    .font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            // Metadata row
            HStack {
                if message.deadline != nil, !message.isCleared, message.collectedAt == nil,
                   SyncManager.shared.schedule != nil {
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 8) {
                            messageCategory
                            deadlineButton()
                        }.fixedSize(horizontal: true, vertical: false)
                        HStack(spacing: 4) {
                            messageCategory
                            deadlineButton(compact: true)
                        }.fixedSize(horizontal: true, vertical: false)
                        VStack(alignment: .leading, spacing: 0) {
                            messageCategory
                            deadlineButton()
                        }
                    }
                } else {
                    messageCategory
                    if !inAgenda {
                        Text(message.displayDate).font(.caption2)
                    }
                }

                Spacer()

                // #6: Actions row (Always visible)
                HStack(spacing: actionSpacing) {
                    if message.type == .image && !message.isAttachmentExpired {
                        downloadImageButton
                        copyImageButton
                    } else if message.type == .file && !message.isAttachmentExpired {
                        downloadFileButton
                    }
                    if message.type == .text {
                        #if os(iOS)
                        if isSingleImageRecord { downloadImageButton }
                        #endif
                        #if os(macOS)
                        if message.canEditText, let onEdit {
                            Button(action: onEdit) { Image("EditOutline").resizable().frame(width: 16, height: 16) }
                                .buttonStyle(.plain)
                                .accessibilityLabel(Text("message_edit.title"))
                                .help(Text("message_edit.title"))
                        }
                        #endif
                        copyTextButton
                    }
                    #if os(macOS)
                    Button { pendingDeletion = message } label: {
                        Image("DeleteOutline").resizable().frame(width: 16, height: 16)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text("common.delete"))
                    .help(Text("common.delete"))
                    #endif
                    if message.collectedAt == nil {
                        if showsInlineLibraryAction {
                            Button { Task { await SyncManager.shared.collectMessage(message) } } label: {
                                Image("LibraryLock").resizable().scaledToFit().frame(width: 18, height: 18)
                                    .frame(width: actionTargetSize, height: actionTargetSize)
                                    .contentShape(Rectangle())
                            }.buttonStyle(.plain).foregroundStyle(.secondary)
                             .disabled(message.isAttachmentExpired)
                             .accessibilityLabel(Text("collections.move"))
                        }
                        clearButton
                    }
                }
            }
            .foregroundStyle(message.isCleared ? .tertiary : .secondary)
        }
        .padding(.horizontal, 12)
        .padding(.top, verticalPadding + actionVisualCenterOffset)
        .padding(.bottom, verticalPadding - actionVisualCenterOffset)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .bottom) { if showsSeparator { Divider().opacity(0.6) } }
        #if os(macOS)
        .contentShape(Rectangle())
        #endif
        .contextMenu { messageContextMenu }
        .sheet(isPresented: $choosingDeadline) {
            if let c = SyncManager.shared.schedule {
                DeadlineEditor(calendar: c, value: message.deadline) { due in
                    try await SyncManager.shared.reschedule(message, to: due)
                }
            }
        }
        #if os(iOS)
        .menuOrder(.fixed)
        #endif
        .alert("image_preview.save_failed", isPresented: Binding(
            get: { photoSaveError != nil }, set: { if !$0 { photoSaveError = nil } }
        )) {
            Button("common.ok", role: .cancel) { photoSaveError = nil }
        } message: { Text(photoSaveError ?? "") }
        .alert(Text("message_bubble.delete_confirm_title", bundle: .main), isPresented: Binding(
            get: { pendingDeletion != nil }, set: { if !$0 { pendingDeletion = nil } }
        ), presenting: pendingDeletion) { original in
            Button("common.cancel", role: .cancel) {}
            Button("common.delete", role: .destructive) {
                onDelete(original)
            }
        } message: { original in
            let suffix = original.type == .image ? String(syncaLocalized: "message_bubble.delete_image_suffix", bundle: .main) : ""
            Text(String(syncaLocalized: "message_bubble.delete_confirm_message", bundle: .main).replacingOccurrences(of: "%@", with: suffix))
        }
    }

    private var contentSpacing: CGFloat {
        #if os(iOS)
        4
        #else
        6
        #endif
    }

    // Optical correction for the invisible padding around iOS action glyphs.
    // Moving content within the same row balances it with the centered highlight
    // without shrinking the 44pt touch targets or changing scroll geometry.
    private var actionVisualCenterOffset: CGFloat {
        #if os(iOS)
        6
        #else
        0
        #endif
    }

    private var verticalPadding: CGFloat {
        #if os(iOS)
        8
        #else
        12
        #endif
    }

    private var cardBackground: Color {
        Color.syncaCardBackground
    }

    @ViewBuilder
    private func categoryMenu(name: String, categoryId: String) -> some View {
        if let onCategoryChange, !categories.isEmpty {
            Menu {
                ForEach(categories) { category in
                    Toggle(isOn: Binding(
                        get: { category.id == categoryId },
                        set: { selected in if selected { onCategoryChange(category.id) } }
                    )) {
                        #if os(macOS)
                        Text(CategoryColorDot(color: category.color, hex: category.colorHex).image) + Text("  " + (category.isDefault ? String(syncaLocalized: "message_category.default_badge") : category.name))
                        #else
                        Label {
                            Text(category.isDefault ? String(syncaLocalized: "message_category.default_badge") : category.name)
                        } icon: {
                            CategoryColorDot(color: category.color, hex: category.colorHex)
                        }
                        #endif
                    }
                }
            } label: {
                categoryBadge(name: name, hasMenu: true)
            }
            .menuStyle(.borderlessButton)
            .tint(message.isCleared ? Color.secondary : Color.primary)
            .foregroundStyle(message.isCleared ? Color.secondary : Color.primary)
            .fixedSize()
        } else {
            categoryBadge(name: name, hasMenu: false)
        }
    }

    private func categoryBadge(name: String, hasMenu: Bool) -> some View {
        HStack(spacing: 4) {
            CategoryColorDot(color: message.categoryColor ?? .slate, hex: message.categoryColorHex)
                .frame(width: 7, height: 7).accessibilityHidden(true)
                .opacity(message.isCleared ? 0.4 : 1)
            Text(name)
                .font(.caption2)
            #if os(iOS)
            if hasMenu {
                Image(systemName: "chevron.down")
                    .font(.system(size: 8, weight: .bold))
                    .padding(.top, 1)
            }
            #endif
        }
        .foregroundStyle(message.isCleared ? .tertiary : .secondary)
    }

    // MARK: - Subviews
    
    private var textContent: some View {
        VStack(alignment: .leading, spacing: 4) {
            VStack(alignment: .leading, spacing: 4) {
                if !caption.isEmpty { markdownDocument }
                if let composition, !composition.imageIDs.isEmpty, APIClient.shared.currentUserId == message.userId {
                    RecordImageRows(ids: composition.imageIDs, store: .shared(account: message.userId))
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            // Short rows cannot fold at any width. Don't invalidate the whole
            // bubble after layout for a height that cannot change its appearance.
            .onGeometryChange(for: CGFloat.self) { [minimum = minimumReadingHeight + foldPadding] geometry in
                let height = geometry.size.height
                return height > minimum ? height : 0
            } action: { recordBodyHeight = $0 }
            .onPreferenceChange(RecordRowBounds.self) { inlineRows = $0 }
            .frame(height: isCompactPreview ? compactPreviewHeight : nil, alignment: .top)
            .clipped().contentShape(Rectangle())
            .mask {
                if isCompactPreview {
                    VStack(spacing: 0) {
                        Rectangle().fill(.black)
                        LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom).frame(height: 16)
                    }
                } else { Rectangle().fill(.black) }
            }
            if let markdownTaskError {
                Text(markdownTaskError).font(.footnote).foregroundStyle(.secondary)
                    .accessibilityAddTraits(.updatesFrequently)
            }
            if !pureImageRecord && (textOverflows || isTextExpanded) {
                Button {
                    let collapsing = isTextExpanded
                    isTextExpanded.toggle()
                    if collapsing { onTextCollapse?() }
                } label: {
                    Text(isTextExpanded ? "message_bubble.show_less" : "message_bubble.show_more")
                        #if os(iOS)
                        // Keep the touch target inside the label so plain buttons hit-test its full area.
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .center)
                        .contentShape(Rectangle())
                        #endif
                }
                .font(.caption).buttonStyle(.plain).foregroundStyle(Color.accentColor)
                #if os(macOS)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .center)
                #endif
            }
        }.frame(maxWidth: .infinity, alignment: .leading)
        .coordinateSpace(name: recordSpace)
        .background(GeometryReader { proxy in
            Color.clear.onAppear { readingWidth = proxy.size.width }.onChange(of: proxy.size.width) { readingWidth = $0 }
        })
        .overlay(alignment: .topLeading) {
            if revealSearchText && searchMatchedText != nil {
                VStack(spacing: 0) {
                    Color.clear.frame(width: 1, height: searchTextOffset)
                    Color.clear.frame(width: 1, height: 1)
                        .background(GeometryReader { geometry in
                            Color.clear.preference(key: SearchAnchorPosition.self, value: geometry.frame(in: .named("search-feed")).minY)
                        })
                        .id("search-hit-\(message.id)")
                }.allowsHitTesting(false).accessibilityHidden(true)
            }
        }
        .onChange(of: revealSearchText) { reveal in
            if reveal && textOverflows { isTextExpanded = true }
        }
    }

    @Namespace private var recordSpace
    @State private var inlineRows: [CGRect] = []
    @State private var readingWidth: CGFloat = 320
    @ScaledMetric(relativeTo: .body) private var minimumReadingHeight: CGFloat = 230
    @ScaledMetric(relativeTo: .body) private var previewLineHeight: CGFloat = 22
    private var readingHeight: CGFloat { min(max(450, minimumReadingHeight), max(minimumReadingHeight, readingWidth * 0.88)) }
    private var composition: RecordComposition? { RecordComposition.split(messageText, ids: message.composedImageIds) }
    private var caption: String { composition?.caption ?? messageText }
    private var compactPreviewHeight: CGFloat { previewLineHeight * 6 }
    private var foldPadding: CGFloat { previewLineHeight * 3 }
    private var foldingThreshold: CGFloat {
        let mixed = !(composition?.imageIDs.isEmpty ?? true) || !inlineRows.isEmpty
        return readingHeight * (mixed ? 1.5 : 1) + foldPadding
    }
    private var textOverflows: Bool { recordBodyHeight > 0 && !pureImageRecord && recordBodyHeight > foldingThreshold }
    private var isCompactPreview: Bool { !isTextExpanded && textOverflows }
    private var pureImageRecord: Bool {
        if let composition { return composition.caption.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        guard MarkdownImageCandidate.containsImageSyntax(messageText) else { return false }
        let value = copyContent
        return value.text.isEmpty && !value.ids.isEmpty
    }
    private var markdownDocument: some View {
        var view = MarkdownDocumentView(source: caption, secondary: message.isCleared,
            taskBusy: markdownTaskBusy, tasksEnabled: message.canEditText,
            onToggleTask: { offset in Task { await toggleMarkdownTask(offset) } },
            imageAccount: APIClient.shared.currentUserId == message.userId ? message.userId : nil, recordSpace: recordSpace, searchText: searchMatchedText, onSearchOffset: { searchTextOffset = $0 })
        #if os(macOS)
        view.contextMenuActions = macMessageMenuActions
        #endif
        let content: AnyView
        if let account = APIClient.shared.currentUserId,
           MarkdownImageCandidate.containsImageSyntax(caption) {
            content = AnyView(AuthenticatedMarkdownAssets(account: account, source: caption) { urls in
                var resolved = view
                resolved.imageURL = { urls[$0] }
                return resolved
            }.id(account))
        } else { content = AnyView(view) }
        return content
            .onChange(of: textOverflows) { if $0 && revealSearchText { isTextExpanded = true } }
            .onChange(of: message.textContent) { _ in
                if !markdownTaskBusy { optimisticMarkdown = nil }
            }
    }
    @MainActor private func toggleMarkdownTask(_ offset: Int) async {
        guard !markdownTaskBusy, message.canEditText else { return }
        let account = APIClient.shared.currentUserId
        let original = message
        let source = messageText
        markdownTaskBusy = true
        markdownTaskError = nil
        defer { markdownTaskBusy = false; optimisticMarkdown = nil }
        guard let next = await MarkdownParser.shared.toggleTaskAsync(source, offset: offset),
              APIClient.shared.currentUserId == account, messageText == source else { return }
        optimisticMarkdown = next
        do {
            try await SyncManager.shared.updateMessageText(original, textContent: next)
            guard APIClient.shared.currentUserId == account else { return }
            markdownTaskFeedback(success: true)
        } catch {
            guard APIClient.shared.currentUserId == account, !(error is CancellationError) else { return }
            switch error {
            case APIError.textEditConflict: markdownTaskError = String(syncaLocalized: "markdown.task_conflict")
            default: markdownTaskError = String(syncaLocalized: "markdown.task_failed")
            }
            markdownTaskFeedback(success: false, message: markdownTaskError)
        }
    }

    @ViewBuilder
    private var deadlineMenuItem: some View {
        if !message.isCleared && message.collectedAt == nil && SyncManager.shared.schedule != nil {
            Button { choosingDeadline = true } label: { Label("agenda.due", systemImage: "calendar") }
        }
    }

    @ViewBuilder
    private var messageContextMenu: some View {
        #if os(macOS)
        deadlineMenuItem
        let actions = macMessageMenuActions
        ForEach(actions.indices, id: \.self) { index in
            let item = actions[index]
            if let title = item.title {
                if !item.children.isEmpty {
                    Menu {
                        ForEach(item.children.indices, id: \.self) { childIndex in
                            let child = item.children[childIndex]
                            Toggle(isOn: Binding(get: { child.isSelected }, set: { selected in if selected { child.action() } })) {
                                macMenuLabel(child.title ?? "", action: child)
                            }
                        }
                    } label: {
                        macMenuLabel(title, action: item)
                    }
                } else {
                    Button(role: item.isDestructive ? .destructive : nil, action: item.action) {
                        macMenuLabel(title, action: item)
                    }
                    .disabled(!item.isEnabled)
                }
            } else {
                Divider()
            }
        }
        #else
        if message.type == .text {
            if message.canEditText, let onEdit {
                Button(action: onEdit) { Label("message_edit.title", image: "EditOutline") }
            }
            Button {
                copyRecord()
            } label: {
                Label("common.copy", image: "CopyOutline")
            }.disabled(!canCopyRecord)
            if isSingleImageRecord {
                Button { Task { await saveRecordImage() } } label: {
                    Label("common.save", systemImage: "square.and.arrow.down")
                }.disabled(saveStatus == .saving || resolvingImageSave)
            }
            recordManagementMenuItems
            
            Divider()
            
            Button {
                pendingDeletion = message
            } label: {
                Label("common.delete", image: "DeleteOutline")
            }
        } else if !message.isAttachmentExpired, message.type == .image, let urlString = message.imageUrl, let url = URL(string: urlString) {
            Button {
                self.copyImage(from: url)
            } label: {
                Label("common.copy", image: "CopyOutline")
            }

            Button {
                Task { await self.saveImage(from: url) }
            } label: {
                Label("common.save", image: "DownloadOutline")
            }
            recordManagementMenuItems

            #if os(macOS)
            Button { self.openWithPreview(url: url) } label: { Label("message_bubble.open_with_preview", systemImage: "eye") }
            Button { self.showInFinder(url: url) } label: { Label("message_bubble.show_in_finder", systemImage: "folder") }
            Button {
                Task { await self.saveImageAs(from: url) }
            } label: {
                Label("message_bubble.save_as", systemImage: "folder.badge.plus")
            }
            #endif
            
            Divider()
            
            Button {
                pendingDeletion = message
            } label: {
                Label("common.delete", image: "DeleteOutline")
            }
        } else if !message.isAttachmentExpired, message.type == .file, let urlString = message.fileUrl, let url = URL(string: urlString) {
            Button {
                Task { await self.saveFile(from: url, suggestedFileName: fileName) }
            } label: {
                Label("common.save", image: "DownloadOutline")
            }
            recordManagementMenuItems

            #if os(macOS)
            Button {
                self.showInFinder(url: url, suggestedFileName: fileName)
            } label: {
                Label("message_bubble.show_in_finder", systemImage: "folder")
            }

            Button {
                Task { await self.saveFileAs(from: url, suggestedFileName: fileName) }
            } label: {
                Label("message_bubble.save_as", systemImage: "folder.badge.plus")
            }
            #endif

            Divider()

            Button {
                pendingDeletion = message
            } label: {
                Label("common.delete", image: "DeleteOutline")
            }
        } else if message.isAttachmentExpired {
            recordManagementMenuItems
            Button { pendingDeletion = message } label: {
                Label("common.delete", image: "DeleteOutline")
            }
        } else {
            recordManagementMenuItems
        }
        #endif
    }

    #if os(iOS)
    @ViewBuilder
    private var recordManagementMenuItems: some View {
        deadlineMenuItem
        if message.collectedAt == nil {
            Button { Task { await SyncManager.shared.collectMessage(message) } } label: {
                Label("collections.move", image: "LibraryLock")
            }.disabled(message.isAttachmentExpired)
        }
    }
    #endif
    
    #if os(macOS)
    @ViewBuilder
    private func macMenuLabel(_ title: String, action: MacMessageMenuAction) -> some View {
        if let image = action.image, !image.isTemplate {
            Text(Image(nsImage: image).renderingMode(.original)) + Text("  " + title)
        } else {
            Label {
                Text(title)
            } icon: {
                if let image = action.image {
                    Image(nsImage: image).renderingMode(image.isTemplate ? .template : .original)
                } else if let symbol = action.symbol {
                    Image(systemName: symbol)
                }
            }
        }
    }

    private var macMessageMenuActions: [MacMessageMenuAction] {
        var actions: [MacMessageMenuAction] = []
        if message.collectedAt == nil {
            actions.append(.init(String(syncaLocalized: "collections.move"), symbol: "lock", isEnabled: !message.isAttachmentExpired) {
                Task { await SyncManager.shared.collectMessage(message) }
            })
        }
        if message.type == .text {
            if message.canEditText, let onEdit {
                actions.append(.init(String(syncaLocalized: "message_edit.title"), assetName: "EditOutline", action: onEdit))
            }
            actions.append(.init(String(syncaLocalized: "common.copy"), assetName: "CopyOutline", isEnabled: canCopyRecord) { copyRecord() })
        } else if !message.isAttachmentExpired {
            if message.type == .image, let value = message.imageUrl, let url = URL(string: value) {
                actions.append(.init(String(syncaLocalized: "common.copy"), assetName: "CopyOutline") { copyImage(from: url) })
                actions.append(.init(String(syncaLocalized: "common.save"), assetName: "DownloadOutline", isEnabled: saveStatus != .saving) { Task { await saveImage(from: url) } })
                actions.append(.init(String(syncaLocalized: "message_bubble.open_with_preview"), symbol: "eye") { openWithPreview(url: url) })
                actions.append(.init(String(syncaLocalized: "message_bubble.show_in_finder"), symbol: "folder") { showInFinder(url: url) })
                actions.append(.init(String(syncaLocalized: "message_bubble.save_as"), symbol: "folder.badge.plus", isEnabled: saveStatus != .saving) { Task { await saveImageAs(from: url) } })
            } else if message.type == .file, let value = message.fileUrl, let url = URL(string: value) {
                actions.append(.init(String(syncaLocalized: "common.save"), assetName: "DownloadOutline", isEnabled: saveStatus != .saving) { Task { await saveFile(from: url, suggestedFileName: fileName) } })
                actions.append(.init(String(syncaLocalized: "message_bubble.show_in_finder"), symbol: "folder") { showInFinder(url: url, suggestedFileName: fileName) })
                actions.append(.init(String(syncaLocalized: "message_bubble.save_as"), symbol: "folder.badge.plus", isEnabled: saveStatus != .saving) { Task { await saveFileAs(from: url, suggestedFileName: fileName) } })
            }
        }
        if !actions.isEmpty { actions.append(.init()) }
        actions.append(.init(String(syncaLocalized: "common.delete"), assetName: "DeleteOutline", isDestructive: true) { pendingDeletion = message })
        return actions
    }
    #endif

    private var imageContent: some View {
        Group {
            if let urlString = message.imageUrl, let url = URL(string: urlString) {
                CachedAsyncImage(url: url, onSuccess: onImageLoaded) { phase in
                    switch phase {
                    case .success(let image):
                        image
                            .resizable()
                            .aspectRatio(contentMode: .fit)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                            .frame(maxWidth: 320, maxHeight: 450, alignment: .leading)
                            .onTapGesture { onImageTap() }
                            .contextMenu { messageContextMenu }
                    case .failure:
                        VStack(spacing: 8) {
                            Image(systemName: "exclamationmark.triangle")
                            Text("message_bubble.load_failed_retry", bundle: .main)
                                .font(.caption2)
                        }
                        .foregroundStyle(.secondary)
                        .frame(width: 200, height: 100).background(Color.gray.opacity(0.1))
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .onTapGesture {
                            loadID = UUID() // 更新外部 ID 触发重新渲染
                        }
                    case .empty:
                        ProgressView().frame(width: 200, height: 100).background(Color.gray.opacity(0.1))
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                    @unknown default: EmptyView()
                    }
                }
                .id(loadID)
            }
        }
    }

    private var fileContent: some View {
        Button {
            guard let urlString = message.fileUrl, let url = URL(string: urlString) else { return }
            Task { await openFile(from: url, suggestedFileName: fileName) }
        } label: {
            HStack(spacing: 12) {
                Image(systemName: systemImageNameForFile)
                    .font(.system(size: 22, weight: .medium))
                    .foregroundStyle(.secondary)
                    .frame(width: 28, height: 28)

                VStack(alignment: .leading, spacing: 3) {
                    Text(fileName)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(message.isCleared ? .secondary : .primary)
                        .lineLimit(1)
                        .truncationMode(.middle)

                    HStack(spacing: 8) {
                        if !fileExtensionText.isEmpty {
                            Text(fileExtensionText)
                        }
                        if !fileSizeText.isEmpty {
                            Text(fileSizeText)
                        }
                    }
                    .font(.caption)
                    .foregroundStyle(.secondary)
                }

                Spacer(minLength: 0)
            }
            .padding(12)
            .background(Color.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 10))
        }
        .buttonStyle(.plain)
    }

    // MARK: - Buttons
    
    @ViewBuilder
    private var copyActionIcon: some View {
        if copied {
            Image(systemName: "checkmark").font(.system(size: 14, weight: .medium))
        } else {
            Image("CopyOutline").resizable().frame(width: 16, height: 16)
        }
    }

    private var actionTargetSize: CGFloat {
        #if os(iOS)
        44
        #else
        18
        #endif
    }
    private var actionSpacing: CGFloat {
        #if os(iOS)
        0
        #else
        22
        #endif
    }

    private var copyTextButton: some View {
        Button {
            copyRecord()
        } label: {
            copyActionIcon
                .frame(width: actionTargetSize, height: actionTargetSize).contentShape(Rectangle())
                .foregroundStyle(copied ? .green : .secondary)
                .accessibilityLabel(Text(copied ? "message_bubble.copied" : "common.copy"))
        }
        .buttonStyle(.plain).disabled(!canCopyRecord)
    }

    private var copyImageButton: some View {
        Button {
            if let urlStr = message.imageUrl, let url = URL(string: urlStr) {
                self.copyImage(from: url)
            }
        } label: {
            copyActionIcon
                .frame(width: actionTargetSize, height: actionTargetSize).contentShape(Rectangle())
                .foregroundStyle(copied ? .green : .secondary)
                .accessibilityLabel(Text(copied ? "message_bubble.copied" : "common.copy"))
        }
        .buttonStyle(.plain)
    }

    private var downloadImageButton: some View {
        Button {
            Task { await saveRecordImage() }
        } label: {
            saveIconLabel
                .frame(width: actionTargetSize, height: actionTargetSize).contentShape(Rectangle())
                .accessibilityLabel(Text("common.save"))
        }
        .buttonStyle(.plain)
        .disabled(saveStatus == .saving || resolvingImageSave)
    }

    private var downloadFileButton: some View {
        Button {
            guard let urlString = message.fileUrl, let url = URL(string: urlString) else { return }
            Task { await saveFile(from: url, suggestedFileName: fileName) }
        } label: {
            saveIconLabel
                .frame(width: actionTargetSize, height: actionTargetSize).contentShape(Rectangle())
                .accessibilityLabel(Text("common.save"))
        }
        .buttonStyle(.plain)
        .disabled(saveStatus == .saving)
    }

    private var saveIconLabel: some View {
        Group {
            switch saveStatus {
            case .none:
                Image("DownloadOutline").resizable().frame(width: 16, height: 16)
                    .foregroundStyle(.secondary)
            case .saving:
                ProgressView().scaleEffect(0.6)
            case .success:
                Image(systemName: "checkmark")
                    .foregroundStyle(.green)
            case .error:
                Image(systemName: "xmark.circle")
                    .foregroundStyle(.red)
            }
        }
        .font(.system(size: 16))
    }

    private var clearButton: some View {
        Button {
            onClear()
        } label: {
            Image(systemName: message.isCleared ? "checkmark.circle.fill" : "checkmark.circle")
                .font(.system(size: 16))
                .foregroundStyle(.secondary)
                .frame(width: actionTargetSize, height: actionTargetSize).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isUpdatingCompletion)
        .accessibilityIdentifier("record-completion-" + message.id)
        .accessibilityLabel(Text(message.isCleared ? "message_bubble.mark_incomplete" : "message_bubble.mark_complete"))
        .help(Text(message.isCleared ? "message_bubble.mark_incomplete" : "message_bubble.mark_complete"))
    }

    private var systemImageNameForFile: String {
        switch fileExtensionText.lowercased() {
        case "pdf":
            return "doc.richtext"
        case "xls", "xlsx", "csv":
            return "tablecells"
        case "ppt", "pptx":
            return "chart.bar.doc.horizontal"
        case "zip":
            return "archivebox"
        default:
            return "doc"
        }
    }

    // MARK: - Helper Methods
    
    private var copyContent: (text: String, ids: [String]) {
        let source = caption
        if !MarkdownImageCandidate.containsImageSyntax(source) && source.range(of: "synca-image:", options: .caseInsensitive) == nil {
            return (source.trimmingCharacters(in: .whitespacesAndNewlines), composition?.imageIDs ?? [])
        }
        let parsed = MarkdownImageCandidate.containsImageSyntax(source) ? MarkdownParser.shared.parse(source)
            : MarkdownDocument(version: 1, type: "root", plain: true, children: [])
        let result = parsed.clipboardContent(from: source)
        return (result.text, result.ids + (composition?.imageIDs ?? []))
    }
    private var isSingleImageRecord: Bool {
        if message.type == .image { return true }
        guard message.type == .text else { return false }
        let content = copyContent
        return content.text.isEmpty && content.ids.count == 1
    }

    private var showsInlineLibraryAction: Bool {
        #if os(iOS)
        return !isSingleImageRecord
        #else
        return true
        #endif
    }

    private func saveRecordImage() async {
        guard saveStatus != .saving, !resolvingImageSave, APIClient.shared.currentUserId == message.userId else { return }
        resolvingImageSave = true
        defer { resolvingImageSave = false }
        if message.type == .image, let value = message.imageUrl, let url = URL(string: value) {
            await saveImage(from: url)
            return
        }
        let content = copyContent
        guard content.text.isEmpty, content.ids.count == 1 else { return }
        let store = ScratchpadStore.shared(account: message.userId)
        await store.loadPreviewImages()
        guard APIClient.shared.currentUserId == message.userId else { return }
        guard let asset = store.images.first(where: { $0.id.lowercased() == content.ids[0].lowercased() }),
              !asset.isAttachmentExpired, let url = store.previewImageURL(id: asset.id) else {
            SyncManager.shared.showErrorFeedback(String(syncaLocalized: "photo_save.failed"))
            return
        }
        await saveImage(from: url, asset: asset)
    }

    private var canCopyRecord: Bool { !copyContent.text.isEmpty || copyContent.ids.count == 1 }
    private func copyRecord() {
        let value = copyContent
        if !value.text.isEmpty {
            copyText(value.text)
            withAnimation { copied = true }
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { copied = false }
        } else if value.ids.count == 1, APIClient.shared.currentUserId == message.userId {
            Task {
                let store = ScratchpadStore.shared(account: message.userId)
                await store.loadPreviewImages()
                guard APIClient.shared.currentUserId == message.userId,
                      let asset = store.images.first(where: { $0.id.lowercased() == value.ids[0] }), !asset.isAttachmentExpired,
                      let url = store.previewImageURL(id: asset.id) else {
                    SyncManager.shared.showErrorFeedback(String(syncaLocalized: "message_bubble.copy_image_failed")); return
                }
                copyImage(from: url, asset: asset)
            }
        }
    }

    private func copyText(_ text: String) {
        #if os(iOS)
        UIPasteboard.general.string = text
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        UIAccessibility.post(notification: .announcement, argument: String(syncaLocalized: "message_bubble.copied"))
        #elseif os(macOS)
        let pb = NSPasteboard.general
        pb.clearContents()
        pb.setString(text, forType: .string)
        #endif
    }

    private func copyImage(from url: URL, asset: SyncaMessage? = nil) {
        let asset = asset ?? message
        guard !asset.isAttachmentExpired, let session = try? APIClient.shared.attachmentSession(for: url) else { return }
        if let cachedData = ImageCache.getCachedData(for: url, authorizationToken: APIClient.shared.token) {
            finishCopyingImage(cachedData, operationID: nil)
            return
        }

        let operationID = SyncManager.shared.beginProgressFeedback(
            String(syncaLocalized: "message_bubble.copying_image", bundle: .main)
        )
        Task {
            do {
                let data = try await ImageCache.loadData(
                    for: url,
                    authorizationToken: APIClient.shared.token
                )
                guard APIClient.shared.isCurrentSession(session), !asset.isAttachmentExpired else { return }
                finishCopyingImage(data, operationID: operationID)
            } catch {
                SyncManager.shared.showErrorFeedback(
                    String(syncaLocalized: "message_bubble.copy_image_failed", bundle: .main),
                    for: operationID
                )
                print("Copy image failed: \(error)")
            }
        }
    }

    private func finishCopyingImage(_ data: Data, operationID: UUID?) {
        guard ImageClipboard.write(data) else {
            SyncManager.shared.showErrorFeedback(
                String(syncaLocalized: "message_bubble.copy_image_failed", bundle: .main),
                for: operationID
            )
            print("Copy image failed: unsupported image data")
            return
        }

        SyncManager.shared.showSuccessFeedback(
            String(syncaLocalized: "message_bubble.image_copied", bundle: .main),
            for: operationID
        )
        withAnimation { copied = true }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { copied = false }
    }

    private func saveImage(from url: URL, asset: SyncaMessage? = nil) async {
        #if os(macOS)
        if SettingsManager.shared.asksForDownloadLocation { await saveImageAs(from: url); return }
        #endif
        guard saveStatus != .saving else { return }
        saveStatus = .saving
        do {
            guard !(asset ?? message).isAttachmentExpired else { throw APIError.attachmentExpired }
            let localURL = try await downloadToLocalFile(url: url, suggestedFileName: url.lastPathComponent)
            guard APIClient.shared.currentUserId == message.userId, !(asset ?? message).isAttachmentExpired else {
                throw APIError.attachmentExpired
            }
            #if os(iOS)
            try await PhotoLibrarySaver.saveImage(at: localURL)
            PhotoLibrarySaver.announce(success: true)
            withAnimation { saveStatus = .success }
            #elseif os(macOS)
            let defaultURL = SettingsManager.shared.macOSDefaultSavePath ??
                FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first!
            let fileURL = try SettingsManager.shared.withSecurityScopedAccess(to: defaultURL) {
                let destination = AttachmentFileName.availableURL(in: defaultURL, suggestedName: url.lastPathComponent)
                try FileManager.default.copyItem(at: localURL, to: destination)
                return destination
            }
            NSWorkspace.shared.activateFileViewerSelecting([fileURL])
            withAnimation { saveStatus = .success }
            #endif
        } catch {
            print("Save image failed: \(error)")
            
            #if os(macOS)
            if SaveFailurePresentation.requiresFolderAuthorization(error) {
                saveStatus = .none
                requestMacSaveFolderAuthorization {
                    Task { await self.saveImage(from: url) }
                }
            } else {
                saveStatus = .error
                showMacSaveFailedAlert(error: error, messageKey: "message_bubble.save_image_failed_message")
            }
            #else
            saveStatus = .error
            photoSaveError = (error as? PhotoLibrarySaver.SaveError)?.localizedDescription
                ?? String(syncaLocalized: "photo_save.failed", bundle: .main)
            PhotoLibrarySaver.announce(success: false)
            #endif
        }
        
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
            saveStatus = .none
        }
    }

    private func saveFile(from url: URL, suggestedFileName: String) async {
        #if os(macOS)
        if SettingsManager.shared.asksForDownloadLocation { await saveFileAs(from: url, suggestedFileName: suggestedFileName); return }
        #endif
        saveStatus = .saving
        do {
            let localURL = try await downloadToLocalFile(url: url, suggestedFileName: suggestedFileName)
            #if os(iOS)
            presentShareSheet(for: localURL)
            withAnimation { saveStatus = .success }
            #elseif os(macOS)
            let defaultURL = SettingsManager.shared.macOSDefaultSavePath ?? 
                FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first!
            let saveURL = try SettingsManager.shared.withSecurityScopedAccess(to: defaultURL) {
                let destination = AttachmentFileName.availableURL(in: defaultURL, suggestedName: suggestedFileName)
                try FileManager.default.copyItem(at: localURL, to: destination)
                return destination
            }
            NSWorkspace.shared.activateFileViewerSelecting([saveURL])
            withAnimation { saveStatus = .success }
            #endif
        } catch {
            print("Save file failed: \(error)")
            
            #if os(macOS)
            if SaveFailurePresentation.requiresFolderAuthorization(error) {
                saveStatus = .none
                requestMacSaveFolderAuthorization {
                    Task { await self.saveFile(from: url, suggestedFileName: suggestedFileName) }
                }
            } else {
                saveStatus = .error
                showMacSaveFailedAlert(error: error, messageKey: "message_bubble.save_file_failed_message")
            }
            #else
            saveStatus = .error
            #endif
        }
        
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
            saveStatus = .none
        }
    }

    private func openFile(from url: URL, suggestedFileName: String) async {
        let needsDownload = !AttachmentCache.isCached(url, suggestedFileName: suggestedFileName)
        if needsDownload {
            saveStatus = .saving
        }
        do {
            let localURL = try await downloadToLocalFile(url: url, suggestedFileName: suggestedFileName)
            #if os(iOS)
            presentShareSheet(for: localURL)
            #elseif os(macOS)
            NSWorkspace.shared.open(localURL)
            #endif
            if needsDownload {
                withAnimation { saveStatus = .success }
            }
        } catch {
            print("Open file failed: \(error)")
            saveStatus = .error
        }

        if needsDownload || saveStatus == .error {
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                saveStatus = .none
            }
        }
    }

    #if os(macOS)
    @MainActor
    private func showMacSaveFailedAlert(error: Error, messageKey: String) {
        let alert = NSAlert()
        alert.messageText = String(syncaLocalized: "message_bubble.save_failed_title", bundle: .main)
        alert.informativeText = AppLocalization.string(messageKey)
            .replacingOccurrences(of: "%@", with: error.localizedDescription)
        alert.alertStyle = .warning
        alert.addButton(withTitle: String(syncaLocalized: "common.ok", bundle: .main))
        alert.runModal()
    }

    @MainActor
    private func requestMacSaveFolderAuthorization(retry: @escaping () -> Void) {
        let defaultFolder = SettingsManager.shared.macOSDefaultSavePath?.lastPathComponent
            ?? String(syncaLocalized: "message_bubble.save_default_folder", bundle: .main)
        let alert = NSAlert()
        alert.messageText = String(syncaLocalized: "message_bubble.save_authorization_title", bundle: .main)
        alert.informativeText = String(syncaLocalized: "message_bubble.save_authorization_message", bundle: .main)
            .replacingOccurrences(of: "%@", with: defaultFolder)
        alert.alertStyle = .informational
        alert.addButton(withTitle: String(syncaLocalized: "message_bubble.save_authorize_button", bundle: .main))
        alert.addButton(withTitle: String(syncaLocalized: "common.cancel", bundle: .main))

        guard alert.runModal() == .alertFirstButtonReturn else {
            return
        }

        let openPanel = NSOpenPanel()
        openPanel.message = String(syncaLocalized: "message_bubble.save_authorization_panel_message", bundle: .main)
        openPanel.prompt = String(syncaLocalized: "message_bubble.save_authorization_panel_prompt", bundle: .main)
        openPanel.canChooseFiles = false
        openPanel.canChooseDirectories = true
        openPanel.canCreateDirectories = true
        openPanel.directoryURL = SettingsManager.shared.macOSDefaultSavePath
        if openPanel.runModal() == .OK, let folderURL = openPanel.url {
            SettingsManager.shared.setMacOSDefaultSavePath(folderURL)
            retry()
        }
    }

    private func showInFinder(url: URL) {
        Task {
            if let localURL = try? await downloadToTemp(url: url) {
                NSWorkspace.shared.activateFileViewerSelecting([localURL])
            }
        }
    }

    private func showInFinder(url: URL, suggestedFileName: String) {
        Task {
            let needsDownload = !AttachmentCache.isCached(url, suggestedFileName: suggestedFileName)
            if needsDownload {
                saveStatus = .saving
            }
            do {
                let localURL = try await downloadToLocalFile(url: url, suggestedFileName: suggestedFileName)
                NSWorkspace.shared.activateFileViewerSelecting([localURL])
                if needsDownload {
                    withAnimation { saveStatus = .success }
                }
            } catch {
                print("Show in Finder failed: \(error)")
                saveStatus = .error
            }

            if needsDownload || saveStatus == .error {
                DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                    saveStatus = .none
                }
            }
        }
    }
    
    private func openWithPreview(url: URL) {
        Task {
            if let localURL = try? await downloadToTemp(url: url) {
                NSWorkspace.shared.open(localURL)
            }
        }
    }

    private func downloadToTemp(url: URL) async throws -> URL {
        try await downloadToLocalFile(url: url, suggestedFileName: url.lastPathComponent)
    }

    private func downloadToLocalFile(url: URL, suggestedFileName: String) async throws -> URL {
        guard !message.isAttachmentExpired else { throw APIError.attachmentExpired }
        _ = try APIClient.shared.attachmentSession(for: url)
        if let cachedURL = AttachmentCache.cachedFileURL(for: url, suggestedFileName: suggestedFileName) {
            return cachedURL
        }

        let downloadURL = try await APIClient.shared.downloadAttachment(from: url)
        defer { try? FileManager.default.removeItem(at: downloadURL) }
        guard !message.isAttachmentExpired else { throw APIError.attachmentExpired }
        return try AttachmentCache.saveDownloadedFile(downloadURL, for: url, suggestedFileName: suggestedFileName)
    }

    private func saveImageAs(from url: URL) async {
        guard saveStatus != .saving else { return }
        saveStatus = .saving
        do {
            let localURL = try await downloadToLocalFile(url: url, suggestedFileName: url.lastPathComponent)
            await MainActor.run {
                let panel = NSSavePanel()
                panel.nameFieldStringValue = url.lastPathComponent
                panel.title = String(syncaLocalized: "message_bubble.save_as", bundle: .main)
                panel.prompt = String(syncaLocalized: "common.save", bundle: .main)
                panel.canCreateDirectories = true
                if let defaultDirectory = SettingsManager.shared.macOSDefaultSavePath {
                    panel.directoryURL = defaultDirectory
                }

                if panel.runModal() == .OK, let saveURL = panel.url {
                    let parentURL = saveURL.deletingLastPathComponent()
                    SettingsManager.shared.setMacOSDefaultSavePath(parentURL)
                    do {
                        try? FileManager.default.removeItem(at: saveURL)
                        try FileManager.default.copyItem(at: localURL, to: saveURL)
                        NSWorkspace.shared.activateFileViewerSelecting([saveURL])
                        withAnimation { self.saveStatus = .success }
                    } catch {
                        print("Save Image As copy failed: \(error)")
                        withAnimation { self.saveStatus = .error }
                    }
                }
            }
        } catch {
            print("Save Image As failed: \(error)")
            await MainActor.run { saveStatus = .error }
        }
        
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
            saveStatus = .none
        }
    }

    private func saveFileAs(from url: URL, suggestedFileName: String) async {
        guard saveStatus != .saving else { return }
        saveStatus = .saving
        do {
            let localURL = try await downloadToLocalFile(url: url, suggestedFileName: suggestedFileName)
            await MainActor.run {
                let panel = NSSavePanel()
                panel.nameFieldStringValue = suggestedFileName
                panel.title = String(syncaLocalized: "message_bubble.save_as", bundle: .main)
                panel.prompt = String(syncaLocalized: "common.save", bundle: .main)
                panel.canCreateDirectories = true
                if let defaultDirectory = SettingsManager.shared.macOSDefaultSavePath {
                    panel.directoryURL = defaultDirectory
                }

                if panel.runModal() == .OK, let saveURL = panel.url {
                    let parentURL = saveURL.deletingLastPathComponent()
                    SettingsManager.shared.setMacOSDefaultSavePath(parentURL)
                    do {
                        try? FileManager.default.removeItem(at: saveURL)
                        try FileManager.default.copyItem(at: localURL, to: saveURL)
                        NSWorkspace.shared.activateFileViewerSelecting([saveURL])
                        withAnimation { self.saveStatus = .success }
                    } catch {
                        print("Save File As copy failed: \(error)")
                        withAnimation { self.saveStatus = .error }
                    }
                }
            }
        } catch {
            print("Save File As failed: \(error)")
            await MainActor.run { saveStatus = .error }
        }

        DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
            saveStatus = .none
        }
    }
    #endif

    #if os(iOS)
    private func downloadToLocalFile(url: URL, suggestedFileName: String) async throws -> URL {
        guard !message.isAttachmentExpired else { throw APIError.attachmentExpired }
        _ = try APIClient.shared.attachmentSession(for: url)
        if let cachedURL = AttachmentCache.cachedFileURL(for: url, suggestedFileName: suggestedFileName) {
            return cachedURL
        }

        let downloadURL = try await APIClient.shared.downloadAttachment(from: url)
        defer { try? FileManager.default.removeItem(at: downloadURL) }
        guard !message.isAttachmentExpired else { throw APIError.attachmentExpired }
        return try AttachmentCache.saveDownloadedFile(downloadURL, for: url, suggestedFileName: suggestedFileName)
    }

    @MainActor
    private func presentShareSheet(for url: URL) {
        guard
            let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
            let root = scene.windows.first(where: \.isKeyWindow)?.rootViewController,
            let presenter = root.topMostPresentedViewController()
        else { return }

        let activity = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        if let popover = activity.popoverPresentationController {
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(
                x: presenter.view.bounds.midX,
                y: presenter.view.bounds.maxY - 44,
                width: 1,
                height: 1
            )
            popover.permittedArrowDirections = []
        }
        presenter.present(activity, animated: true)
    }
    #endif
}

#if os(iOS)
private extension UIViewController {
    func topMostPresentedViewController() -> UIViewController? {
        if let presentedViewController {
            return presentedViewController.topMostPresentedViewController()
        }
        if let navigationController = self as? UINavigationController {
            return navigationController.visibleViewController?.topMostPresentedViewController()
        }
        if let tabBarController = self as? UITabBarController {
            return tabBarController.selectedViewController?.topMostPresentedViewController()
        }
        return self
    }
}
#endif

// MARK: - LinkTextView Implementation

#if os(iOS)
private struct InternalLinkTextView: UIViewRepresentable {
    let attributedText: NSAttributedString
    let maximumNumberOfLines: Int

    func makeUIView(context: Context) -> UITextView {
        // Use TextKit 1 from creation, matching the layout manager used for sizing.
        // Switching from TextKit 2 lazily during a measurement can defer long-text layout.
        let storage = NSTextStorage()
        let manager = NSLayoutManager()
        let container = NSTextContainer(size: .zero)
        storage.addLayoutManager(manager)
        manager.addTextContainer(container)
        let textView = UITextView(frame: .zero, textContainer: container)
        textView.isEditable = false
        textView.isSelectable = true
        textView.isScrollEnabled = false
        textView.backgroundColor = .clear
        textView.textContainerInset = .zero
        textView.textContainer.lineFragmentPadding = 0
        textView.adjustsFontForContentSizeCategory = true
        textView.dataDetectorTypes = []
        // Keep system link actions without fetching a remote webpage preview.
        textView.delegate = context.coordinator
        textView.linkTextAttributes = [
            .foregroundColor: UIColor.link,
            .underlineStyle: NSUnderlineStyle.single.rawValue
        ]
        return textView
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, UITextViewDelegate {
        @available(iOS 17.0, *)
        func textView(_ textView: UITextView, menuConfigurationFor textItem: UITextItem,
                      defaultMenu: UIMenu) -> UITextItem.MenuConfiguration? {
            // Only suppress URL previews; attachment/tag menus keep system behavior.
            if case .link = textItem.content {
                return UITextItem.MenuConfiguration(preview: nil, menu: defaultMenu)
            }
            return UITextItem.MenuConfiguration(preview: .default, menu: defaultMenu)
        }
    }

    func updateUIView(_ uiView: UITextView, context: Context) {
        configure(uiView)
    }

    private func configure(_ uiView: UITextView) {
        let linesChanged = uiView.textContainer.maximumNumberOfLines != maximumNumberOfLines
        let textChanged = uiView.attributedText != attributedText
        guard linesChanged || textChanged else { return }
        uiView.textContainer.maximumNumberOfLines = maximumNumberOfLines
        uiView.textContainer.lineBreakMode = maximumNumberOfLines == 0 ? .byWordWrapping : .byTruncatingTail
        if textChanged { uiView.attributedText = attributedText }
        uiView.layoutManager.invalidateLayout(forCharacterRange: NSRange(location: 0, length: attributedText.length), actualCharacterRange: nil)
        uiView.invalidateIntrinsicContentSize()
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextView, context: Context) -> CGSize? {
        let targetWidth = proposal.width ?? uiView.bounds.width
        guard targetWidth > 0 else { return nil }
        // SwiftUI may measure before updateUIView; never return the previous line limit's height.
        configure(uiView)
        uiView.textContainer.size = CGSize(width: targetWidth, height: .greatestFiniteMagnitude)
        uiView.layoutManager.ensureLayout(for: uiView.textContainer)
        return CGSize(width: targetWidth, height: ceil(uiView.layoutManager.usedRect(for: uiView.textContainer).maxY))
    }
}
#endif



/// A cross-platform wrapper for a linkable text view.
struct LinkTextView: View {
    let attributedText: NSAttributedString
    var maximumNumberOfLines: Int = 0

    var body: some View {
        #if os(iOS)
        InternalLinkTextView(attributedText: attributedText, maximumNumberOfLines: maximumNumberOfLines)
        #else
        EmptyView()
        #endif
    }
}

/// Render an original-color image because native menu labels do not preserve custom view tint.
struct CategoryColorDot: View {
    let color: MessageCategoryColor
    let hex: String?
    var image: Image {
        #if os(macOS)
        let image = NSImage(size: NSSize(width: 8, height: 8))
        image.lockFocus()
        NSColor(categoryDisplayColor(color, hex: hex)).setFill()
        NSBezierPath(ovalIn: NSRect(x: 0, y: 0, width: 8, height: 8)).fill()
        image.unlockFocus()
        image.isTemplate = false
        return Image(nsImage: image).renderingMode(.original)
        #else
        let image = UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8)).image { _ in
            UIColor(categoryDisplayColor(color, hex: hex)).setFill()
            UIBezierPath(ovalIn: CGRect(x: 0, y: 0, width: 8, height: 8)).fill()
        }
        return Image(uiImage: image).renderingMode(.original)
        #endif
    }
    var body: some View { image.resizable().frame(width: 8, height: 8) }
}

struct DeadlineEditor: View {
    let calendar: TaskCalendar
    let value: String?
    let save: (String?) async throws -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var draft: DeadlineDraft
    @State private var busy = false
    @State private var failed = false
    #if os(iOS)
    @State private var showingTime = false
    @ScaledMetric(relativeTo: .subheadline) private var shortcutWidth = 104
    #endif

    init(calendar: TaskCalendar, value: String?, save: @escaping (String?) async throws -> Void) {
        self.calendar = calendar
        self.value = value
        self.save = save
        _draft = State(initialValue: DeadlineDraft(value: value, today: calendar.today))
    }
    private func submit(_ next: String?) {
        guard !busy else { return }
        busy = true
        Task {
            do { try await save(next); dismiss() }
            catch { failed = true; busy = false }
        }
    }
    #if os(iOS)
    private var timeRow: some View {
        HStack(spacing: 0) {
            Button {
                draft.timed = true
                withAnimation { showingTime.toggle() }
            } label: {
                HStack {
                    Label { Text("agenda.timeLabel") } icon: {
                        Image(systemName: "clock").foregroundStyle(Color.primary)
                    }
                    Spacer()
                    if draft.timed {
                        Text(draft.date, style: .time).monospacedDigit().foregroundStyle(Color.primary)
                    } else {
                        Text("agenda.unset").foregroundStyle(.secondary)
                    }
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }.buttonStyle(.plain)
            if draft.timed {
                Button {
                    withAnimation {
                        draft.timed = false
                        showingTime = false
                    }
                } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityLabel("agenda.clearTime")
            }
        }
    }

    private var shortcuts: some View {
        let selected = draft.shortcut(in: calendar)
        let accent = Color("AccentColor")
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: 6) {
                shortcutButtons(selected: selected, accent: accent, singleLine: true)
            }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: shortcutWidth), spacing: 6)], spacing: 6) {
                shortcutButtons(selected: selected, accent: accent, singleLine: false)
            }
        }
    }

    private func shortcutButtons(selected: String?, accent: Color, singleLine: Bool) -> some View {
        ForEach(TaskCalendar.quickRanges, id: \.self) { key in
            let active = selected == key
            Button {
                draft.select(key, in: calendar)
            } label: {
                Text(AppLocalization.string("agenda." + key))
                    .font(.subheadline).fixedSize(horizontal: singleLine, vertical: true)
                    .foregroundStyle(active ? accent : Color.primary)
                    .frame(minWidth: 44, maxWidth: .infinity, minHeight: 44)
                    .background(active ? accent.opacity(0.14) : Color(uiColor: .tertiarySystemFill),
                                in: RoundedRectangle(cornerRadius: 12))
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(active ? .isSelected : [])
            .disabled(calendar.quickDeadline(key, time: nil) == nil)
        }
    }
    #else
    private func shortcut(_ key: String) -> some View {
        Button {
            if let deadline = calendar.quickDeadline(key, time: draft.timed ? draft.date : nil) {
                submit(deadline)
            }
        } label: {
            Text(AppLocalization.string("agenda." + key))
                .fixedSize(horizontal: true, vertical: false)
                .frame(maxWidth: .infinity, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.borderless)
        .disabled(calendar.quickDeadline(key, time: nil) == nil)
    }
    #endif
    var body: some View {
        NavigationStack {
            Form {
                #if os(iOS)
                Section {
                    DatePicker(selection: Binding(get: { draft.date }, set: { draft.selectDate($0) }), displayedComponents: .date) {
                        Label("agenda.dateLabel", systemImage: "calendar").foregroundStyle(.primary)
                    }
                    timeRow
                    if showingTime {
                        DatePicker("agenda.timeLabel", selection: $draft.date, displayedComponents: .hourAndMinute)
                            .datePickerStyle(.wheel).labelsHidden()
                            .listRowInsets(EdgeInsets())
                    }
                }
                Section {
                    shortcuts
                        // Keep the buttons clear of the grouped form's corner mask.
                        .padding(.vertical, 12)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                }
                if value != nil {
                    Button("agenda.remove", role: .destructive) { submit(nil) }
                        .frame(maxWidth: .infinity)
                }
                #else
                Section {
                    DatePicker("agenda.due", selection: $draft.date, displayedComponents: .date)
                    Toggle("agenda.time", isOn: $draft.timed)
                    if draft.timed { DatePicker("agenda.time", selection: $draft.date, displayedComponents: .hourAndMinute) }
                } footer: { Text(calendar.zone) }
                Section {
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 6) {
                            ForEach(TaskCalendar.quickRanges, id: \.self) { key in
                                shortcut(key).frame(minWidth: 44)
                            }
                        }
                        VStack(spacing: 4) {
                            ForEach(TaskCalendar.quickRanges, id: \.self) { key in
                                shortcut(key)
                            }
                        }
                    }
                    .listRowInsets(EdgeInsets(top: 4, leading: 8, bottom: 4, trailing: 8))
                }
                if value != nil {
                    Button("agenda.remove", role: .destructive) { submit(nil) }
                }
                #endif
                if failed { Text("agenda.failed").foregroundStyle(.red).accessibilityAddTraits(.isStaticText) }
            }
            .environment(\.timeZone, TimeZone(secondsFromGMT: 0)!)
            .navigationTitle("agenda.due")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("common.cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("common.ok") { submit(draft.deadline) }
                }
            }
            .disabled(busy)
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        #endif
        .tint(Color.primary)
        .interactiveDismissDisabled(busy)
    }
}
