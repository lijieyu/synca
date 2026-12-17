import SwiftUI

#if os(iOS)
import UIKit
import UniformTypeIdentifiers

struct PasteAwareTextView: UIViewRepresentable {
    static let minimumHeight: CGFloat = 44
    static let maximumHeight: CGFloat = 150
    @Binding var text: String
    @Binding var height: CGFloat
    @Binding var editing: Bool
    let isSending: Bool
    let onImagePaste: @MainActor @Sendable (Result<[Data], Error>) -> Void
    let onFilePaste: @MainActor @Sendable (PendingFileUpload) async -> Void
    let onSubmit: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(text: $text, height: $height, editing: $editing, onImagePaste: onImagePaste, onFilePaste: onFilePaste, onSubmit: onSubmit)
    }

    func makeUIView(context: Context) -> UITextView {
        let textView = PasteAwareUITextView()
        textView.delegate = context.coordinator
        textView.accessibilityIdentifier = "record-composer"
        textView.onImagePaste = onImagePaste
        textView.onFilePaste = onFilePaste
        textView.backgroundColor = .clear
        textView.font = .preferredFont(forTextStyle: .body)
        textView.textContainerInset = UIEdgeInsets(top: 10, left: 8, bottom: 10, right: 8)
        textView.textContainer.lineFragmentPadding = 0
        textView.isScrollEnabled = false
        textView.clipsToBounds = true
        textView.adjustsFontForContentSizeCategory = true
        textView.setContentCompressionResistancePriority(.defaultLow, for: .vertical)
        textView.isEditable = !isSending
        textView.isSelectable = !isSending
        textView.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        textView.returnKeyType = .send
        textView.enablesReturnKeyAutomatically = true
        textView.tintColor = UIColor(named: "AccentColor")
        textView.text = text
        return textView
    }

    func updateUIView(_ uiView: UITextView, context: Context) {
        if uiView.text != text {
            uiView.text = text
        }
        uiView.isEditable = !isSending
        uiView.isSelectable = !isSending
        if let textView = uiView as? PasteAwareUITextView {
            textView.onImagePaste = onImagePaste
            textView.onFilePaste = onFilePaste
        }
        
        // Force height update
        DispatchQueue.main.async {
            self.updateHeight(uiView)
        }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextView, context: Context) -> CGSize? {
        guard let width = proposal.width, width > 0 else { return nil }
        let measured = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        return CGSize(width: width, height: min(Self.maximumHeight, max(Self.minimumHeight, ceil(measured.height))))
    }

    private func updateHeight(_ textView: UITextView) {
        guard textView.bounds.width > 0 else { return }
        let size = textView.sizeThatFits(CGSize(width: textView.bounds.width, height: .greatestFiniteMagnitude))
        let cappedHeight = min(Self.maximumHeight, max(Self.minimumHeight, ceil(size.height)))
        textView.isScrollEnabled = size.height > Self.maximumHeight
        if height != cappedHeight { height = cappedHeight }
    }

    final class Coordinator: NSObject, UITextViewDelegate {
        @Binding var text: String
        @Binding var height: CGFloat
        let onImagePaste: @MainActor @Sendable (Result<[Data], Error>) -> Void
        let onFilePaste: @MainActor @Sendable (PendingFileUpload) async -> Void
        let onSubmit: () -> Void

        @Binding var editing: Bool

        func textViewDidBeginEditing(_ textView: UITextView) { editing = true }
        func textViewDidEndEditing(_ textView: UITextView) { editing = false }

        init(text: Binding<String>, height: Binding<CGFloat>, editing: Binding<Bool>, onImagePaste: @escaping @MainActor @Sendable (Result<[Data], Error>) -> Void, onFilePaste: @escaping @MainActor @Sendable (PendingFileUpload) async -> Void, onSubmit: @escaping () -> Void) {
            _text = text
            _height = height
            _editing = editing
            self.onImagePaste = onImagePaste
            self.onFilePaste = onFilePaste
            self.onSubmit = onSubmit
        }

        func textViewDidChange(_ textView: UITextView) {
            text = textView.text
            guard textView.bounds.width > 0 else { return }
            let size = textView.sizeThatFits(CGSize(width: textView.bounds.width, height: .greatestFiniteMagnitude))
            let cappedHeight = min(PasteAwareTextView.maximumHeight, max(PasteAwareTextView.minimumHeight, ceil(size.height)))
            textView.isScrollEnabled = size.height > PasteAwareTextView.maximumHeight
            if height != cappedHeight { height = cappedHeight }
            if textView.isScrollEnabled {
                textView.scrollRangeToVisible(textView.selectedRange)
            }
        }

        func textView(_ textView: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
            if text == "\n" {
                onSubmit()
                return false
            }
            return true
        }
    }
}

final class PasteAwareUITextView: UITextView {
    var onImagePaste: (@MainActor @Sendable (Result<[Data], Error>) -> Void)?
    var onFilePaste: (@MainActor @Sendable (PendingFileUpload) async -> Void)?

    override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
        if action == #selector(paste(_:)) {
            let pb = UIPasteboard.general
            return pb.hasStrings || pb.hasImages || pb.hasColors || pb.numberOfItems > 0
        }
        return super.canPerformAction(action, withSender: sender)
    }

    override func paste(_ sender: Any?) {
        let pasteboard = UIPasteboard.general
        do {
            let images = try pastedImageData()
            if !images.isEmpty {
                onImagePaste?(.success(images))
                if let text = pastedPlainText(), !text.isEmpty { insertText(text) }
                return
            }
        } catch { onImagePaste?(.failure(error)); return }
        let providers = pastedFileProviders()
        if !providers.isEmpty {
            // Freeze callbacks before asynchronous providers resolve; navigation must not redirect a paste.
            let fileHandler = onFilePaste
            let imageHandler = onImagePaste
            Task { @MainActor in
                var images: [Data] = []
                var bytes = 0
                for provider in providers {
                    let url: URL? = await withCheckedContinuation { continuation in
                        provider.loadDataRepresentation(forTypeIdentifier: UTType.fileURL.identifier) { data, _ in
                            continuation.resume(returning: data.flatMap { URL(dataRepresentation: $0, relativeTo: nil) })
                        }
                    }
                    guard let url, url.isFileURL else { imageHandler?(.failure(PasteImageError.invalid)); return }
                    if PendingFileUpload.isSupportedImageURL(url) {
                        let data = await Task.detached(priority: .userInitiated) { PendingFileUpload.imageData(from: url) }.value
                        guard let data else { imageHandler?(.failure(PasteImageError.invalid)); return }
                        bytes += data.count
                        guard images.count < RecordComposition.maximumImages, bytes <= PendingFileUpload.maxFileSize else {
                            imageHandler?(.failure(PasteImageError.invalid)); return
                        }
                        images.append(data)
                    } else if let file = PendingFileUpload.read(from: url) {
                        await fileHandler?(file)
                    }
                }
                if !images.isEmpty { imageHandler?(.success(images)) }
            }
            return
        }
        if pasteboard.hasStrings {
            if let text = pastedPlainText() { insertText(text) }
            else if !pasteboard.types.contains(UTType.html.identifier) { super.paste(sender) }
            return
        }

        if let text = pastedPlainText() {
            insertText(text)
            return
        }
        // Never fall through to HTML import and remote resource resolution.
        if pasteboard.types.contains(UTType.html.identifier) || pasteboard.types.contains(UTType.rtf.identifier) { return }
        super.paste(sender)
    }

    private func pastedPlainText() -> String? {
        let pasteboard = UIPasteboard.general
        return RichClipboardText.string(plainText: pasteboard.string,
                                        html: pasteboard.data(forPasteboardType: UTType.html.identifier),
                                        rtf: pasteboard.data(forPasteboardType: UTType.rtf.identifier))
    }

    private enum PasteImageError: LocalizedError {
        case invalid
        var errorDescription: String? { String(syncaLocalized: "message_edit.image_invalid") }
    }
    private func pastedImageData() throws -> [Data] {
        let preferred = [UTType.png.identifier, UTType.jpeg.identifier, UTType.heic.identifier]
        var result: [Data] = []
        for item in UIPasteboard.general.items {
            let imageTypes = item.keys.filter { UTType($0)?.conforms(to: .image) == true }
            guard !imageTypes.isEmpty else { continue }
            let ordered = preferred.filter { imageTypes.contains($0) } + imageTypes.filter { !preferred.contains($0) }.sorted()
            var data: Data?
            for type in ordered {
                if let bytes = item[type] as? Data { data = bytes; break }
                if let image = item[type] as? UIImage { data = image.pngData(); break }
            }
            guard let data else { throw PasteImageError.invalid }
            result.append(data)
        }
        return result
    }

    private func pastedFileProviders() -> [NSItemProvider] {
        UIPasteboard.general.itemProviders.filter { $0.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) }
    }
}
#endif
