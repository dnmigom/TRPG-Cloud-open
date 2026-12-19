// 색 고르기 창: 지금 색 크게 보기 + 사용 중인 색상 + 기본 색상 + 직접 고르기
// pickColor(버튼, 지금 색, 사용 중인 색 목록) → 고른 색('#rrggbb') 또는 취소면 null
import { esc } from '../parsers/common.js?v=2026.12.19-a';

export const BASIC_COLORS = [
  '#212121', '#f44336', '#e91e63', '#9c27b0', '#673ab7', '#3f51b5', '#2196f3', '#03a9f4',
  '#00bcd4', '#009688', '#4caf50', '#8bc34a', '#cddc39', '#ffeb3b', '#ffc107', '#ff9800',
  '#ff5722', '#795548', '#9e9e9e', '#607d8b', '#ffffff', '#e0e0e0', '#b71c1c', '#1a237e',
];

const norm = (c) => {
  if (!c) return '';
  let m = c.match(/^#([0-9a-f]{3})$/i);
  if (m) return '#' + [...m[1]].map((x) => x + x).join('').toLowerCase();
  m = c.match(/^#([0-9a-f]{6})/i);
  if (m) return '#' + m[1].toLowerCase();
  m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (m) return '#' + m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
  return '';
};

// 색 버튼 (목록에 넣는 용도): 큰 색 칸 + 색 코드
export function colorButtonHtml(color, attrs = '') {
  const c = norm(color) || '#888888';
  return `<button type="button" class="color-btn" style="--c:${c}" ${attrs} title="색 고르기"><span class="color-chip"></span><span class="color-hex">${c.toUpperCase()}</span></button>`;
}

export function pickColor(anchor, current, used = []) {
  document.querySelector('.cp-pop')?.remove();
  let value = norm(current) || '#888888';
  const usedList = [...new Set(used.map(norm).filter(Boolean))];
  const pop = document.createElement('div');
  pop.className = 'cp-pop';
  const sw = (c) => `<button type="button" class="cp-sw${c === value ? ' on' : ''}" data-c="${c}" style="--c:${c}" title="${c.toUpperCase()}"></button>`;
  const draw = () => {
    pop.innerHTML = `
      <div class="cp-now"><span class="cp-big" style="background:${value}"></span>
        <input type="text" class="cp-hex" value="${esc(value.toUpperCase())}" maxlength="7">
        <label class="btn small cp-custom" title="직접 고르기"><i class="fa-solid fa-palette" aria-hidden="true"></i> 직접<input type="color" value="${value}"></label></div>
      ${usedList.length ? `<div class="cp-label">사용 중인 색상</div><div class="cp-grid">${usedList.map(sw).join('')}</div>` : ''}
      <div class="cp-label">기본 색상</div><div class="cp-grid">${BASIC_COLORS.map(sw).join('')}</div>
      <div class="cp-foot"><button type="button" class="btn small ghost" data-cp="cancel">취소</button><button type="button" class="btn small primary" data-cp="ok">확인</button></div>`;
  };
  draw();
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left))}px`;
  pop.style.top = `${r.bottom + h + 8 < window.innerHeight ? r.bottom + 6 : Math.max(8, r.top - h - 6)}px`;

  return new Promise((resolve) => {
    const close = (v) => { pop.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key); resolve(v); };
    const outside = (e) => { if (!pop.contains(e.target) && e.target !== anchor) close(null); };
    const key = (e) => { if (e.key === 'Escape') close(null); if (e.key === 'Enter') close(value); };
    const set = (c) => { const n = norm(c); if (n) { value = n; draw(); } };
    pop.addEventListener('click', (e) => {
      const c = e.target.closest('[data-c]')?.dataset.c;
      if (c) set(c);
      if (e.target.dataset.cp === 'ok') close(value);
      if (e.target.dataset.cp === 'cancel') close(null);
    });
    pop.addEventListener('dblclick', (e) => { const c = e.target.closest('[data-c]')?.dataset.c; if (c) close(norm(c)); });
    pop.addEventListener('input', (e) => { if (e.target.type === 'color') { value = norm(e.target.value); pop.querySelector('.cp-big').style.background = value; pop.querySelector('.cp-hex').value = value.toUpperCase(); pop.querySelectorAll('.cp-sw').forEach((b) => b.classList.toggle('on', b.dataset.c === value)); } });
    pop.addEventListener('change', (e) => { if (e.target.classList.contains('cp-hex')) set(e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`); });
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', key); }, 0);
  });
}
