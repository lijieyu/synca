import SwiftUI
import PhotosUI

struct ScratchpadView: View {
    @StateObject private var store: ScratchpadStore
    private let searchQuery: String
    private let searchRequest: UUID?
    private let onDismissSearch: () -> Void
    #if os(iOS)
    @StateObject private var commands = NoteEditorCommands()
    @State private var photos: [PhotosPickerItem] = []
    @State private var choosingPhotos = false
    @State private var showStatusError = false
    @State private var manualFeedback: String?
    @State private var savingManually = false
    @State private var bookmark: ScratchImageBookmark?
    @State private var previewAsset: SyncaMessage?
    @State private var hiddenSearch: UUID?
    @State private var searchOffset: CGFloat = 0
    @State private var searchIndex = 0
    @State private var searchTotal = 0
    #endif
    @State private var preview = false
    @State private var selectedPhoto: PhotosPickerItem?
    @State private var showCopies = false
    @State private var showImages = false
    @State private var deleteCopy: String?
    @State private var deleteImage: String?
    @Environment(\.scenePhase) private var scenePhase
    init(account: String, searchQuery: String = "", searchRequest: UUID? = nil, onDismissSearch: @escaping () -> Void = {}) {
        _store = StateObject(wrappedValue: ScratchpadStore.shared(account: account))
        self.searchQuery = searchQuery
        self.searchRequest = searchRequest
        self.onDismissSearch = onDismissSearch
    }
    var body: some View {
        VStack(spacing: 0) {
            #if os(macOS)
            ViewThatFits(in: .horizontal) {
                HStack { controls; Spacer(); status }
                VStack(alignment: .leading) { controls; status }
            }.padding(.horizontal, 16).padding(.vertical, 10)
            Divider()
            #endif
            if store.remote != nil {
                VStack(alignment: .leading, spacing: 8) {
                    Text("scratch.conflict_detail").font(.callout)
                    HStack {
                        Button("scratch.use_cloud") { Task { await store.resolve(useLocal: false) } }
                        Button("scratch.use_local") { Task { await store.resolve(useLocal: true) } }
                        Button("scratch.copies") { showCopies = true; Task { await store.loadExtras() } }
                    }
                }.padding().background(.regularMaterial)
            }
            #if os(iOS)
            NoteEditorBridge(store: store, commands: commands, query: activeQuery, request: searchRequest,
                preview: { id in previewAsset = store.images.first { $0.id.lowercased() == id.lowercased() } },
                hits: { index,total in searchIndex = index; searchTotal = total }, avoidHit: { searchOffset = $0 },save: manualSave)
                .overlay(alignment: .topTrailing) {
                    if !activeQuery.isEmpty {
                        HStack(spacing: 0) {
                            Text("\(searchTotal == 0 ? 0 : searchIndex + 1)/\(searchTotal)").monospacedDigit().padding(.leading,12)
                            Button { commands.perform("move","-1") } label: { Image(systemName:"chevron.up").frame(minWidth:44,minHeight:44) }.accessibilityLabel(Text("scratch.previous"))
                            Button { commands.perform("move","1") } label: { Image(systemName:"chevron.down").frame(minWidth:44,minHeight:44) }.accessibilityLabel(Text("scratch.next"))
                            Button { hiddenSearch = searchRequest; commands.perform("search",""); onDismissSearch() } label: { Image(systemName:"xmark").frame(minWidth:44,minHeight:44) }.accessibilityLabel(Text("common.close"))
                        }.font(.callout).background(.regularMaterial,in:Capsule()).padding(6).padding(.top,searchOffset)
                    }
                }
            #else
            if let error = store.error { Text(error).font(.footnote).foregroundStyle(.secondary).padding(12).accessibilityAddTraits(.updatesFrequently) }
            if preview {
                ScrollView {
                    MarkdownDocumentView(source: store.draft.content,
                        taskBusy: store.previewTaskBusy, tasksEnabled: store.canEditPreview,
                        onToggleTask: { offset in
                            Task { if await store.toggleTask(offset: offset) { markdownTaskFeedback(success: true) } }
                        }, imageURL: { id in store.previewImageURL(id: id) })
                        .padding(16)
                }
            } else {
                TextEditor(text: Binding(get: { store.draft.content }, set: { store.edit(String($0.prefix(250000))) }))
                    .font(.body).padding(.horizontal, 12).padding(.vertical, 8)
                    .accessibilityLabel(Text("scratch.editor")).accessibilityIdentifier("scratch-editor")
            }
            #endif
        }
        .task {
            await store.sync(); await store.loadExtras()
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(5)) } catch { break }
                if scenePhase == .active { await store.sync() }
            }
        }
        .onChange(of: scenePhase) { phase in if phase == .active { Task { await store.sync(); await store.loadExtras() } } }
        #if os(iOS)
        .toolbar { noteToolbar }
        .background {
            Button(action:manualSave) { Text("scratch.saved") }
                .keyboardShortcut("s",modifiers:.command)
                .disabled(choosingPhotos || showCopies || previewAsset != nil)
                .frame(width:0,height:0).opacity(0).accessibilityHidden(true)
        }
        .alert(Text("scratch.title"),isPresented:$showStatusError) { Button("common.done") {} } message: { Text(store.error ?? "") }
        .photosPicker(isPresented: $choosingPhotos, selection: $photos, maxSelectionCount: 12, selectionBehavior: .ordered, matching: .images)
        .onChange(of: photos) { items in
            guard !items.isEmpty, let bookmark, store.beginImageInsertion(bookmark) else { return }
            Task {
                var ids: [String] = []
                for item in items {
                    if let data = try? await item.loadTransferable(type: Data.self), let image = await store.uploadAsset(data,insertion:bookmark.id) { ids.append(image.id) }
                    else { store.error = String(syncaLocalized: "scratch.upload_error"); break }
                }
                await commands.insert(bookmark.id,ids:ids,store:store)
                photos = []; self.bookmark = nil
            }
        }
        .fullScreenCover(item: $previewAsset) { asset in ImagePreviewView(messages: [asset], initialIndex: 0) }
        #else
        .onChange(of: selectedPhoto) { photo in
            guard let photo else { return }
            Task {
                if let data = try? await photo.loadTransferable(type: Data.self) { await store.upload(data) }
                else { store.error = String(syncaLocalized: "scratch.upload_error") }
                selectedPhoto = nil
            }
        }
        .sheet(isPresented: $showImages) { imagesSheet }
        #endif
        .sheet(isPresented: $showCopies) { copiesSheet }
    }
    #if os(iOS)
    private var activeQuery: String { searchRequest != nil && hiddenSearch == searchRequest ? "" : searchQuery }
    private func manualSave() {
        guard !savingManually else { return }
        savingManually = true
        Task {
            let saved = await store.saveNow()
            let result = saved ? String(syncaLocalized:"scratch.saved") : store.error ?? String(syncaLocalized:"scratch.finish_current")
            manualFeedback = result
            UINotificationFeedbackGenerator().notificationOccurred(saved ? .success : .warning)
            UIAccessibility.post(notification:.announcement,argument:result)
            try? await Task.sleep(for:.seconds(2))
            savingManually = false
            manualFeedback = nil
        }
    }
    @ToolbarContentBuilder private var noteToolbar: some ToolbarContent {
        ToolbarItem(placement: .principal) {
            VStack(spacing: 0) {
                if let raw = store.draft.updatedAt, let date = (try? Date(raw, strategy: .iso8601.time(includingFractionalSeconds: true))) ?? (try? Date(raw, strategy: .iso8601)) {
                    Text(date, format: .dateTime.month().day().hour().minute()).font(.caption).foregroundStyle(.secondary).accessibilityIdentifier("scratch-save-status")
                }
                if let notice = manualFeedback { Text(notice).font(.caption2).lineLimit(1) }
                else if let error = store.error {
                    Button { showStatusError = true } label: {
                        Label(error,systemImage:"exclamationmark.circle").font(.caption2).lineLimit(1)
                    }.accessibilityAddTraits(.updatesFrequently)
                }
            }
        }
        ToolbarItem(placement: .topBarTrailing) {
            Button {
                Task {
                    guard let position = await commands.bookmark() else { store.error = String(syncaLocalized: "scratch.editor_error"); return }
                    bookmark = position
                    choosingPhotos = true
                }
            } label: {
                if store.insertingImages { ProgressView().controlSize(.small) }
                else { Image(systemName:"photo.badge.plus") }
            }.disabled(store.insertingImages || store.remote != nil)
             .accessibilityLabel(Text("scratch.image"))
        }
    }
    #endif
    private var status: some View { Text(LocalizedStringKey(store.status)).font(.caption).foregroundStyle(.secondary).accessibilityIdentifier("scratch-save-status") }
    private var controls: some View {
        HStack(spacing: 12) {
            Picker("scratch.edit", selection: $preview) {
                Text("scratch.edit").tag(false); Text("scratch.preview").tag(true)
            }.pickerStyle(.segmented).frame(maxWidth: 230)
            PhotosPicker(selection: $selectedPhoto, matching: .images) { Image(systemName: "photo.badge.plus").frame(minWidth: 44, minHeight: 44) }
                .disabled(store.uploading).accessibilityLabel(Text(store.uploading ? "scratch.uploading" : "scratch.image"))
            Menu {
                Button("scratch.copies", systemImage: "clock.arrow.circlepath") { showCopies = true; Task { await store.loadExtras() } }
                Button("scratch.images", systemImage: "photo.on.rectangle") { showImages = true; Task { await store.loadExtras() } }
            } label: { Image(systemName: "ellipsis.circle").frame(minWidth: 44, minHeight: 44) }.accessibilityLabel(Text("scratch.copies"))
        }
    }
    @ViewBuilder private func image(_ id: String) -> some View {
        if let asset = store.images.first(where: { $0.id == id }), let value = asset.imageUrl, let url = URL(string: value) {
            CachedAsyncImage(url: url) { phase in
                if let image = phase.image { image.resizable().scaledToFit().frame(maxHeight: 480) }
                else { Image(systemName: "photo").foregroundStyle(.secondary).frame(height: 64) }
            }.accessibilityLabel(Text("scratch.image"))
        } else { Image(systemName: "photo").foregroundStyle(.secondary).accessibilityLabel(Text("scratch.image")) }
    }
    private var copiesSheet: some View {
        NavigationStack {
            List {
                if store.copies.isEmpty { Text("scratch.no_copies").foregroundStyle(.secondary) }
                ForEach(store.copies) { copy in
                    VStack(alignment: .leading, spacing: 10) {
                        Text(copy.createdAt).font(.caption).foregroundStyle(.secondary)
                        Text(copy.content).lineLimit(8)
                        HStack {
                            Button("scratch.restore") { if store.restore(copy) { showCopies = false } }
                            Spacer()
                            Button("common.delete", role: .destructive) { deleteCopy = copy.id }
                        }.buttonStyle(.borderless)
                    }.padding(.vertical, 8)
                }
            }.navigationTitle(Text("scratch.copies"))
             .toolbar { ToolbarItem(placement: .confirmationAction) { Button("common.done") { showCopies = false } } }
             .confirmationDialog(Text("scratch.delete_copy"), isPresented: Binding(get: { deleteCopy != nil }, set: { if !$0 { deleteCopy = nil } })) {
                 Button("common.delete", role: .destructive) { if let id = deleteCopy { Task { await store.deleteCopy(id) } }; deleteCopy = nil }
             }
        }.frame(minWidth: 300, minHeight: 400)
    }
    private var imagesSheet: some View {
        NavigationStack {
            List(store.images) { asset in
                VStack(alignment: .leading) {
                    image(asset.id).frame(maxHeight: 140)
                    HStack {
                        Button("scratch.insert") { store.edit(store.draft.content + "\n![](synca-image:\(asset.id))\n"); showImages = false }
                        Spacer()
                        Button("common.delete", role: .destructive) { deleteImage = asset.id }.disabled(store.draft.dirty)
                    }.buttonStyle(.borderless)
                }
            }.navigationTitle(Text("scratch.images"))
             .toolbar { ToolbarItem(placement: .confirmationAction) { Button("common.done") { showImages = false } } }
             .confirmationDialog(Text("scratch.delete_image"), isPresented: Binding(get: { deleteImage != nil }, set: { if !$0 { deleteImage = nil } })) {
                 Button("common.delete", role: .destructive) { if let id = deleteImage { Task { await store.deleteImage(id) } }; deleteImage = nil }
             }
        }.frame(minWidth: 300, minHeight: 400)
    }
}
