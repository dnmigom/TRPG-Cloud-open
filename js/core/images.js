// 이미지 보관: 공개 이미지는 이미지 저장소(+CDN), 비공개 이미지는 데이터 저장소.
//
// 로그 안의 이미지 주소(ref)는 네 종류:
//   public   https://cdn.jsdelivr.net/gh/아이디/이미지저장소@커밋/images/...  (보관됨, 공개)
//   private  private:images/...                                         (보관됨, 비공개)
//   embedded ccfolia-img:해시   (코코포리아 JSON 안에 든 이미지, 아직 보관 전)
//   external 그 밖의 주소       (아직 보관 전, 또는 보관 실패)
import { CONFIG } from '../../config.js?v=2026.12.18-b';
import { REPO, commitFiles, cdnUrl, isPublicImageUrl, readBytes } from './github.js?v=2026.12.18-b';
import { EMBED_PREFIX } from '../parsers/ccfolia-json.js?v=2026.12.18-b';

export const PRIVATE_PREFIX = 'private:';
export { EMBED_PREFIX };

export function refKind(ref) {
  if (!ref) return 'none';
  if (ref.startsWith(PRIVATE_PREFIX)) return 'private';
  if (ref.startsWith(EMBED_PREFIX)) return 'embedded';
  if (isPublicImageUrl(ref)) return 'public';
  return 'external';
}

const MIME_EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif',
  'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/avif': 'avif',
};
const EXT_MIME = Object.fromEntries(Object.entries(MIME_EXT).map(([m, e]) => [e, m]));
export const mimeOfPath = (path) => EXT_MIME[path.split('.').pop().toLowerCase()] || 'application/octet-stream';
const IMG_EXT_RE = /\.(png|jpe?g|gif|webp|svg|avif)(?:$|[?#])/i;

// ---------- 로그 안의 이미지 찾기 / 바꾸기 ----------
function eachImageIn(html, fn) {
  if (!html || !/<(img|a)\b/i.test(html)) return html;
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  let changed = false;
  tpl.content.querySelectorAll('img[src]').forEach((img) => {
    const next = fn(img.getAttribute('src'), 'img');
    if (next === null) { img.remove(); changed = true; }
    else if (next !== undefined && next !== img.getAttribute('src')) { img.setAttribute('src', next); changed = true; }
  });
  tpl.content.querySelectorAll('a[href]').forEach((a) => {
    const next = fn(a.getAttribute('href'), 'a');
    if (next === null) { a.removeAttribute('href'); changed = true; }
    else if (next !== undefined && next !== a.getAttribute('href')) { a.setAttribute('href', next); changed = true; }
  });
  return changed ? tpl.innerHTML : html;
}

// 로그에 쓰인 이미지 ref → 사용 횟수
export function collectImageRefs(log) {
  const counts = new Map();
  const add = (r) => { if (r) counts.set(r, (counts.get(r) || 0) + 1); };
  Object.values(log.speakers || {}).forEach((s) => add(s.avatar));
  add(log.cover);
  for (const m of log.messages) {
    if (m.kind === 'image') { add(m.src); continue; }
    if (m.kind && m.kind !== 'message') continue;
    add(m.avatar);
    eachImageIn(m.text, (src, tag) => { if (tag === 'img') add(src); return undefined; });
  }
  return counts;
}

// 로그 안의 이미지 ref를 map에 따라 바꿔 끼우기
// (이미지를 감싼 링크도 함께 바꾸고, 비공개로 바뀌면 링크는 지운다)
export function swapRefs(log, map) {
  if (!Object.keys(map).length) return;
  const swap = (r) => (r && map[r]) || r;
  Object.values(log.speakers || {}).forEach((s) => { if (s.avatar) s.avatar = swap(s.avatar); });
  if (log.cover) log.cover = swap(log.cover);
  for (const m of log.messages) {
    if (m.kind === 'image') { m.src = swap(m.src); continue; }
    if (m.kind && m.kind !== 'message') continue;
    if (m.avatar) m.avatar = swap(m.avatar);
    m.text = eachImageIn(m.text, (src, tag) => {
      if (!map[src]) return undefined;
      if (tag === 'a' && map[src].startsWith(PRIVATE_PREFIX)) return null;
      return map[src];
    });
  }
}

// ---------- 이미지 파일 준비 ----------
async function sha256Hex(buf) {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// WebP로 바꾸고 너무 크면 줄인다. (움짤 GIF·SVG는 그대로, 커지면 원본 유지)
async function optimize(blob) {
  if (!/^image\/(png|jpeg|webp|avif|bmp)$/.test(blob.type)) return blob;
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, CONFIG.IMAGE_MAX_SIZE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    const out = await new Promise((r) => canvas.toBlob(r, 'image/webp', CONFIG.IMAGE_QUALITY));
    if (out && out.type === 'image/webp' && (out.size < blob.size || scale < 1)) return out;
  } catch { /* 변환 실패하면 원본 사용 */ }
  return blob;
}

// 같은 그림은 같은 파일 이름 → 여러 번 올려도 저장소가 늘지 않음
async function prepare(blob, nameHint = '') {
  const original = await blob.arrayBuffer();
  const hash = (await sha256Hex(original)).slice(0, 24);
  let type = blob.type;
  if (!MIME_EXT[type]) {
    const m = nameHint.match(IMG_EXT_RE);
    type = m ? EXT_MIME[m[1].toLowerCase().replace('jpeg', 'jpg')] : 'image/png';
    blob = new Blob([original], { type });
  }
  const out = await optimize(blob);
  return { path: `images/${hash}.${MIME_EXT[out.type] || 'png'}`, content: await out.arrayBuffer() };
}

// 이미지 가져오기: 파일 안 이미지(data:) 또는 다른 사이트 (상대가 막으면 실패)
export async function loadRefBlob(ref, embedded = {}) {
  let url = ref;
  if (ref.startsWith(EMBED_PREFIX)) url = embedded[ref.slice(EMBED_PREFIX.length)];
  if (!url) return null;
  try {
    const res = await fetch(url, { mode: 'cors', referrerPolicy: 'no-referrer' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/') && !IMG_EXT_RE.test(url)) return null;
    return blob;
  } catch {
    return null;
  }
}

// items: [{ key, blob, privacy: 'public'|'private', name? }] → { key: 새 ref }
export async function storeImages(items, onProgress = () => {}) {
  const pub = new Map();
  const priv = new Map();
  const pathOf = {};
  for (let i = 0; i < items.length; i++) {
    onProgress(`이미지 준비 중 (${i + 1}/${items.length})`);
    const it = items[i];
    const f = await prepare(it.blob, it.name || it.key);
    (it.privacy === 'private' ? priv : pub).set(f.path, f);
    pathOf[it.key] = { path: f.path, privacy: it.privacy };
  }
  const result = {};
  if (pub.size) {
    onProgress(`공개 이미지 ${pub.size}개 올리는 중…`);
    const sha = await commitFiles(REPO.images, [...pub.values()], `이미지 ${pub.size}개 추가`);
    for (const [k, v] of Object.entries(pathOf)) if (v.privacy !== 'private') result[k] = cdnUrl(REPO.images, v.path, sha);
  }
  if (priv.size) {
    onProgress(`비공개 이미지 ${priv.size}개 올리는 중…`);
    await commitFiles(REPO.data, [...priv.values()], `비공개 이미지 ${priv.size}개 추가`);
    for (const [k, v] of Object.entries(pathOf)) if (v.privacy === 'private') result[k] = PRIVATE_PREFIX + v.path;
  }
  return result;
}

// ---------- 로그의 이미지를 한꺼번에 보관 ----------
// choices: { 원래ref: 'public'|'private' } (업로드 화면에서 고른 것)
// overrides: { 원래ref: File } — 원래 이미지 대신 올릴 새 이미지 (업로드 화면에서 교체한 것)
export async function migrateImages(log, { embedded = {}, choices = {}, overrides = {}, defaultPrivacy = CONFIG.DEFAULT_IMAGE_PRIVACY, onProgress = () => {} } = {}) {
  log.imageMap ||= {};
  log.imagePrivacy ||= {};
  swapRefs(log, log.imageMap); // 이미 보관한 것은 다시 올리지 않음

  const targets = [...collectImageRefs(log).keys()].filter((r) => ['external', 'embedded'].includes(refKind(r)));
  const items = [];
  const failed = [];
  for (let i = 0; i < targets.length; i++) {
    const ref = targets[i];
    onProgress(`이미지 가져오는 중 (${i + 1}/${targets.length})`);
    const privacy = choices[ref] || log.imagePrivacy[ref] || defaultPrivacy;
    log.imagePrivacy[ref] = privacy;
    const blob = overrides[ref] || await loadRefBlob(ref, embedded);
    if (blob) items.push({ key: ref, blob, privacy, name: overrides[ref]?.name });
    else failed.push(ref);
  }

  Object.assign(log.imageMap, await storeImages(items, onProgress));
  log.failedImages = failed;
  swapRefs(log, log.imageMap);
  return { saved: items.length, failed: failed.length };
}

// 지금 ref를 다른 ref로 바꾸고, 원래 주소 기록(imageMap)도 함께 고친다.
export function remapRef(log, oldRef, newRef, privacy) { remap(log, oldRef, newRef, privacy); }
function remap(log, oldRef, newRef, privacy) {
  for (const [orig, cur] of Object.entries(log.imageMap)) {
    if (cur === oldRef) { log.imageMap[orig] = newRef; log.imagePrivacy[orig] = privacy; }
  }
  if (['external', 'embedded'].includes(refKind(oldRef))) {
    log.imageMap[oldRef] = newRef;
    log.imagePrivacy[oldRef] = privacy;
  }
  log.failedImages = (log.failedImages || []).filter((r) => r !== oldRef);
  swapRefs(log, { [oldRef]: newRef });
}

// 파일로 교체
export async function replaceWithFile(log, ref, file, privacy) {
  const res = await storeImages([{ key: ref, blob: file, privacy, name: file.name }]);
  remap(log, ref, res[ref], privacy);
}

// 다른 이미지 주소로 바꾸기
// 이미지를 로그에서 빼기: 스탠딩·대표 이미지는 비우고, 삽화 블록과 본문 그림은 지운다
export function removeImage(log, ref) {
  if (!ref) return;
  Object.values(log.speakers || {}).forEach((s) => { if (s.avatar === ref) s.avatar = ''; });
  if (log.cover === ref) { log.cover = ''; log.coverShape = ''; }
  log.messages = log.messages.filter((m) => !(m.kind === 'image' && m.src === ref));
  for (const m of log.messages) {
    if (m.kind && m.kind !== 'message') continue;
    if (m.avatar === ref) m.avatar = '';
    m.text = eachImageIn(m.text, (src) => (src === ref ? null : undefined));
  }
  // 다시 불러오지 않도록 원본 → 빈 값으로 기억
  for (const [orig, cur] of Object.entries(log.imageMap || {})) if (cur === ref) log.imageMap[orig] = '';
  if (['external', 'embedded'].includes(refKind(ref))) (log.imageMap ||= {})[ref] = '';
  log.failedImages = (log.failedImages || []).filter((r) => r !== ref);
}

export function replaceWithUrl(log, ref, url) {
  remap(log, ref, url.trim(), log.imagePrivacy?.[ref] || 'public');
}

// 다시 가져오기 시도
export async function retryImage(log, ref) {
  const blob = await loadRefBlob(ref);
  if (!blob) return false;
  const privacy = log.imagePrivacy?.[ref] || CONFIG.DEFAULT_IMAGE_PRIVACY;
  const res = await storeImages([{ key: ref, blob, privacy }]);
  remap(log, ref, res[ref], privacy);
  return true;
}

// 공개 ↔ 비공개 전환
export async function changePrivacy(log, ref, privacy) {
  let blob;
  if (refKind(ref) === 'private') {
    const path = ref.slice(PRIVATE_PREFIX.length);
    blob = new Blob([await readBytes(REPO.data, path)], { type: mimeOfPath(path) });
  } else {
    const res = await fetch(ref);
    if (!res.ok) throw new Error('이미지를 불러오지 못했어요.');
    blob = await res.blob();
  }
  const res = await storeImages([{ key: ref, blob, privacy }]);
  remap(log, ref, res[ref], privacy);
}

// imgBB 대용: 파일 올리고 주소 받기
export async function uploadFiles(fileList, privacy = 'public', onProgress) {
  const items = [...fileList].map((f, i) => ({ key: `f${i}`, blob: f, privacy, name: f.name }));
  const res = await storeImages(items, onProgress);
  return items.map((it) => ({ name: it.name, ref: res[it.key] }));
}
