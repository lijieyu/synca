import SwiftUI
import ImageIO
import UniformTypeIdentifiers

/// A retry reuses the first destination and upload ID. Editing the payload starts a new mutation.
struct CompositionDraft {
    struct Item: Identifiable {
        let id = UUID()
        let data: Data
    }
    struct Attempt {
        let id: UUID
        let text: String
        let images: [Data]
        let categoryId: String?
        let isCollected: Bool
        fileprivate let itemIDs: Set<UUID>
        fileprivate let revision: UUID
    }
    enum ValidationError: LocalizedError {
        case images, totalSize
        var errorDescription: String? {
            switch self {
            case .images: String(syncaLocalized: "message_edit.image_invalid")
            case .totalSize: String(syncaLocalized: "composition.total_size")
            }
        }
    }
    private(set) var items: [Item] = []
    private var revision = UUID()
    private var attempt: Attempt?

    mutating func append(_ data: [Data]) throws {
        guard !data.isEmpty else { return }
        guard items.count + data.count <= RecordComposition.maximumImages,
              data.allSatisfy({ bytes in
                  guard !bytes.isEmpty, bytes.count <= PendingFileUpload.maxImageSize,
                        let source = CGImageSourceCreateWithData(bytes as CFData, nil),
                        let type = CGImageSourceGetType(source),
                        let ext = UTType(type as String)?.preferredFilenameExtension else { return false }
                  return PendingFileUpload.supportedImageExtensions.contains(ext.lowercased())
              }) else { throw ValidationError.images }
        let total = items.reduce(0) { $0 + $1.data.count } + data.reduce(0) { $0 + $1.count }
        guard RecordComposition.canAppendBytes(total, to: 0) else { throw ValidationError.totalSize }
        items.append(contentsOf: data.map { Item(data: $0) })
        revision = UUID()
    }

    mutating func remove(at index: Int) {
        guard items.indices.contains(index) else { return }
        items.remove(at: index)
        revision = UUID()
        if items.isEmpty { attempt = nil }
    }

    mutating func beginSend(text: String, categoryId: String?, isCollected: Bool) -> Attempt {
        if let attempt, attempt.revision == revision, attempt.text == text { return attempt }
        // Navigating while a failed draft is still present must not redirect its retry.
        let destination = attempt.map { ($0.categoryId, $0.isCollected) } ?? (categoryId, isCollected)
        let next = Attempt(id: UUID(), text: text, images: items.map(\.data), categoryId: destination.0,
                           isCollected: destination.1, itemIDs: Set(items.map(\.id)), revision: revision)
        attempt = next
        return next
    }

    mutating func finish(_ completed: Attempt, currentText: String) -> Bool {
        guard attempt?.id == completed.id else { return false }
        // A paste can finish while the request is in flight, even with the same image bytes.
        items.removeAll { completed.itemIDs.contains($0.id) }
        attempt = nil
        revision = UUID()
        return currentText == completed.text
    }
}

#if os(iOS)
struct CompositionDraftImages: View {
    let items: [CompositionDraft.Item]
    let onRemove: (Int) -> Void
    private struct Preview: Identifiable {
        let id: UUID
        let images: [Data]
        let index: Int
    }
    @State private var preview: Preview?
    var body: some View {
        if !items.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                        Button {
                            preview = Preview(id: item.id, images: items.map(\.data), index: index)
                        } label: {
                            CompositionDraftThumbnail(item: item)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text("scratch.preview"))
                        .accessibilityValue(Text("\(index + 1) / \(items.count)"))
                        .accessibilityIdentifier("staged-image-preview-" + item.id.uuidString)
                        .padding(.top, 16)
                        .padding(.trailing, 16)
                        .overlay(alignment: .topTrailing) {
                            Button { onRemove(index) } label: {
                                Image(systemName: "xmark.circle.fill")
                                    .symbolRenderingMode(.palette).foregroundStyle(.white, .black.opacity(0.75))
                                    .frame(width: 44, height: 44)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityIdentifier("staged-image-remove-" + item.id.uuidString)
                            .accessibilityLabel(Text("message_edit.remove_image"))
                            .accessibilityValue(Text("\(index + 1) / \(items.count)"))
                        }
                    }
                }
            }
            .fullScreenCover(item: $preview) { page in
                ImagePreviewView(draftImages: page.images, initialIndex: page.index)
            }
        }
    }
}

private struct CompositionDraftThumbnail: View {
    let item: CompositionDraft.Item
    @State private var thumbnail: CGImage?
    var body: some View {
        ZStack {
            Color.secondary.opacity(0.08)
            if let thumbnail { Image(decorative: thumbnail, scale: 1).resizable().scaledToFill() }
            else { Image(systemName: "photo").foregroundStyle(.secondary) }
        }
        .frame(width: 60, height: 60)
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .accessibilityHidden(true)
        .task(id: item.id) {
            let data = item.data
            let decoded = await Task.detached(priority: .utility) { try? ImageCache.thumbnail(from: data, maximumPixelSize: 180) }.value
            if !Task.isCancelled { thumbnail = decoded }
        }
    }
}

struct CompositionSendButton: View {
    let isSending: Bool
    let progress: Double?
    let enabled: Bool
    let onSend: () -> Void
    var body: some View {
        Button(action: onSend) {
            ZStack {
                if let progress {
                    let value = min(1, max(0, progress))
                    Circle().stroke(Color.secondary.opacity(0.2), lineWidth: 2)
                    Circle().trim(from: 0, to: value).stroke(Color.accentColor, style: StrokeStyle(lineWidth: 2, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                    Text((value * 100).formatted(.number.precision(.fractionLength(0))))
                        .font(.system(size: 9, weight: .semibold)).monospacedDigit()
                } else if isSending { ProgressView() }
                else {
                    Image(systemName: "arrow.up.circle.fill").font(.system(size: 30))
                        .foregroundStyle(enabled ? Color.accentColor : Color.secondary.opacity(0.45))
                }
            }.frame(width: 32, height: 32)
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("record-send")
        .accessibilityLabel(Text(isSending ? "message_list.sending_placeholder" : "message_list.send"))
        .accessibilityValue(Text(progress.map { $0.formatted(.percent.precision(.fractionLength(0))) } ?? ""))
        .disabled(!enabled || isSending)
    }
}

struct CompositionCancelButton: View {
    let onCancel: () -> Void
    var body: some View {
        Button(action: onCancel) {
            Image(systemName: "xmark.circle").font(.title3)
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityLabel(Text("common.cancel"))
    }
}
#endif
