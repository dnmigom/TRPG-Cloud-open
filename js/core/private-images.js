// 비공개 이미지 표시: <img src>로는 토큰을 보낼 수 없어서
// API로 받아 브라우저 안에서 보여 준다. 한 번 받은 이미지는 브라우저에 저장해 두고 다시 쓴다.
import { REPO, readBytes, getToken } from './github.js?v=2026.12.18-b';
import { mimeOfPath } from './images.js?v=2026.12.18-b';

const CACHE_NAME = 'trpg-log-private-images-v1';
const memo = new Map();

export const LOCK_SRC = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80">'
  + '<rect width="120" height="80" rx="8" fill="#8884"/>'
  + '<text x="60" y="48" font-size="22" text-anchor="middle">🔒</text></svg>');

export const MISSING_SRC = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80">'
  + '<rect width="120" height="80" rx="8" fill="#8884"/>'
  + '<text x="60" y="47" font-size="12" text-anchor="middle" fill="#888">이미지 없음</text></svg>');

function getUrl(path) {
  if (memo.has(path)) return memo.get(path);
  const p = (async () => {
    const key = new URL(`./__private__/${path}`, location.href).href;
    let blob = null;
    try {
      const hit = await (await caches.open(CACHE_NAME)).match(key);
      if (hit) blob = await hit.blob();
    } catch { /* 캐시를 못 쓰는 환경 */ }
    if (!blob) {
      blob = new Blob([await readBytes(REPO.data, path)], { type: mimeOfPath(path) });
      try { await (await caches.open(CACHE_NAME)).put(key, new Response(blob)); } catch { /* 무시 */ }
    }
    return URL.createObjectURL(blob);
  })();
  memo.set(path, p);
  p.catch(() => memo.delete(path));
  return p;
}

// root 안의 비공개 이미지를 실제 그림으로 바꾼다.
export function resolvePrivateImages(root) {
  if (!getToken()) return;
  root.querySelectorAll('img[data-private]:not([data-loading])').forEach((img) => {
    img.dataset.loading = '1';
    getUrl(img.dataset.private)
      .then((url) => { img.src = url; })
      .catch(() => { img.title = '비공개 이미지를 불러오지 못했어요'; if (img.classList.contains('msg-avatar')) img.classList.add('gone'); });
  });
}
