"""Loopback-only records and notes for the native 1.2.1 parity UI suite."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from email.parser import BytesParser
from email.policy import default
import json, sys, struct, zlib, uuid
seed=json.loads(Path(sys.argv[1]).read_text())
records={x['id']:x for x in seed}
assets=[x for x in seed if x.get('isFixtureAsset')]
stamp='2026-11-30T01:20:00.000Z'
note={'content':'# iOS 便笺验收\n\n直接编辑，自动保存。验收支持中文、**粗体**和任务。\n\n- [ ] 核对多端格式\n- [x] 保留图片和文字\n\n| 项目 | 状态 |\n| --- | --- |\n| 搜索验收 | 待检查 |\n\n```swift\nlet sync = true\n```\n\n'+(' '.join('![](synca-image:'+x['id']+')' for x in assets if not x.get('isFixtureCompact'))),'revision':100,'updatedAt':stamp}
initial_note=dict(note)
creates=0

def png(index,compact=False):
 width,height=[(480,360),(276,600),(360,480)][index%3] if compact else ((480,320) if index%2==0 else (240,360))
 color=bytes([(174,206,222),(220,198,168),(193,211,182)][index%3])
 if compact:
  # Synthetic content with visible borders/corners makes clipping obvious in screenshots.
  pixels=bytearray(color*width*height)
  def rect(x,y,w,h,rgb):
   for row in range(y,min(y+h,height)):
    start=(row*width+x)*3; pixels[start:start+w*3]=bytes(rgb)*w
  rect(0,0,width,8,(30,40,45));rect(0,height-8,width,8,(30,40,45))
  rect(0,0,8,height,(30,40,45));rect(width-8,0,8,height,(30,40,45))
  if index==1:
   rect(24,28,width-48,48,(47,61,77))
   for y in range(104,height-36,44):rect(24,y,width-48,12,(251,248,238))
  else:
   rect(28,height//3,width-56,height//3,(81,119,132) if index==0 else (106,137,102))
  for x,y,rgb in [(8,8,(214,87,76)),(width-28,8,(239,188,71)),(8,height-28,(74,128,196)),(width-28,height-28,(128,87,178))]:rect(x,y,20,20,rgb)
  raw=b''.join(b'\0'+pixels[y*width*3:(y+1)*width*3] for y in range(height))
 else:raw=b''.join(b'\0'+color*width for _ in range(height))
 def chunk(kind,data):return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))
 return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',width,height,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b'')
class Handler(BaseHTTPRequestHandler):
 def send(self,status,body,mime='application/json'):
  data=body if isinstance(body,bytes) else json.dumps(body).encode();self.send_response(status);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
 def do_GET(self):
  global creates
  if self.path=='/__qa/reset':
   note.clear();note.update(initial_note);creates=0;self.send(200,{'ok':True})
  elif self.path=='/scratchpad':self.send(200,note)
  elif self.path=='/scratchpad/version':self.send(200,{'revision':note['revision']})
  elif self.path=='/scratchpad/images':self.send(200,{'images':assets})
  elif self.path=='/scratchpad/conflicts':self.send(200,{'conflicts':[]})
  elif self.path.startswith('/image/'):
   name=self.path.split('/')[-1].split('.')[0]
   self.send(200,png(int(name.removeprefix('compact-')),compact=name.startswith('compact-')),'image/png')
  elif self.path=='/__qa/state':self.send(200,{'creates':creates,'note':note})
  elif self.path=='/app-updates':self.send(200,{'ios':{'version':'1.2.0','storeURL':'https://apps.apple.com/app/id6761647007'},'macos':{'version':'1.2.0','storeURL':'https://apps.apple.com/app/id6761647007'}})
  else:self.send(404,{'error':'fixture_not_implemented','path':self.path})
 def do_PUT(self):
  data=json.loads(self.rfile.read(int(self.headers.get('Content-Length',0))))
  if self.path!='/scratchpad':self.send(404,{});return
  if data['expectedRevision']!=note['revision']:self.send(409,{'error':'scratchpad_conflict','current':note});return
  note.update(content=data['content'],revision=note['revision']+1,updatedAt=stamp);self.send(200,note)
 def do_POST(self):
  global creates
  body=self.rfile.read(int(self.headers.get('Content-Length',0)))
  if self.path=='/messages/composed' or self.path.endswith('/composition'):
   msg=BytesParser(policy=default).parsebytes(('Content-Type: '+self.headers['Content-Type']+'\r\n\r\n').encode()+body)
   fields={}; images=[]
   for part in msg.iter_parts():
    name=part.get_param('name',header='content-disposition')
    if part.get_filename():images.append(part.get_payload(decode=True))
    else:fields[name]=part.get_payload(decode=True).decode()
   ids=[str(uuid.uuid4()) for _ in images]
   for idx,id in enumerate(ids):assets.append(dict(assets[0],id=id,imageUrl='http://127.0.0.1:54671/image/'+str(idx)+'.png'))
   text=fields.get('textContent','');caption=text+ ('\n\n' if text else '')+' '.join('![](synca-image:'+id+')' for id in ids)
   record=dict(id=str(uuid.uuid4()),userId='visual-fixture',type='text',textContent=caption,composedImageIds=ids,categoryId=fields.get('categoryId'),isCleared=False,isDeleted=False,sourceDevice='iPhone',createdAt=stamp,updatedAt=stamp)
   if fields.get('isCollected')=='true':record['collectedAt']=stamp
   creates+=1;records[record['id']]=record;self.send(200,record)
  else:self.send(404,{'error':'fixture_not_implemented'})
ThreadingHTTPServer(('127.0.0.1',54671),Handler).serve_forever()
