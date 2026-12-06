/**
 * Actual Web/Electron shared React surfaces with fictional, in-memory demo data.
 * Entry: /tests/store-marketing-fixture.html?view=library|note|tasks&lang=zh-Hans|zh-Hant|en&dark=1
 * No production account, durable storage, desktop API shim or invented UI.
 * Refresh resets edits. Images are original SVG illustrations, not photographs.
 * A capture proves the shared Web UI only, not native iOS/macOS packaging or sync.
 */
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {AuthProvider} from '../src/contexts/AuthContext';
import {SettingsFrame} from '../src/components/SettingsPanel';
import {MessageListView} from '../src/components/MessageListView';
import {api, ScratchConflict, type SyncaMessage, type MessageCategory} from '../src/api/client';
import {applyAppearance} from '../src/preferences';
import i18n from '../src/i18n';
import '../src/index.css';
import '../src/calm.css';
import '../src/focus.css';
import '../src/DesktopDesign.css';

if (!(window as Window & {__storeFixtureStorageIsolated?: boolean}).__storeFixtureStorageIsolated) {
  throw new Error('Open store-marketing-fixture.html to install isolation before loading the app');
}
const params = new URLSearchParams(location.search);
const requestedLanguage = params.get('lang');
const language = requestedLanguage === 'zh-Hant' || requestedLanguage === 'en' ? requestedLanguage : 'zh-Hans';
const account = 'store-marketing-fictional-1-2-1';
const email = 'city-walk@example.invalid';
const stamp = '2026-12-06T01:00:00.000Z';
const imageId = '12100000-1111-4111-8111-111111111111';
localStorage.setItem('authToken', 'synthetic-store-marketing-only');
localStorage.setItem('userId', account);
localStorage.setItem('userEmail', email);
localStorage.setItem('synca.language', language);
const languageReady = i18n.changeLanguage(language);
applyAppearance(params.get('dark') === '1' ? 'dark' : 'light');
const area = params.get('view') === 'note' ? 'note' : params.get('view') === 'tasks' ? 'tasks' : 'library';
localStorage.setItem(`synca.navigation.${email}`, JSON.stringify({area, category: '__all__', libraryCategory: '__all__'}));

// Parallel fictional content keeps every locale focused on the same city walk.
const copy = {
  'zh-Hans': {
    categories: ['默认', '灵感', '生活', '工作'],
    records: [
      '## 城市散步计划\n\n沿河慢慢走，找一家有窗边座位的小店。\n\n- 带上相机和一本小书\n- 给喜欢的街角拍张照片\n- 每张照片，只留一句话',
      '## 一本小小的城市相册\n\n把散步遇见的细节收在一起：树影、旧招牌，还有傍晚的光。\n\n下次出门前，回来翻一翻。',
      '## 散步手记 · 内容提纲\n\n**主题**：给周末留一点空白\n\n开场写一段沿河散步，接着放三张照片，最后留一句当天的感受。',
      '把散步时喜欢的店，画成一张地图。',
      '周六散步出门前，记得给相机充电。',
      '散步相册封面试试浅色留白，标题只写日期。',
    ],
    note: `# 城市散步 · 灵感备忘\n\n不急着整理，先把想法留下来。\n\n## 这次想做的事\n\n- [ ] 沿河走一段，找一家安静的小店\n- [ ] 给路边的树和窗拍几张照片\n- [ ] 每张照片，只写一句话\n\n![城市散步插画](synca-image:${imageId})\n\n## 留给以后的自己\n\n**把路上遇见的细节留下来。** 下一次翻开，也许又有了新的想法。`,
  },
  'zh-Hant': {
    categories: ['預設', '靈感', '生活', '工作'],
    records: [
      '## 城市散步計畫\n\n沿河慢慢走，找一家有窗邊座位的小店。\n\n- 帶上相機和一本小書\n- 給喜歡的街角拍張照片\n- 每張照片，只留一句話',
      '## 一本小小的城市相簿\n\n把散步遇見的細節收在一起：樹影、舊招牌，還有傍晚的光。\n\n下次出門前，回來翻一翻。',
      '## 散步手記 · 內容大綱\n\n**主題**：給週末留一點空白\n\n開場寫一段沿河散步，接著放三張照片，最後留一句當天的感受。',
      '把散步時喜歡的店，畫成一張地圖。',
      '週六散步出門前，記得給相機充電。',
      '散步相簿封面試試淺色留白，標題只寫日期。',
    ],
    note: `# 城市散步 · 靈感備忘\n\n不急著整理，先把想法留下來。\n\n## 這次想做的事\n\n- [ ] 沿河走一段，找一家安靜的小店\n- [ ] 給路邊的樹和窗拍幾張照片\n- [ ] 每張照片，只寫一句話\n\n![城市散步插畫](synca-image:${imageId})\n\n## 留給以後的自己\n\n**把路上遇見的細節留下來。** 下一次翻開，也許又有了新的想法。`,
  },
  en: {
    categories: ['Default', 'Ideas', 'Life', 'Work'],
    records: [
      '## A plan for a city walk\n\nTake the slow path along the river. Find a little café with a window seat.\n\n- Bring a camera and a small book\n- Photograph a favorite street corner\n- Write just one line for each photo',
      '## A little city walk album\n\nGather the details from a walk: tree shadows, old signs, and the evening light.\n\nCome back for a look before the next outing.',
      '## City walk journal · Outline\n\n**Theme**: Leave a little room in the weekend\n\nStart with a walk along the river, add three photos, and finish with one thought from the day.',
      'Make a map of the little shops found on a walk.',
      'Charge the camera before Saturday’s walk.',
      'Try a light, spacious cover for the walk album. Use just the date as its title.',
    ],
    note: `# City walk · Ideas to keep\n\nNo need to organize yet. Just put the ideas down.\n\n## Things to try this time\n\n- [ ] Walk along the river and find a quiet café\n- [ ] Photograph trees and windows along the way\n- [ ] Write just one line for each photo\n\n![City walk illustration](synca-image:${imageId})\n\n## A note to my future self\n\n**Keep the little details from the walk.** A fresh idea may be waiting the next time you open this page.`,
  },
}[language];

const categories: MessageCategory[] = [
  {id: 'default', name: copy.categories[0], color: 'slate', isDefault: true},
  {id: 'ideas', name: copy.categories[1], color: 'violet', isDefault: false},
  {id: 'life', name: copy.categories[2], color: 'mint', isDefault: false},
  {id: 'work', name: copy.categories[3], color: 'sky', isDefault: false},
].map((row, sortOrder) => ({...row, color: row.color as MessageCategory['color'], userId: account, sortOrder, createdAt: stamp, updatedAt: stamp}));
const categoryFields = (id: string | null | undefined) => {
  const category = categories.find(row => row.id === id) ?? categories[0];
  return {categoryId: category.id, categoryName: category.name, categoryColor: category.color, categoryIsDefault: category.isDefault};
};
const record = (id: string, text: string, category = 'ideas', collected = false, index = 0): SyncaMessage => ({
  id, type: 'text', sourceDevice: 'Web', textContent: text,
  imagePath: null, imageUrl: null, filePath: null, fileUrl: null, fileName: null, fileSize: null, fileMimeType: null,
  ...categoryFields(category), isCleared: false, isDeleted: false,
  createdAt: new Date(Date.parse(stamp) + index * 60000).toISOString(), updatedAt: stamp,
  collectedAt: collected ? stamp : null,
});
let records: SyncaMessage[] = [
  record('walk-plan', copy.records[0], 'life', true),
  record('walk-album', copy.records[1], 'ideas', true, 1),
  record('walk-work', copy.records[2], 'work', true, 2),
  record('thought-one', copy.records[3], 'ideas', false, 3),
  record('thought-two', copy.records[4], 'life', false, 4),
  record('thought-three', copy.records[5], 'work', false, 5),
];
let cloud = {content: copy.note, revision: 1, updatedAt: stamp};
// Original deterministic artwork, supplied as real editor image data.
const illustration = new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="960" height="420" viewBox="0 0 960 420"><rect width="960" height="420" fill="#ede9f3"/><circle cx="754" cy="90" r="42" fill="#d9c9a3"/><path d="M0 280Q220 180 480 280T960 250V420H0Z" fill="#b5c6bd"/><path d="M0 330Q310 225 550 335T960 310V420H0Z" fill="#d7e1dc"/><path d="M235 420Q350 320 560 287" fill="none" stroke="#f9f6ed" stroke-width="66"/><rect x="172" y="137" width="188" height="146" rx="5" fill="#e0d2bf"/><path d="M152 145L267 67L381 145Z" fill="#b9a8bd"/><rect x="210" y="174" width="47" height="58" rx="2" fill="#8d9fa1"/><rect x="281" y="177" width="42" height="105" rx="2" fill="#ad9e8c"/><path d="M690 285V160" stroke="#8b9e8f" stroke-width="15"/><circle cx="692" cy="137" r="71" fill="#a8bca7"/><circle cx="740" cy="165" r="48" fill="#b6c7ae"/></svg>`], {type: 'image/svg+xml'});
const image = {...record(imageId, ''), type: 'image' as const, imageUrl: '/fixture-local/city-walk.svg'};
api.getMyProfile = async () => ({userId: account, email, isAdmin: false, accessStatus: {plan: 'unlimited', isUnlimited: true, isTrial: false, daysLeft: null, todayUsed: 0, todayLimit: null}});
api.listMessages = api.listMessageChanges = async () => ({messages: structuredClone(records)});
api.listMessageCategories = async () => ({categories: structuredClone(categories)});
api.getSyncState = async () => ({messages: String(records.length), categories: '1', access: '1', latestMessage: stamp, count: records.length}) as Awaited<ReturnType<typeof api.getSyncState>>;
api.getScratchpad = async () => ({...cloud});
api.getScratchpadVersion = async () => ({revision: cloud.revision, updatedAt: cloud.updatedAt});
api.saveScratchpad = async (_account, content, revision) => {
  if (revision !== cloud.revision) throw new ScratchConflict({...cloud});
  cloud = {content, revision: revision + 1, updatedAt: new Date().toISOString()};
  return {...cloud};
};
api.preserveScratchCopy = async () => ({...cloud});
api.getScratchCopies = async () => ({conflicts: []});
api.getScratchCopyIndex = async () => ({copies: []});
api.getScratchImages = async () => ({images: [image]});
api.markdownImageAsset = async (_account, id) => {
  if (id !== imageId) throw new Error('Unknown fixture image');
  return {...image};
};
api.getProtectedFileBlob = async url => {
  if (!url.includes('city-walk.svg')) throw new Error('Unknown fixture media');
  return illustration;
};
api.sendTextMessage = async (text, categoryId, collected) => {
  const row = record(crypto.randomUUID(), text, categoryId ?? 'default', collected, records.length);
  records.push(row); return {...row};
};
api.updateMessageText = async (id, text) => {
  const row = records.find(item => item.id === id);
  if (!row) throw new Error('Unknown fixture record');
  row.textContent = text; row.updatedAt = new Date().toISOString(); return {...row};
};
api.collectMessage = async id => {
  const row = records.find(item => item.id === id);
  if (!row) throw new Error('Unknown fixture record');
  row.collectedAt = new Date().toISOString(); return {...row};
};
api.deleteMessage = async id => {records = records.filter(item => item.id !== id);};
api.updateMessageCategoryAssignment = async (id, categoryId) => {
  const row = records.find(item => item.id === id);
  if (!row) throw new Error('Unknown fixture record');
  Object.assign(row, categoryFields(categoryId)); return {...row};
};
// Render after translations are ready, avoiding a different-language first frame.
void languageReady.then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode><AuthProvider><MemoryRouter><SettingsFrame><MessageListView/></SettingsFrame></MemoryRouter></AuthProvider></StrictMode>,
));
