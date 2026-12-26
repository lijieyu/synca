"""Isolated host for the real MessageBubbleView; no production account or network."""
from pathlib import Path
import subprocess,sys,json
root=Path(__file__).resolve().parents[3];dst=Path(sys.argv[1]).resolve()
subprocess.run([sys.executable,str(Path(__file__).with_name('make-fixture.py')),str(dst)],check=True)
base=json.loads((dst/'fixture-records.json').read_text())[0]
image='![示例图片](synca-image:11111111-1111-4111-8111-111111111111)'
texts={'text':'\n'.join(f'{i+1}. 记录内容，支持完整展开阅读。' for i in range(40)), 'mixed':'一段图片说明。\n\n'+'\n\n'.join([image]*4),'moderate':'\n'.join(f'{i+1}. 中等长度，直接读完。' for i in range(12)), 'images':image+'\n\n'+image}
records=[dict(base,id=k,textContent=v,type='text',isCleared=False) for k,v in texts.items()]
source='''import SwiftUI
struct FoldFixture: View {
 let records = try! JSONDecoder().decode([SyncaMessage].self, from: Data(#"PAYLOAD"#.utf8))
 var body: some View {
  let mode = ProcessInfo.processInfo.arguments.contains("-fold-other")
  ScrollView {
   VStack(alignment: .leading, spacing: 16) {
    Text("记录折叠验收").font(.title2.bold())
    ForEach(records.filter { mode ? ["moderate", "images"].contains($0.id) : ["text", "mixed"].contains($0.id) }) { message in
     Text(message.id == "text" ? "长文字 · 六行预览" : message.id == "mixed" ? "图文混排 · 同样高度" : message.id == "images" ? "纯图片 · 不折叠" : "中等长度 · 直接读完").font(.headline)
     MessageBubbleView(message:message,categories:[],onClear:{},onDelete:{ _ in },onCategoryChange:nil,onImageTap:{},onImageLoaded:{})
    }
   }.padding(20)
  }
 }
}
'''.replace('PAYLOAD',json.dumps(records,ensure_ascii=False))
(dst/'Shared/Views/FoldFixture.swift').write_text(source)
p=dst/'Shared/App/SyncaApp.swift';s=p.read_text();assert 'RootView()' in s;p.write_text(s.replace('RootView()','FoldFixture()'))
p=dst/'Shared/Views/MessageBubbleView.swift';s=p.read_text();needle='            if let markdownTaskError {';assert needle in s
s=s.replace(needle,'            .accessibilityElement(children: .contain)\n            .accessibilityIdentifier("fold-body-\\(message.id)")\n            .accessibilityValue("\\(isCompactPreview)|\\(recordBodyHeight)|\\(compactPreviewHeight)")\n'+needle)
s=s.replace('.font(.caption).buttonStyle(.plain).foregroundStyle(Color.accentColor)', '.font(.caption).buttonStyle(.plain).foregroundStyle(Color.accentColor)\n                .accessibilityIdentifier("fold-toggle-\\(message.id)")');p.write_text(s)
import shutil
shutil.copy(Path(__file__).with_name('RecordFoldTests.swift'),dst/'UITests/RecordFoldTests.swift')
subprocess.run(['xcodegen','generate'],cwd=dst,check=True)
