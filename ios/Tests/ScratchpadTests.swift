import Foundation
@main struct ScratchpadTests {
 static func main() throws {
  var draft = ScratchDraft(content:"typing",revision:1,dirty:true)
  draft.accept(sent:"sent",remote:ScratchDocument(content:"sent",revision:2))
  precondition(draft.content == "typing" && draft.dirty && draft.revision == 2)
  draft.receive(ScratchDocument(content:"remote",revision:3))
  precondition(draft.content == "typing" && draft.revision == 2)
  draft.accept(sent:"typing",remote:ScratchDocument(content:"typing",revision:3))
  precondition(!draft.dirty)
  let restored = try JSONDecoder().decode(ScratchDraft.self,from:JSONEncoder().encode(draft))
  precondition(restored.content == "typing" && restored.revision == 3)
  let legacy = try JSONDecoder().decode(ScratchDraft.self, from: Data(#"{"content":"old","revision":1,"dirty":true,"preserveCurrent":false}"#.utf8))
  precondition(legacy.baseContent == nil)
  var parallel = ScratchDraft(content: "new title\nbody", revision: 1, dirty: true, baseContent: "title\nbody")
  precondition(parallel.reconcile(ScratchDocument(content:"title\nbody!",revision:2)))
  precondition(parallel.content == "new title\nbody!" && parallel.dirty && parallel.revision == 2)
  parallel.accept(sent: "obsolete", remote: ScratchDocument(content:"obsolete",revision:1))
  precondition(parallel.revision == 2)
  let marker = UUID(), asset = UUID().uuidString.lowercased()
  let pending = ScratchImageBookmark(id:marker,base:"before\n\nafter",template:"before\n\n![](synca-image:\(marker.uuidString.lowercased()))\n\nafter",ids:[asset])
  var interrupted = ScratchDraft(content:"new before\n\nafter",revision:1,dirty:true,imageBookmark:pending)
  interrupted = try JSONDecoder().decode(ScratchDraft.self,from:JSONEncoder().encode(interrupted))
  interrupted.recoverImages()
  precondition(interrupted.content == "new before\n\n![](synca-image:\(asset))\n\nafter" && interrupted.imageBookmark == nil)
  interrupted.imageBookmark = pending
  interrupted.recoverImages()
  precondition(interrupted.content.components(separatedBy:asset).count == 2)
  print("PASS: in-flight typing, offline preservation, cache roundtrip")
 }
}
