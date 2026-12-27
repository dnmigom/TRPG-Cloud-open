// 로그를 화면에 그린다 (읽기 화면 · 편집 화면 · 미리보기 공용)
import { esc } from '../parsers/common.js?v=2026.12.27-e';
import { PRIVATE_PREFIX, EMBED_PREFIX } from './images.js?v=2026.12.27-e';
import { LOCK_SRC, MISSING_SRC, resolvePrivateImages } from './private-images.js?v=2026.12.27-e';
import { tabSetting, TAB_TYPES, speakerVisible, FONTS, STATUSES, msgTabType, tabKey, effTab } from './model.js?v=2026.12.27-e';

export { esc };

// ---------- 색 ----------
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
// 배경과 너무 비슷한 이름 색은 읽기 좋게 보정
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
export function randomColor() {
  const h = Math.floor(Math.random() * 360);
  const s = 55 + Math.random() * 25;
  const l = 55 + Math.random() * 10;
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// ---------- 이미지 ref → 표시 ----------
export function imgSrcAttrs(ref, embedded) {
  if (!ref) return `src="${MISSING_SRC}"`;
  if (ref.startsWith(PRIVATE_PREFIX)) return `src="${LOCK_SRC}" data-private="${esc(ref.slice(PRIVATE_PREFIX.length))}"`;
  if (ref.startsWith(EMBED_PREFIX)) return `src="${esc(embedded?.[ref.slice(EMBED_PREFIX.length)] || MISSING_SRC)}"`;
  return `src="${esc(ref)}"`;
}
// 주사위 결과 글자 → HTML (줄바꿈 문자와 글자로 들어온 <br>을 모두 줄바꿈으로)
const rollText = (s) => esc(String(s ?? '').replace(/<br\s*\/?>/gi, '\n')).replace(/\r?\n/g, '<br>');
export function displayText(html, embedded) {
  return (html || '').replace(/<img\b([^>]*?)\ssrc="(private:|ccfolia-img:)([^"]*)"/g, (all, pre, kind, rest) =>
    `<img${pre} ${imgSrcAttrs(kind + rest.replace(/&amp;/g, '&'), embedded)}`);
}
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

// ---------- 보기 설정 ----------
// 화면 테마: 로그 디자인에서 정했으면 그걸, 아니면 보는 사람 설정
export const messageTheme = (log, readerTheme) => log.design?.theme || readerTheme;

const loadedFonts = new Set();
function loadFont(name) {
  if (!name || loadedFonts.has(name) || FONTS.find((f) => f.value === name)?.local) return;
  loadedFonts.add(name);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@400;700&display=swap`;
  document.head.appendChild(link);
}

// 고른 글꼴을 상자 안의 모든 글자에 (대사 HTML에 다른 글꼴이 들어 있어도) 적용한다.
export function setLogFont(el, font) {
  el.classList.toggle('log-font', !!font);
  if (font) el.style.setProperty('--log-font', `"${font}", var(--font-base)`);
  else el.style.removeProperty('--log-font');
  el.style.fontFamily = '';
}

// 메시지를 담는 상자에 디자인을 입힌다.
export function applyDesign(box, log, readerTheme) {
  const d = log.design;
  const theme = messageTheme(log, readerTheme);
  box.dataset.theme = theme;
  box.classList.toggle('src-roll20', !!log.source?.startsWith('roll20'));
  // Roll20 로그 + 티스토리 테마: 테마의 색 변수를 상자에 넣는다
  const r20t = !!log.source?.startsWith('roll20') && d.r20Theme === 'tistory';
  box.classList.toggle('r20-tistory', r20t);
  for (const [k, v] of Object.entries(d.r20Vars || {})) {
    if (r20t) box.style.setProperty(`--${k}`, v); else box.style.removeProperty(`--${k}`);
  }
  const flags = {
    'd-dividers': d.dividers, 'd-gray-chat': d.grayChat, 'd-hide-avatar': d.hideAvatar,
    'd-face-crop': d.faceCrop, 'd-avatar-nobg': d.avatarNoBg, 'd-mine-gray': d.mineGray, 'd-table-fit': d.tableFit,
  };
  for (const [cls, on] of Object.entries(flags)) box.classList.toggle(cls, !!on);
  loadFont(d.font);
  setLogFont(box, d.font);
  box.style.fontSize = `${d.fontSize || 15}px`;
  return theme;
}

// 읽기 화면·공유본에 나오는 블록 (숨긴 메시지·끈 탭 제외)
export const isOff = (log, m) => m.kind === 'message' && (m.hidden || !tabSetting(log, effTab(log, m)).visible || !speakerVisible(log, m.name));
export function visibleBlocks(log) {
  // 숨긴 블록이 섹션의 첫 블록이면, 섹션 표시를 다음에 보이는 블록으로 넘긴다
  const out = [];
  let carry = null;
  for (const m of log.messages) {
    if (isOff(log, m)) { if (m.section && carry === null) carry = m.section; continue; }
    if (carry !== null && !m.section) { out.push({ ...m, section: carry }); carry = null; continue; }
    carry = null;
    out.push(m);
  }
  return out;
}

// 섹션 번호: 섹션 표시가 붙은 블록 id → 1, 2, 3 …
export function sectionNumbers(blocks) {
  const map = new Map();
  for (const m of blocks) if (m.section) map.set(m.id, map.size + 1);
  return map;
}

// ---------- 앞뒤 메시지를 보고 통합 여부 계산 ----------
// 이 메시지의 발언자가 나레이션 캐릭터면 그 카드 설정을, 아니면 null
export function narratorOf(log, m) {
  if (!m.name) return null;
  const n = (log.narrators || []).find((x) => x.name === m.name);
  if (!n) return null;
  // 나레이션 출력은 메인·비밀 탭에서 (잡담·정보 탭에서는 보통 대사처럼 이름과 함께)
  const t = msgTabType(log, m);
  return t === 'main' || t === 'secret' ? n : null;
}
export const isNarrator = (log, m) => !!narratorOf(log, m);

export function decorate(log, items) {
  return items.map((m, i) => {
    const prev = items[i - 1];
    const d = { m, cont: false, joinPrev: false, tabBreak: false };
    if (m.kind !== 'message' || !prev || prev.kind !== 'message') return d;
    const sameTab = tabKey(log, prev) === tabKey(log, m);
    d.tabBreak = !sameTab;   // 탭이 바뀌는 곳(잡담 캐릭터로 바뀌는 곳 포함)에는 항상 구분선
    const ts = { type: msgTabType(log, m) };
    if (m.type === 'system' || prev.type === 'system') return d;
    // 코코포리아·Roll20 모두 탭 메뉴의 통합 설정을 따른다.
    // (Roll20의 묘사·감정 표현 메시지는 이름 없이 따로 보여서 통합하지 않는다)
    const plain = (x) => !['desc', 'emote'].includes(x.type);
    d.joinPrev = sameTab && !!log.tabOptions.mergeTab[ts.type] && plain(m) && plain(prev);
    d.cont = sameTab && !!m.name && prev.name === m.name && !!log.tabOptions.mergeSpeaker[ts.type]
      && plain(m) && plain(prev) && !isNarrator(log, m) && !isNarrator(log, prev);
    return d;
  });
}

// ---------- 블록 그리기 ----------
export const colorOf = (log, m) => log.speakers?.[m.name]?.color || m.color || '';
// 캐릭터 메뉴에서 "스탠딩 없음"으로 정한 캐릭터는 공통·대사별 스탠딩 모두 안 보임 (자리는 그대로)
export const avatarOf = (log, m) => (log.speakers?.[m.name]?.noAvatar ? '' : log.speakers?.[m.name]?.avatar || m.avatar || '');

// 이름 → 이름 색 (캐릭터 설정 > 그 캐릭터의 첫 메시지 색)
const nameColorCache = new WeakMap();
function nameColor(log, name) {
  if (log.speakers?.[name]?.color) return log.speakers[name].color;
  let map = nameColorCache.get(log.messages);
  if (!map) {
    map = {};
    for (const m of log.messages) if (m.kind === 'message' && m.name && m.color && !map[m.name]) map[m.name] = m.color;
    nameColorCache.set(log.messages, map);
  }
  return map[name] || '';
}

// 코코포리아 system 로그: 인물처럼 보이지 않고 한 줄 카드로.
// "[ 캐릭터 ] 침식 : 82 → 89" 의 [ 캐릭터 ] 부분은 그 캐릭터의 이름 색으로.
function systemHtml(log, m, theme) {
  const text = displayText(m.text).replace(/^\[\s*([^\]<]+?)\s*\]/, (all, name) => {
    const c = nameColor(log, name.replace(/&amp;/g, '&'));
    return `<span class="sys-name">[ <b${c ? ` style="color:${readableColor(c, theme)}"` : ''}>${name}</b> ]</span>`;
  });
  return `<article class="msg type-system sys${isOff(log, m) ? ' is-hidden' : ''}"><div class="sys-card">${text}${m.roll ? ` <span class="sys-roll">${rollText(m.roll.result)}</span>` : ''}</div></article>`;
}

function timeText(m) {
  if (m.timestamp) {
    return new Date(m.timestamp).toLocaleString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  return m.time || '';
}

function rollHtml(roll, color) {
  if (!roll) return '';
  const cls = roll.critical ? 'crit' : roll.fumble ? 'fumble' : roll.success ? 'success' : roll.failure ? 'failure' : '';
  // 명령어 태그는 대사 아래 별도의 줄로
  return `<div class="roll ${cls}"${color ? ` style="--roll-c:${color}"` : ''}>${roll.secret ? '<span class="roll-secret">비밀</span>' : ''}`
    + `<span class="roll-result">${rollText(roll.result)}</span></div>`;
}

function messageHtml(log, d, { theme, embedded }) {
  const { m } = d;
  if (m.type === 'system') return systemHtml(log, m, theme);
  const ts = { ...tabSetting(log, effTab(log, m)), type: msgTabType(log, m) };
  const narr = narratorOf(log, m);
  const desc = m.type === 'desc';
  const showHead = !d.cont && !narr && !desc;
  const avatar = avatarOf(log, m);
  const tabLabel = log.tabOptions.showNameOn && log.tabOptions.showName[ts.type] && !d.joinPrev && !narr && !d.cont
    ? `<span class="msg-tab">${esc(ts.label)}</span>` : '';
  const textStyle = [ts.bold ? 'font-weight:700' : '', ts.italic ? 'font-style:italic' : '', ts.textColor ? `color:${readableColor(ts.textColor, theme)}` : ''].filter(Boolean).join(';');
  const cls = [
    'msg', `type-${m.type}`, `tabtype-${ts.type}`,
    d.cont && 'cont', d.joinPrev && 'join-prev', m.mine && 'mine', isOff(log, m) && 'is-hidden',
    narr && `narr narr-${narr.style}`, narr?.split && 'narr-split',
  ].filter(Boolean).join(' ');
  const chat = ts.type === 'chat';   // 잡담 탭·잡담 캐릭터: 스탠딩 없이 이름과 대사만
  // 잡담에서 같은 사람이 이어서 말할 때: 안 보이는 이름 자리를 두어 첫 대사의 글 시작 위치에 맞춘다
  const ghostLabel = chat && d.cont && log.tabOptions.showNameOn && log.tabOptions.showName[ts.type] ? `<span class="msg-tab">${esc(ts.label)}</span>` : '';
  const avatarHtml = narr || desc || chat ? ''
    : showHead && avatar && !imgSrcAttrs(avatar, embedded).includes(MISSING_SRC) ? `<img class="msg-avatar" ${imgSrcAttrs(avatar, embedded)} alt="" loading="lazy">`
    : '<div class="msg-avatar empty"></div>';
  return `
    <article class="${cls}" style="--tab-color:${esc(ts.color || 'var(--accent)')}">
      ${avatarHtml}
      <div class="msg-body">
        ${tabLabel && !showHead ? `<div class="msg-head">${tabLabel}</div>` : ''}
        ${chat && d.cont && m.name ? `<div class="msg-head ghost" aria-hidden="true"><span class="msg-name">${esc(m.name)}</span>${ghostLabel}</div>` : ''}
        ${showHead ? `<div class="msg-head">
          <span class="msg-name" style="color:${readableColor(colorOf(log, m), theme)}">${esc(m.name)}</span>
          ${tabLabel}${chat ? '' : `<span class="msg-time">${esc(timeText(m))}</span>`}</div>` : ''}
        <div class="msg-text"${textStyle ? ` style="${textStyle}"` : ''}>${displayText(m.text, embedded)}</div>
        ${rollHtml(m.roll, readableColor(colorOf(log, m), theme))}
      </div>
    </article>`;
}

function blockHtml(log, d, opts) {
  const { m } = d;
  if (m.kind === 'section') return `<div class="blk-section" id="sec-${m.id}"><span>${esc(m.title || '목차')}</span></div>`;
  if (m.kind === 'image') {
    const w = m.width ? `width:${Number(m.width)}${m.unit === 'px' ? 'px' : '%'}` : 'width:100%';
    return `<figure class="blk-image"><img ${imgSrcAttrs(m.src, opts.embedded)} alt="" loading="lazy" style="${w}"></figure>`;
  }
  if (m.kind === 'bgm') return `<div class="blk-bgm"><button type="button" class="bgm-btn" data-bgm="${esc(m.url)}"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i> ${esc(m.title || 'BGM')}</button></div>`;
  return messageHtml(log, d, opts);
}

// opts: { theme, embedded, edit: true | false, selected: Set }
export function renderBlock(log, d, opts = {}) {
  const { m } = d;
  const edit = opts.edit;
  const sel = opts.selected;
  let tools = '';
  if (edit) {
    const hideBtn = m.kind === 'message' ? `<button data-act="hide" title="${m.hidden ? '다시 보이기' : '숨기기'}">${m.hidden ? '<i class="fa-solid fa-eye" aria-hidden="true"></i>' : '<i class="fa-solid fa-eye-slash" aria-hidden="true"></i>'}</button>` : '';
    const I = (n) => `<i class="fa-solid fa-${n}" aria-hidden="true"></i>`;
    // 블록에 마우스를 올리면 아래 가운데에 도구 막대 하나 (블록 도구 + 아래에 넣기)
    tools = `<div class="blk-bar">
        <span class="blk-no">#${m.id}</span>
        ${m.section ? '' : `<button data-act="split" title="이 블록부터 새 목차">${I('bookmark')}</button>`}
        <button data-act="up" title="위로">${I('arrow-up')}</button><button data-act="down" title="아래로">${I('arrow-down')}</button>
        ${m.kind === 'message' ? `<button data-act="hide" title="${m.hidden ? '다시 보이기' : '숨기기'}">${I(m.hidden ? 'eye' : 'eye-slash')}</button>` : ''}
        <button data-act="edit" title="편집">${I('pen')}</button><button data-act="del" title="삭제">${I('trash-can')}</button>
        <span class="blk-bar-sep" aria-hidden="true"></span>
        <button data-ins="image" title="아래에 삽화 넣기">${I('image')}</button><button data-ins="bgm" title="아래에 BGM 넣기">${I('music')}</button><button data-ins="message" title="아래에 대사 추가">${I('comment-medical')}</button>
      </div>`;
  }
  const check = sel ? `<input type="checkbox" class="blk-check"${sel.has(m.id) ? ' checked' : ''}>` : '';
  const cls = ['blk', `kind-${m.kind}`, d.cont && 'cont', d.joinPrev && 'join-prev', d.tabBreak && 'tab-break', sel?.has(m.id) && 'selected'].filter(Boolean).join(' ');
  // 섹션의 첫 블록: 편집기에서만 오른쪽에 태그 (읽기 화면에서는 보이지 않고 목차로만 쓰여요)
  const secTag = edit && m.section ? `<div class="sec-tag" title="여기서부터 새 목차">
      <span class="sec-no"><i class="fa-solid fa-bookmark" aria-hidden="true"></i>${opts.sectionNo?.get(m.id) || ''}</span><span class="sec-title">${esc(m.section)}</span>
      <button data-act="sec-edit" title="목차 제목 바꾸기"><i class="fa-solid fa-pen" aria-hidden="true"></i></button><button data-act="sec-del" title="분할 없애기"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>` : '';
  return `<div class="${cls}${m.section ? ' sec-start' : ''}" data-id="${m.id}"${m.section ? ` id="sec-${m.id}"` : ''}>${check}${secTag}${blockHtml(log, d, opts)}${tools}</div>`;
}

// ---------- 긴 로그를 조금씩 그리기 ----------
// 반환: { stop(), count(), ensure(index) }
// fillAll: 처음 몇 묶음을 그린 뒤 나머지도 쉬는 틈에 계속 그려 둔다 (읽기 화면 — Ctrl+F로 로그 전체를 찾을 수 있게)
export function renderList(container, items, renderOne, { chunk = 300, initial = 0, empty = '표시할 메시지가 없어요.', onChunk, fillAll = false } = {}) {
  container.innerHTML = '';
  if (!items.length) {
    container.innerHTML = `<p class="hint">${esc(empty)}</p>`;
    return { stop() {}, count: () => 0, ensure() {} };
  }
  let index = 0;
  let stopped = false;
  // 비공개 이미지는 그 묶음이 화면 가까이 왔을 때 불러오기 (미리 그려 둔 묶음이 한꺼번에 요청하지 않도록)
  const imgObserver = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { imgObserver.unobserve(e.target); resolvePrivateImages(e.target); }
  }, { rootMargin: '1500px' });
  const sentinel = document.createElement('div');
  sentinel.className = 'sentinel';
  container.appendChild(sentinel);
  const more = (n = chunk) => {
    if (index >= items.length) return;
    const part = items.slice(index, index + n);
    const html = part.map((it, k) => renderOne(it, index + k)).join('');
    index += part.length;
    const holder = document.createElement('div');
    holder.className = 'chunk';
    holder.innerHTML = html;
    holder.querySelectorAll('.msg-text a[href]').forEach((a) => { a.target = '_blank'; a.rel = 'noopener'; });
    container.insertBefore(holder, sentinel);
    imgObserver.observe(holder);
    onChunk?.(holder);
    if (index >= items.length) { observer.disconnect(); sentinel.remove(); }
  };
  const observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) more();
  }, { rootMargin: '1500px' });
  more(Math.max(chunk, initial));
  if (index < items.length) observer.observe(sentinel);
  if (fillAll) {
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 30));
    const step = () => { if (stopped || index >= items.length) return; more(); idle(step); };
    idle(step);
  }
  return {
    stop: () => { stopped = true; observer.disconnect(); imgObserver.disconnect(); },
    count: () => index,
    ensure: (i) => { if (i >= index) more(i - index + chunk); },
  };
}

// ---------- 목차와 BGM (읽기 화면) ----------
export function youtubeId(url = '') {
  const m = url.match(/(?:youtu\.be\/|v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/);
  return m ? m[1] : '';
}

export function setupBgmPlayer(root) {
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('.bgm-btn');
    if (!btn || btn.closest('[data-editing]')) return;
    const id = youtubeId(btn.dataset.bgm);
    if (!id) return;
    let player = document.getElementById('bgm-player');
    if (!player) {
      player = document.createElement('div');
      player.id = 'bgm-player';
      player.className = 'bgm-player';
      document.body.appendChild(player);
    }
    player.innerHTML = `<div class="bgm-bar"><span><i class="fa-solid fa-music" aria-hidden="true"></i> ${esc(btn.textContent.trim())}</span><button type="button" title="닫기"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
      <iframe src="https://www.youtube.com/embed/${id}?autoplay=1&loop=1&playlist=${id}" allow="autoplay; encrypted-media" title="BGM"></iframe>`;
    player.querySelector('button').onclick = () => player.remove();
  });
}

export const TAB_TYPE_LABELS = TAB_TYPES;

// ---------- 로그 정보 (상태·GM·PL·날짜) ----------
export const statusBadge = (status, color = '') => (STATUSES[status] ? `<span class="status status-${esc(status)}"${color ? ` style="background:${esc(color)}"` : ''}>${STATUSES[status]}</span>` : '');
export function dateRange(a, b) {
  const f = (d) => (d ? d.replace(/-/g, '.') : '');
  if (!a && !b) return '';
  if (a && b && a !== b) return `${f(a)} ~ ${f(b)}`;
  return f(a || b) + (a && !b ? ' ~' : '');
}
export function infoHtml(info) {
  const parts = [];
  if (info.gm) parts.push(`<span><b>GM</b> ${esc(info.gm)}</span>`);
  if (info.pl) parts.push(`<span><b>PL</b> ${esc(info.pl)}</span>`);
  const dr = dateRange(info.startDate, info.endDate);
  if (dr) parts.push(`<span><i class="fa-solid fa-calendar" aria-hidden="true"></i> ${esc(dr)}</span>`);
  return parts.join('');
}
