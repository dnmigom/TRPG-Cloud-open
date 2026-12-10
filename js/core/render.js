// 로그를 화면에 그린다 (읽기 화면 · 편집 화면 공용)
import { esc } from '../parsers/common.js';
import { PRIVATE_PREFIX, EMBED_PREFIX } from './images.js';
import { LOCK_SRC, MISSING_SRC, resolvePrivateImages } from './private-images.js';

export { esc };

// ---------- 색: 배경과 너무 비슷한 이름 색은 읽기 좋게 보정 ----------
function parseColor(c) {
  if (!c) return null;
  let m = c.match(/^#([0-9a-f]{3})$/i);
  if (m) return [...m[1]].map((x) => parseInt(x + x, 16));
  m = c.match(/^#([0-9a-f]{6})/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (m) return m.slice(1, 4).map(Number);
  return null;
}
const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const mix = (rgb, to, t) => rgb.map((v, i) => Math.round(v + (to[i] - v) * t));
export function readableColor(c, theme) {
  const rgb = parseColor(c);
  if (!rgb) return theme === 'dark' ? '#dddddd' : '#444444';
  const l = lum(rgb);
  let out = rgb;
  if (theme === 'dark' && l < 0.35) out = mix(rgb, [255, 255, 255], 0.55);
  if (theme === 'light' && l > 0.6) out = mix(rgb, [0, 0, 0], 0.55);
  return `rgb(${out.join(',')})`;
}
export function toHex(c) {
  const rgb = parseColor(c);
  return rgb ? '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('') : '#888888';
}

// ---------- 이미지 ref → 실제 표시 ----------
function imgSrcAttrs(ref, embedded) {
  if (!ref) return '';
  if (ref.startsWith(PRIVATE_PREFIX)) return `src="${LOCK_SRC}" data-private="${esc(ref.slice(PRIVATE_PREFIX.length))}"`;
  if (ref.startsWith(EMBED_PREFIX)) return `src="${esc(embedded?.[ref.slice(EMBED_PREFIX.length)] || MISSING_SRC)}"`;
  return `src="${esc(ref)}"`;
}

// 본문 HTML 속 이미지를 표시용으로 바꾸기
export function displayText(html, embedded) {
  return html.replace(/<img\b([^>]*?)\ssrc="(private:|ccfolia-img:)([^"]*)"/g, (all, pre, kind, rest) => {
    const attrs = imgSrcAttrs(kind + rest.replace(/&amp;/g, '&'), embedded);
    return `<img${pre} ${attrs}`;
  });
}
// 편집한 본문을 저장용으로 되돌리기
export function storeText(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  tpl.content.querySelectorAll('img[data-private]').forEach((img) => {
    img.setAttribute('src', PRIVATE_PREFIX + img.dataset.private);
    img.removeAttribute('data-private');
    img.removeAttribute('data-loading');
  });
  return tpl.innerHTML;
}

// Roll20 로그는 플레이어가 밝은 배경에 맞춰 글자를 꾸며 두었기 때문에 항상 밝은 바탕으로 보여 준다.
export const messageTheme = (log, theme) => (log.source?.startsWith('roll20') ? 'light' : theme);

// ---------- 메시지 ----------
export const colorOf = (log, m) => log.speakers?.[m.name]?.color || m.color || '';
export const avatarOf = (log, m) => log.speakers?.[m.name]?.avatar || m.avatar || '';

function timeText(m) {
  if (m.timestamp) {
    return new Date(m.timestamp).toLocaleString('ko-KR', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  }
  return m.time || '';
}

function rollHtml(roll) {
  if (!roll) return '';
  const cls = roll.critical ? 'crit' : roll.fumble ? 'fumble' : roll.success ? 'success' : roll.failure ? 'failure' : '';
  return `<div class="roll ${cls}">${roll.secret ? '<span class="roll-secret">비밀</span>' : ''}`
    + `<span class="roll-result">${esc(roll.result).replace(/\n/g, '<br>')}</span></div>`;
}

export function renderMessage(log, m, { edit = false, theme = 'dark', embedded } = {}) {
  const avatar = avatarOf(log, m);
  const head = m.type === 'desc' ? '' : `
      <div class="msg-head">
        <span class="msg-name" style="color:${readableColor(colorOf(log, m), theme)}">${esc(m.name)}</span>
        ${m.tab && m.tab !== 'main' ? `<span class="msg-tab">${esc(m.tab)}</span>` : ''}
        <span class="msg-time">${esc(timeText(m))}</span>
      </div>`;
  return `
    <article class="msg type-${esc(m.type)}${m.hidden ? ' is-hidden' : ''}" data-id="${m.id}">
      ${m.type === 'desc' ? '' : avatar ? `<img class="msg-avatar" ${imgSrcAttrs(avatar, embedded)} alt="" loading="lazy">` : '<div class="msg-avatar empty"></div>'}
      <div class="msg-body">
        ${head}
        <div class="msg-text"${edit ? ' contenteditable="true" data-edit="text"' : ''}>${displayText(m.text, embedded)}</div>
        ${rollHtml(m.roll)}
      </div>
      ${edit ? `<label class="msg-hide"><input type="checkbox" data-edit="hidden"${m.hidden ? ' checked' : ''}> 숨김</label>` : ''}
    </article>`;
}

// ---------- 긴 로그를 조금씩 그리기 ----------
// 스크롤이 끝에 닿을 때마다 chunk개씩 더 그린다.
export function renderList(container, items, renderOne, { chunk = 300, empty = '표시할 메시지가 없어요.' } = {}) {
  container.innerHTML = '';
  if (!items.length) { container.innerHTML = `<p class="hint">${esc(empty)}</p>`; return () => {}; }
  let index = 0;
  const sentinel = document.createElement('div');
  sentinel.className = 'sentinel';
  const more = () => {
    const part = items.slice(index, index + chunk);
    index += part.length;
    const holder = document.createElement('div');
    holder.innerHTML = part.map(renderOne).join('');
    holder.querySelectorAll('.msg-text a[href]').forEach((a) => { a.target = '_blank'; a.rel = 'noopener'; });
    resolvePrivateImages(holder);
    container.insertBefore(holder, sentinel);
    if (index >= items.length) { observer.disconnect(); sentinel.remove(); }
  };
  const observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) more();
  }, { rootMargin: '1500px' });
  container.appendChild(sentinel);
  more();
  if (index < items.length) observer.observe(sentinel);
  return () => observer.disconnect();
}
