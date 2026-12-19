// 대표 이미지: 가로형/세로형 판단, 엔딩 도장(END)
import { LOCK_SRC, MISSING_SRC } from './private-images.js?v=2026.12.19-b';

export const COVER_SHAPES = { portrait: '세로형', landscape: '가로형' };

// 이미지가 다 불러와지면 가로/세로를 알려 준다 (비공개 이미지는 자물쇠 그림 다음에 진짜 그림이 들어온다)
export function shapeOfImg(img, timeout = 15000) {
  return new Promise((resolve) => {
    if (!img) return resolve(null);
    const ready = () => img.complete && img.naturalWidth > 0 && img.src !== LOCK_SRC && img.src !== MISSING_SRC && !img.src.startsWith('data:image/svg');
    const done = () => { img.removeEventListener('load', check); resolve(img.naturalWidth > img.naturalHeight ? 'landscape' : 'portrait'); };
    const check = () => { if (ready()) done(); };
    if (ready()) return done();
    img.addEventListener('load', check);
    setTimeout(() => { img.removeEventListener('load', check); resolve(null); }, timeout);
  });
}
export async function shapeOfFile(file) {
  try {
    const bmp = await createImageBitmap(file);
    const s = bmp.width > bmp.height ? 'landscape' : 'portrait';
    bmp.close?.();
    return s;
  } catch { return null; }
}
export function shapeOfUrl(url) {
  const img = new Image();
  img.src = url;
  return shapeOfImg(img, 10000);
}

// 노션 글자색에 맞춘 도장 색 (필터의 태그 색 번호 0~8과 같은 순서)
export const STAMP_COLORS = ['#787774', '#9f6b53', '#d9730d', '#cb912f', '#448361', '#337ea9', '#9065b0', '#c14c8a', '#d44c47'];

// 로그마다 늘 같은 "랜덤" 위치·기울기 (id로 정한다)
function seeded(str) {
  let h = 2166136261;
  for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0; return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
export function endStampHtml(id, color) {
  const r = seeded(id);
  const x = 0.08 + r() * 0.84;  // 남는 가로 공간 중 어디쯤 (0~1)
  const y = 0.08 + r() * 0.84;  // 남는 세로 공간 중 어디쯤 (0~1)
  const rot = -28 + r() * 56;   // 기울기
  return `<span class="end-stamp" aria-label="엔딩" style="--x:${x.toFixed(3)};--y:${y.toFixed(3)};--rot:${rot.toFixed(1)}deg;--c:${color || STAMP_COLORS[8]}"><b>END</b></span>`;
}
