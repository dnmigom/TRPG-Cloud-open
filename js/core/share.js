// 공유: 정리본을 암호화해서 공개 사이트 저장소의 shared/ 폴더에 올린다.
// 열쇠는 링크의 # 뒤에만 들어 있어서, 저장소를 뒤져도 열쇠 없이는 읽을 수 없다.
import { REPO, commitFiles } from './github.js?v=2026.12.19-a';
import { refKind } from './images.js?v=2026.12.19-a';
import { visibleBlocks } from './render.js?v=2026.12.19-a';
import { normalizeLog } from './model.js?v=2026.12.19-a';

const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const randomId = (n) => b64u(crypto.getRandomValues(new Uint8Array(n)));

async function importKey(keyStr) {
  return crypto.subtle.importKey('raw', unb64u(keyStr), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptJSON(obj, keyStr) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(obj));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(keyStr), data));
  let bin = '';
  for (let i = 0; i < ct.length; i += 0x8000) bin += String.fromCharCode.apply(null, ct.subarray(i, i + 0x8000));
  return JSON.stringify({ v: 1, iv: b64u(iv), data: btoa(bin) });
}

export async function decryptJSON(payloadText, keyStr) {
  const p = JSON.parse(payloadText);
  const ct = Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(p.iv) }, await importKey(keyStr), ct);
  return JSON.parse(new TextDecoder().decode(plain));
}

// 공유용 사본: 숨긴 메시지와 비공개 이미지를 뺀다.
const LOCKED = '<span class="locked-image"><i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개 이미지</span>';
function stripPrivate(html) {
  if (!/<img\b/i.test(html)) return html;
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  tpl.content.querySelectorAll('img').forEach((img) => {
    const kind = refKind(img.getAttribute('src') || '');
    if (kind === 'private' || kind === 'embedded') {
      const a = img.closest('a');
      if (a) a.removeAttribute('href');
      img.outerHTML = LOCKED;
    }
  });
  return tpl.innerHTML;
}
const safeRef = (r) => (['private', 'embedded'].includes(refKind(r)) ? '' : r);

export function buildSharedCopy(log) {
  const speakers = {};
  for (const [name, sp] of Object.entries(log.speakers || {})) speakers[name] = { ...sp, avatar: safeRef(sp.avatar || '') };
  const messages = [];
  for (const m of visibleBlocks(log)) {
    if (m.kind === 'image') { if (safeRef(m.src)) messages.push(m); continue; }
    if (m.kind !== 'message') { messages.push(m); continue; }
    messages.push({ ...m, avatar: safeRef(m.avatar), text: stripPrivate(m.text) });
  }
  return {
    title: log.title,
    subtitle: log.subtitle || '',
    campaign: log.campaign || '',
    campaignColor: log.campaignColor ?? null,
    gm: log.gm || '', pl: log.pl || '', startDate: log.startDate || '', endDate: log.endDate || '', status: log.status || '',
    cover: safeRef(log.cover || ''),
    source: log.source,
    sourceLabel: log.sourceLabel,
    sharedAt: new Date().toISOString(),
    tabs: log.tabs,
    tabSettings: log.tabSettings,
    tabOptions: log.tabOptions,
    editorV2: true,
    descV1: true,
    emasV1: true,
    entityFixV1: true,
    emptyHideV1: true,
    brFixV1: true,
    design: log.design,
    narrators: log.narrators,
    readerFilters: log.readerFilters,
    speakers,
    messages,
  };
}

export const sharePath = (id) => `shared/${id}.json`;
export function shareUrl(share) {
  const u = new URL('read.html', location.href);
  u.search = `?share=${share.id}`;
  u.hash = `k=${share.key}`;
  return u.href;
}

// 공유 시작 또는 공유본 갱신 (같은 링크 유지)
export async function publishShare(log) {
  log.share ||= { id: randomId(12), key: b64u(crypto.getRandomValues(new Uint8Array(32))) };
  const payload = await encryptJSON(buildSharedCopy(log), log.share.key);
  await commitFiles(REPO.site, [{ path: sharePath(log.share.id), content: payload }], '공유본 갱신');
  log.share.updatedAt = new Date().toISOString();
  return shareUrl(log.share);
}

export async function unpublishShare(log) {
  if (!log.share) return;
  await commitFiles(REPO.site, [{ path: sharePath(log.share.id), delete: true }], '공유 해제');
  delete log.share;
}

// 공유 링크로 열기 (토큰 필요 없음: 사이트에 올라간 파일을 바로 읽는다)
export async function loadShared(id, key) {
  const res = await fetch(`${sharePath(id)}?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(res.status === 404
    ? '공유된 로그를 찾지 못했어요. 방금 공유했다면 1~2분 뒤 다시 열어 주세요.'
    : `공유 로그를 불러오지 못했어요 (${res.status}).`);
  try {
    return normalizeLog(await decryptJSON(await res.text(), key));
  } catch {
    throw new Error('링크가 잘렸거나 올바르지 않아요. 링크 전체(# 뒷부분까지)를 복사했는지 확인해 주세요.');
  }
}
