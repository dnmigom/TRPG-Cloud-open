// 편집 화면
//  - 코코포리아 로그: 블록 편집 (분할·삽화·BGM·대사 추가, 탭/캐릭터/삽화/디자인 설정, 블록 선택 모드)
//  - Roll20 로그: 메시지 편집 (추가·편집·삭제, 일괄 편집, 디자인 옵션)
import { CONFIG } from '../../config.js?v=2026.12.27-d';
import { getToken, listFiles, cdnUrl, REPO } from '../core/github.js?v=2026.12.27-d';
import {
  loadLog, saveLog, deleteLog, loadOriginal, loadSettings, saveSettings, designGroup, loadIndex,
} from '../core/store.js?v=2026.12.27-d';
import { parseLogFile, decodeBytes } from '../parsers/detect.js?v=2026.12.27-d';
import { sanitizeHTML, esc } from '../parsers/common.js?v=2026.12.27-d';
import {
  normalizeLog, readerTabs, effTab, CHAT_TAB, R20_VAR_LABELS, nextId, indexOfId, tabSetting, TAB_TYPES, FONTS, plainText, isRoll20Hidden, newNarrator, renameSpeaker, STATUSES, speakerVisible,
} from '../core/model.js?v=2026.12.27-d';
import {
  collectImageRefs, refKind, migrateImages, replaceWithFile, replaceWithUrl, retryImage, changePrivacy,
  storeImages, PRIVATE_PREFIX, EMBED_PREFIX,
  removeImage,
} from '../core/images.js?v=2026.12.27-d';
import { LOCK_SRC, MISSING_SRC, resolvePrivateImages } from '../core/private-images.js?v=2026.12.27-d';
import { publishShare, unpublishShare, shareUrl } from '../core/share.js?v=2026.12.27-d';
import {
  renderBlock, renderList, decorate, applyDesign, sectionNumbers, displayText, storeText, toHex, randomColor, youtubeId, imgSrcAttrs, statusBadge, dateRange,
} from '../core/render.js?v=2026.12.27-d';
import { $, setupPage, toast, busy, copyText, downloadFile, getTheme, params } from '../core/ui.js?v=2026.12.27-d';
import { countInHtml, replaceInHtml, countInText, replaceInText, highlight } from '../core/replace.js?v=2026.12.27-d';
import { pickColor, colorButtonHtml } from '../core/colorpicker.js?v=2026.12.27-d';
import { campaignFieldHtml, bindCampaignField } from '../core/campaign.js?v=2026.12.27-d';
import { COVER_SHAPES, shapeOfImg, STAMP_COLORS as RULE_COLORS } from '../core/cover.js?v=2026.12.27-d';
import { tagColor } from '../core/listtools.js?v=2026.12.27-d';

setupPage('edit');
const app = $('#app');
app.classList.add('wide');
const id = params.get('id');
const CONFIRM_KEY = 'trpg-log:confirm-delete';

let log = null;
let isRoll20 = false;          // Roll20 로그면 Roll20에만 있는 기능(숨김 메시지·내 메시지·표)도 보여요
let panel = 'basic';
let dirty = false;
let list = null;
let selected = null;           // 블록 선택 모드일 때 Set
const filters = { tab: '', who: '', hiddenOnly: false };
const history = { undo: [], redo: [] };

init();

async function init() {
  if (!getToken()) { app.innerHTML = '<section class="card"><p>편집하려면 <i class="fa-solid fa-gear" aria-hidden="true"></i> 연결하기에서 토큰을 넣어 주세요.</p></section>'; return; }
  try {
    log = await loadLog(id);
  } catch (e) {
    app.innerHTML = `<section class="card"><p>로그를 불러오지 못했어요: ${esc(e.message)}</p></section>`;
    return;
  }
  isRoll20 = log.source.startsWith('roll20');
  if (location.hash === '#images') panel = 'chars';
try { campaigns = (await loadIndex()).map((e) => e.campaign).filter(Boolean); } catch { campaigns = []; }
  try { campaignColors = (await loadSettings())?.filterMeta?.list?.campaign?.colors || {}; } catch { campaignColors = {}; }
  layout();
  drawAll();
  stickBars();
}

// 머리글 · 탭/발언자 줄 · 블록 선택 막대가 스크롤할 때 서로 가리지 않도록 실제 높이를 재서 쌓기
// (탭/발언자 줄이 두 줄로 늘어나도 선택 막대가 그 아래에 붙어요)
function stickBars() {
  const header = document.querySelector('.site-header');
  const tb = document.querySelector('.ed-toolbar');
  if (!tb) return;
  const set = () => {
    const hh = header?.offsetHeight || 0;
    document.documentElement.style.setProperty('--ed-tb-top', `${hh}px`);
    document.documentElement.style.setProperty('--ed-sel-top', `${hh + tb.offsetHeight + 6}px`);
  };
  const ro = new ResizeObserver(set);
  ro.observe(tb);
  if (header) ro.observe(header);
  set();
}

// ================= 상태 · 실행 취소 =================
function setDirty(v = true) {
  dirty = v;
  const b = $('#btn-save');
  b.disabled = !v;
  b.textContent = v ? '저장하기 •' : '저장됨';
}
function updateUndo() {
  $('#btn-undo').disabled = !history.undo.length;
  $('#btn-redo').disabled = !history.redo.length;
}
function snapshot() {
  history.undo.push(JSON.stringify(log));
  if (history.undo.length > 40) history.undo.shift();
  history.redo = [];
  updateUndo();
}
function undo() {
  if (!history.undo.length) return;
  history.redo.push(JSON.stringify(log));
  log = JSON.parse(history.undo.pop());
  setDirty(); updateUndo(); drawAll();
}
function redo() {
  if (!history.redo.length) return;
  history.undo.push(JSON.stringify(log));
  log = JSON.parse(history.redo.pop());
  setDirty(); updateUndo(); drawAll();
}
// 바꾸기 전 상태를 기록하고, 바꾼 뒤 다시 그린다.
function change(fn, { all = false } = {}) {
  snapshot();
  fn();
  setDirty();
  if (all) drawAll(); else { drawList(); drawHeader(); }
}

// ================= 화면 틀 =================
// 코코포리아·Roll20 모두 같은 편집기를 쓴다. 로그마다 다른 부분은 각 메뉴 안에서 알아서 보이거나 숨는다.
const PANELS = [['basic', '기본'], ['tabs', '탭'], ['chars', '캐릭터'], ['illust', '삽화'], ['design', '디자인'], ['etc', '기타']];

function layout() {
  app.innerHTML = `
    <div class="editor">
      <aside class="ed-side card">
        <div class="ed-head">
          <div class="meta" id="ed-source"></div>
          <div class="ed-title" id="ed-title"></div>
          <div class="row">
            <button id="btn-save" class="btn primary small" disabled>저장됨</button>
            <button id="btn-undo" class="btn small" disabled title="실행 취소 (Ctrl+Z)"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> 실행 취소</button>
            <button id="btn-redo" class="btn small" disabled title="다시 실행 (Ctrl+Y)"><i class="fa-solid fa-rotate-right" aria-hidden="true"></i></button>
            <a class="btn small" href="read.html?id=${encodeURIComponent(id)}"><i class="fa-solid fa-book-open" aria-hidden="true"></i> 읽기</a>
          </div>
        </div>
        <nav class="ed-tabs">${PANELS.map(([k, l]) => `<button data-panel="${k}">${l}</button>`).join('')}</nav>
        <div id="ed-panel" class="ed-panel"></div>
      </aside>
      <div class="ed-resizer" title="끌어서 왼쪽 메뉴 너비 조절 (두 번 누르면 원래대로)"></div>
      <section class="ed-main">
        <div class="card ed-toolbar">
          <div class="fr-box" title="대사·주사위 결과·목차 제목 속 글자를 찾아 바꿔요 (찾기만 할 때는 Ctrl+F)">
            <b class="meta">찾아 바꾸기</b>
            <input type="text" id="fr-find" placeholder="찾을 말">
            <span class="fr-arrow"><i class="fa-solid fa-arrow-right" aria-hidden="true"></i></span>
            <input type="text" id="fr-rep" placeholder="바꿀 말">
            <button class="btn small" id="fr-prev" title="이전 찾기"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
            <button class="btn small" id="fr-next" title="다음 찾기"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
            <span class="meta fr-count" id="fr-count"></span>
            <button class="btn small" id="fr-one" title="지금 표시된 곳 하나만 바꾸고 다음으로">바꾸기</button>
            <button class="btn small primary" id="fr-all" title="찾은 곳을 한 번에 모두 바꾸기">모두 바꾸기</button>
          </div>
          <select id="f-tab" title="특정 탭만 보기 (결과물에는 적용되지 않아요)"></select>
          <select id="f-who" title="특정 캐릭터 메시지만 보기 (결과물에는 적용되지 않아요)"></select>
          <label class="check" title="숨긴 대사와, 캐릭터·탭 토글을 꺼서 안 보이는 대사만 보기"><input type="checkbox" id="f-hidden"> 숨긴·끈 것만</label>
          <button id="btn-select" class="btn small"><i class="fa-solid fa-square-check" aria-hidden="true"></i> 블록 선택 모드</button>
          <span class="meta" id="f-count"></span>
        </div>
        <div id="sel-bar" class="card sel-bar" hidden></div>
        <div class="card log-card"><div id="messages" class="messages editing" data-editing></div></div>
      </section>
    </div>
    <dialog id="dlg-form" class="dialog wide"></dialog>
    <dialog id="dlg-orig" class="dialog full">
      <div class="row between"><h3 id="orig-title">원본</h3><form method="dialog"><button class="btn ghost">닫기</button></form></div>
      <div id="orig-body" class="orig-body"></div>
    </dialog>`;

  setupResizer();
  $('#btn-save').onclick = save;
  $('#btn-undo').onclick = undo;
  $('#btn-redo').onclick = redo;
  app.querySelector('.ed-tabs').onclick = (e) => {
    const k = e.target.dataset.panel;
    if (k) { panel = k; drawPanel(); }
  };
  setupFindReplace();
  $('#f-tab')?.addEventListener('change', (e) => { filters.tab = e.target.value; drawList(false); });
  $('#f-who').addEventListener('change', (e) => { filters.who = e.target.value; drawList(false); });
  $('#f-hidden').addEventListener('change', (e) => { filters.hiddenOnly = e.target.checked; drawList(false); });
  $('#btn-select')?.addEventListener('click', toggleSelectMode);
  $('#messages').addEventListener('click', onListClick);
  $('#messages').addEventListener('change', onListChange);
  window.addEventListener('themechange', () => drawList());
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || document.querySelector('dialog[open]')) return;
    const t = e.target;
    if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
    if (k === 's') { e.preventDefault(); if (dirty) save(); }
  });
}

// 왼쪽 메뉴 너비: 오른쪽 가장자리를 끌어서 조절, 브라우저에 기억
const SIDE_KEY = 'trpg-log:side-width';
function setupResizer() {
  const editor = app.querySelector('.editor');
  const handle = app.querySelector('.ed-resizer');
  const setW = (w) => { editor.style.setProperty('--side-w', `${Math.round(Math.min(760, Math.max(340, w)))}px`); };
  try { const w = Number(localStorage.getItem(SIDE_KEY)); if (w) setW(w); } catch { /* 무시 */ }
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const left = app.querySelector('.ed-side').getBoundingClientRect().left;
    const move = (ev) => setW(ev.clientX - left);
    const up = () => {
      handle.removeEventListener('pointermove', move);
      try { localStorage.setItem(SIDE_KEY, String(parseInt(getComputedStyle(editor).getPropertyValue('--side-w'), 10))); } catch { /* 무시 */ }
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up, { once: true });
  });
  handle.addEventListener('dblclick', () => { editor.style.removeProperty('--side-w'); try { localStorage.removeItem(SIDE_KEY); } catch { /* 무시 */ } });
}

function drawHeader() {
  document.title = `${log.title} 편집 · ${CONFIG.SITE_TITLE}`;
  $('#ed-source').textContent = `${log.sourceLabel} · 로그 편집`;
  $('#ed-title').textContent = log.title;
  const names = speakerNames();
  const whoSel = $('#f-who');
  const cur = whoSel.value;
  whoSel.innerHTML = '<option value="">모든 발언자</option>'
    + (log.messages.some((m) => m.kind === 'message' && !m.name) ? '<option value="__none__">이름 없는 메시지</option>' : '')
    + names.map((n) => `<option>${esc(n)}</option>`).join('');
  whoSel.value = [...whoSel.options].some((o) => o.value === cur) ? cur : '';
  filters.who = whoSel.value;
  const tabSel = $('#f-tab');
  if (tabSel) {
    const t = tabSel.value;
    const tabs = readerTabs(log);   // 잡담 캐릭터가 있으면 other 포함
    tabSel.innerHTML = '<option value="">모든 탭</option>' + tabs.map((x) => `<option value="${esc(x)}">${esc(tabSetting(log, x).label)}${x === CHAT_TAB && !log.tabs.includes(x) ? ' (잡담 캐릭터)' : ''}</option>`).join('');
    tabSel.value = tabs.includes(t) ? t : '';
    filters.tab = tabSel.value;
  }
}

function drawAll() {
  drawHeader();
  drawPanel();
  drawList();
  updateUndo();
}

// ================= 메시지 목록 =================
function filteredItems() {
  const filtering = filters.tab || filters.who || filters.hiddenOnly;
  return log.messages.filter((m) => {
    if (m.kind !== 'message') return !filtering;
    // 캐릭터 탭의 발언자 토글, 탭 메뉴의 탭 토글을 끈 대사는 미리보기에서 빠진다 (위쪽 발언자·탭 목록과 같은 방식)
    const off = !speakerVisible(log, m.name) || !tabSetting(log, m.tab).visible;
    if (filters.hiddenOnly) { if (!m.hidden && !off) return false; } else if (off) return false;
    if (filters.tab && effTab(log, m) !== filters.tab) return false;
    if (filters.who === '__none__' ? !!m.name : filters.who && m.name !== filters.who) return false;
    return true;
  });
}

function drawList(keepScroll = true) {
  const keep = keepScroll ? (list?.count() || 0) : 0;
  const y = window.scrollY;
  list?.stop();
  const box = $('#messages');
  const theme = applyDesign(box, log, getTheme());
  app.querySelector('.log-card').dataset.theme = theme;
  const items = filteredItems();
  const decorated = decorate(log, items);
  const sectionNo = sectionNumbers(log.messages);
  list = renderList(box, decorated, (d) => renderBlock(log, d, { theme, edit: true, selected, sectionNo }), { chunk: CONFIG.RENDER_CHUNK, initial: keep, onChunk: (h) => highlight(h, fr.term) });
  if (keepScroll) window.scrollTo(0, y);
  const total = log.messages.filter((m) => m.kind === 'message').length;
  $('#f-count').textContent = items.length === log.messages.length ? `블록 ${items.length}개` : `${items.length}개 표시 / 메시지 ${total}개`;
  drawSelBar();
  refreshMatches();
}

// ================= 찾아 바꾸기 =================
const fr = { term: '', matches: [], cur: -1 };   // matches: [{ id, n }] 미리보기 순서대로
function refreshMatches() {
  const out = [];
  if (fr.term) {
    for (const m of filteredItems()) {
      const c = m.kind === 'message' ? countInHtml(m.text, fr.term) + countInText(m.roll?.result, fr.term)
        : m.kind === 'section' ? countInText(m.title, fr.term) : 0;
      for (let n = 0; n < c; n++) out.push({ id: m.id, n });
    }
  }
  fr.matches = out;
  if (fr.cur >= out.length) fr.cur = out.length - 1;
  const el = $('#fr-count');
  if (el) el.textContent = fr.term ? (out.length ? `${fr.cur >= 0 ? fr.cur + 1 : 0}/${out.length}` : '없음') : '';
}
function showMatch() {
  app.querySelectorAll('mark.fr-hit.cur').forEach((x) => x.classList.remove('cur'));
  const mt = fr.matches[fr.cur];
  if (!mt) return;
  const items = filteredItems();
  list.ensure(items.findIndex((m) => m.id === mt.id));
  const mk = app.querySelectorAll(`#messages .blk[data-id="${mt.id}"] mark.fr-hit`)[mt.n];
  if (mk) { mk.classList.add('cur'); mk.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  $('#fr-count').textContent = `${fr.cur + 1}/${fr.matches.length}`;
}
function setupFindReplace() {
  const find = $('#fr-find');
  let t = null;
  find.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => { fr.term = find.value; fr.cur = -1; drawList(); }, 250);
  });
  const step = (d) => {
    if (!fr.term) return find.focus();
    if (!fr.matches.length) return toast('찾는 말이 없어요.', true);
    fr.cur = (fr.cur + d + fr.matches.length) % fr.matches.length;
    showMatch();
  };
  $('#fr-next').onclick = () => step(1);
  $('#fr-prev').onclick = () => step(-1);
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); } });
  $('#fr-one').onclick = () => {
    if (!fr.term) return find.focus();
    if (!fr.matches.length) return toast('찾는 말이 없어요.', true);
    if (fr.cur < 0) { fr.cur = 0; showMatch(); return; }   // 처음엔 어디를 바꿀지 먼저 보여 줌
    const mt = fr.matches[fr.cur];
    const m = log.messages[indexOfId(log, mt.id)];
    const rep = $('#fr-rep').value;
    change(() => {
      if (m.kind === 'section') { m.title = replaceInText(m.title, fr.term, rep, mt.n); return; }
      const inText = countInHtml(m.text, fr.term);   // 대사 글자 다음에 주사위 결과 순서
      if (mt.n < inText) m.text = replaceInHtml(m.text, fr.term, rep, mt.n).html;
      else if (m.roll) m.roll.result = replaceInText(m.roll.result, fr.term, rep, mt.n - inText);
    });
    // 바꾼 뒤에는 같은 순번이 다음 찾은 곳이 된다
    if (fr.matches.length) { fr.cur = Math.min(fr.cur, fr.matches.length - 1); showMatch(); } else { $('#fr-count').textContent = '모두 바꿨어요'; }
  };
  $('#fr-all').onclick = () => {
    if (!fr.term) return find.focus();
    const rep = $('#fr-rep').value;
    let total = 0;
    for (const m of log.messages) {
      if (m.kind === 'message') total += countInHtml(m.text, fr.term) + countInText(m.roll?.result, fr.term);
      if (m.kind === 'section') total += countInText(m.title, fr.term);
    }
    if (!total) return toast('찾는 말이 없어요.', true);
    if (!confirm(`"${fr.term}"을(를) "${rep}"(으)로 ${total}곳 모두 바꿀까요?\n(숨기거나 꺼 둔 대사도 포함돼요. 실행 취소로 되돌릴 수 있어요.)`)) return;
    change(() => {
      for (const m of log.messages) {
        if (m.kind === 'message') {
          m.text = replaceInHtml(m.text, fr.term, rep).html;
          if (m.roll?.result) m.roll.result = replaceInText(m.roll.result, fr.term, rep);
        }
        if (m.kind === 'section' && m.title) m.title = replaceInText(m.title, fr.term, rep);
      }
    });
    fr.cur = -1;
    refreshMatches();
    toast(`${total}곳을 바꿨어요.`);
  };
}

function scrollToBlock(bid) {
  const items = filteredItems();
  const idx = items.findIndex((m) => m.id === bid);
  if (idx < 0) return;
  list.ensure(idx);
  const el = $(`#messages .blk[data-id="${bid}"]`);
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el?.classList.add('flash');
  setTimeout(() => el?.classList.remove('flash'), 1200);
}

function move(bid, dir) {
  const i = indexOfId(log, bid);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= log.messages.length) return;
  [log.messages[i], log.messages[j]] = [log.messages[j], log.messages[i]];
}
function insertAfter(bid, block) {
  const i = bid === null ? log.messages.length - 1 : indexOfId(log, bid);
  log.messages.splice(i + 1, 0, block);
  if (block.kind === 'message' && block.tab && !log.tabs.includes(block.tab)) log.tabs.push(block.tab);
}

function confirmDelete() {
  try { return localStorage.getItem(CONFIRM_KEY) !== 'off'; } catch { return true; }
}

function onListClick(e) {
  const blk = e.target.closest('.blk');
  if (!blk) return;
  const bid = Number(blk.dataset.id);
  const m = log.messages[indexOfId(log, bid)];
  const act = e.target.closest('[data-act]')?.dataset.act;
  const ins = e.target.closest('[data-ins]')?.dataset.ins;
  if (act === 'up') change(() => move(bid, -1));
  if (act === 'down') change(() => move(bid, 1));
  if (act === 'hide') change(() => { m.hidden = !m.hidden; });
  if (act === 'del') {
    if (confirmDelete() && !confirm('이 블록을 삭제할까요?')) return;
    change(() => log.messages.splice(indexOfId(log, bid), 1));
  }
  if (act === 'edit') editBlock(m);
  // 분할: 새 블록을 만들지 않고, 블록에 "여기서부터 새 섹션" 표시를 붙인다
  if (act === 'split' || act === 'sec-edit') sectionDialog(m);
  if (act === 'sec-del') change(() => { delete m.section; }, { all: true });
  if (ins === 'image') imageDialog(null, bid);
  if (ins === 'bgm') bgmDialog(null, bid);
  if (ins === 'message') messageDialog(null, bid);
  if (!act && !ins && selected && !e.target.classList.contains('blk-check') && !e.target.closest('a,button')) {
    toggleSelected(bid, !selected.has(bid));
  }
}
function onListChange(e) {
  if (!e.target.classList.contains('blk-check')) return;
  toggleSelected(Number(e.target.closest('.blk').dataset.id), e.target.checked);
}

function editBlock(m) {
if (m.kind === 'image') return imageDialog(m);
  if (m.kind === 'bgm') return bgmDialog(m);
  return messageDialog(m);
}

// ================= 블록 선택 모드 =================
function toggleSelectMode() {
  selected = selected ? null : new Set();
  $('#btn-select').classList.toggle('primary', !!selected);
  drawList();
}
function toggleSelected(bid, on) {
  if (on) selected.add(bid); else selected.delete(bid);
  $(`#messages .blk[data-id="${bid}"]`)?.classList.toggle('selected', on);
  const cb = $(`#messages .blk[data-id="${bid}"] .blk-check`);
  if (cb) cb.checked = on;
  drawSelBar();
}
function drawSelBar() {
  const bar = $('#sel-bar');
  if (!selected) { bar.hidden = true; return; }
  bar.hidden = false;
  const n = selected.size;
  bar.innerHTML = `
    <b>${n}개 선택</b>
    <button class="btn small" data-s="up" ${n ? '' : 'disabled'}><i class="fa-solid fa-arrow-up" aria-hidden="true"></i> 위로</button>
    <button class="btn small" data-s="down" ${n ? '' : 'disabled'}><i class="fa-solid fa-arrow-down" aria-hidden="true"></i> 아래로</button>
    <button class="btn small" data-s="moveto" ${n ? '' : 'disabled'} title="선택한 블록을 원하는 번호의 블록 바로 위로 옮겨요"><i class="fa-solid fa-arrow-right-to-bracket" aria-hidden="true"></i> #번호 위로 옮기기</button>
    <span class="sep"></span>
    <select id="s-tab"><option value="">탭 변경…</option>${log.tabs.map((t) => `<option value="${esc(t)}">${esc(tabSetting(log, t).label)}</option>`).join('')}</select>
    <input type="text" id="s-name" list="dl-names" placeholder="발언자 변경…" style="width:130px">
    <datalist id="dl-names">${speakerNames().map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
    <button class="btn small" data-s="name" ${n ? '' : 'disabled'}>적용</button>
    <span class="sep"></span>
    <button class="btn small" data-s="hide" ${n ? '' : 'disabled'}>숨김</button>
    <button class="btn small" data-s="show" ${n ? '' : 'disabled'}>보이기</button>
    <button class="btn small danger" data-s="del" ${n ? '' : 'disabled'}>삭제</button>
    <button class="btn small ghost" data-s="all"><i class="fa-solid fa-check-double" aria-hidden="true"></i> 전체 선택</button>
    <button class="btn small ghost" data-s="clear">선택 해제</button>`;
  const sel = () => log.messages.filter((m) => selected.has(m.id));
  bar.querySelector('#s-tab').onchange = (e) => {
    const t = e.target.value;
    if (t && n) change(() => sel().forEach((m) => { if (m.kind === 'message') m.tab = t; }));
  };
  bar.onclick = (e) => {
    const s = e.target.dataset.s;
    if (!s) return;
    if (s === 'clear') { selected.clear(); drawList(); }
    // 전체 선택: 지금 편집기에 보이는 블록 전부 (탭·찾기 등으로 걸러 둔 상태면 걸러진 블록만)
    if (s === 'all') { filteredItems().forEach((m) => selected.add(m.id)); drawList(); }
    if (s === 'up') change(() => { for (let i = 1; i < log.messages.length; i++) if (selected.has(log.messages[i].id) && !selected.has(log.messages[i - 1].id)) move(log.messages[i].id, -1); });
    if (s === 'down') change(() => { for (let i = log.messages.length - 2; i >= 0; i--) if (selected.has(log.messages[i].id) && !selected.has(log.messages[i + 1].id)) move(log.messages[i].id, 1); });
    if (s === 'name') {
      const name = $('#s-name').value.trim();
      if (name) change(() => sel().forEach((m) => { if (m.kind === 'message') m.name = name; }), { all: true });
    }
    if (s === 'hide') change(() => sel().forEach((m) => { if (m.kind === 'message') m.hidden = true; }));
    if (s === 'show') change(() => sel().forEach((m) => { if (m.kind === 'message') m.hidden = false; }));
    if (s === 'del') change(() => { log.messages = log.messages.filter((m) => !selected.has(m.id)); selected.clear(); });
    if (s === 'moveto') moveSelectedDialog();
  };
}

// 선택한 블록 전체(1개 이상)를 #번호 블록 바로 위로 옮기기. 선택한 블록끼리의 순서는 그대로
function moveSelectedDialog() {
  const picked = log.messages.filter((m) => selected.has(m.id));
  if (!picked.length) return;
  openForm(`선택한 블록 ${picked.length}개 옮기기`, `
    <label>이 번호의 블록 바로 위에 넣기
      <span class="row" style="gap:6px;align-items:center"><b>#</b><input type="number" id="mv-to" min="1" step="1" style="width:110px" placeholder="번호"></span></label>
    <p class="hint">블록 번호는 블록에 마우스를 올리면 아래 막대 맨 앞에 보이는 <b>#숫자</b>예요. 선택한 블록끼리의 순서는 그대로 유지돼요.</p>`, () => {
    const to = Number($('#mv-to').value);
    const target = log.messages.find((m) => m.id === to);
    if (!Number.isInteger(to) || !target) { toast(`#${$('#mv-to').value || '?'} 블록이 없어요. 번호를 다시 확인해 주세요.`, true); return false; }
    if (selected.has(to)) { toast('선택한 블록 중 하나의 번호는 고를 수 없어요. 선택하지 않은 블록 번호를 넣어 주세요.', true); return false; }
    change(() => {
      const rest = log.messages.filter((m) => !selected.has(m.id));
      rest.splice(rest.indexOf(target), 0, ...picked);
      log.messages = rest;
    });
    toast(`블록 ${picked.length}개를 #${to} 블록 위로 옮겼어요.`);
    scrollToBlock(picked[0].id);
  }, { okLabel: '옮기기', wide: false });
  setTimeout(() => $('#mv-to')?.focus(), 0);
  $('#mv-to').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#dlg-form [data-f=ok]').click(); } });
}

// ================= 대화상자 =================
function openForm(title, body, onOk, { okLabel = '확인', wide = true } = {}) {
  const dlg = $('#dlg-form');
  dlg.classList.toggle('wide', wide);
  dlg.innerHTML = `<h3>${esc(title)}</h3><div class="form-body">${body}</div>
    <div class="row end"><button class="btn ghost" data-f="cancel">취소</button><button class="btn primary" data-f="ok">${esc(okLabel)}</button></div>`;
  const ok = async () => {
    const r = await onOk(dlg);
    if (r !== false) dlg.close();
  };
  dlg.querySelector('[data-f=cancel]').onclick = () => dlg.close();
  dlg.querySelector('[data-f=ok]').onclick = ok;
  dlg.onkeydown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); ok(); } };
  dlg.showModal();
  return dlg;
}

function speakerNames() {
  const names = [];
  for (const m of log.messages) if (m.kind === 'message' && m.name && !names.includes(m.name)) names.push(m.name);
  for (const n of Object.keys(log.speakers)) if (!names.includes(n)) names.push(n);
  return names;
}

// ---------- 대사 편집 / 대사 추가 (코코포리아·Roll20 공통) ----------
// 서식 편집: 굵게·기울임·색 등을 바로 고친다.
// HTML 직접: Roll20의 주사위·표·꾸민 글씨처럼 복잡한 메시지는 HTML을 그대로 고친다.
const COMPLEX_HTML = /<(table|div|img|a\s|h\d|ul|ol|iframe)\b|class="/i;
function messageDialog(m, afterId) {
  const isNew = !m;
  const prev = log.messages[indexOfId(log, afterId)];
  const tab = m?.tab || prev?.tab || log.tabs[0] || 'main';
  const name = m?.name ?? prev?.name ?? '';
  let htmlMode = !!m && COMPLEX_HTML.test(m.text || '');
  const dlg = openForm(isNew ? '대사 추가' : '대사 편집', `
    <div class="row">
      <label class="inline">탭 <input type="text" id="e-tab" list="dl-tabs" value="${esc(tab)}"></label>
      <label class="inline">발언자 <input type="text" id="e-name" list="dl-names2" value="${esc(name)}" placeholder="비우면 이름 없는 메시지"></label>
      <datalist id="dl-tabs">${log.tabs.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
      <datalist id="dl-names2">${speakerNames().map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
    </div>
    <label class="inline wide-input">이 대사에만 쓸 아바타·스탠딩 주소 <small class="meta">(비우면 캐릭터 설정을 따라요)</small>
      <input type="text" id="e-avatar" value="${esc(m && !String(m.avatar || '').startsWith(PRIVATE_PREFIX) ? m.avatar || '' : '')}" placeholder="https://...">
    </label>
    <div class="seg-btns" id="e-mode">
      <button type="button" data-m="rich">서식 편집</button><button type="button" data-m="html">HTML 직접</button>
    </div>
    <div class="e-rich">
      <div class="rich-bar">
        <button type="button" data-cmd="bold" title="굵게"><b>B</b></button>
        <button type="button" data-cmd="italic" title="기울임"><i>I</i></button>
        <button type="button" data-cmd="underline" title="밑줄"><u>U</u></button>
        <button type="button" data-cmd="strikeThrough" title="취소선"><s>S</s></button>
        <label title="글자색">A<input type="color" data-cmd="foreColor" value="#e05a5a"></label>
        <label title="배경색" class="hl">A<input type="color" data-cmd="hiliteColor" value="#ffe066"></label>
        <button type="button" data-cmd="removeFormat" title="서식 지우기"><i class="fa-solid fa-xmark" aria-hidden="true"></i> 서식</button>
      </div>
      <div class="rich" contenteditable="true">${m ? displayText(m.text) : ''}</div>
    </div>
    <textarea class="e-html" rows="9" spellcheck="false">${esc(m?.text || '')}</textarea>
    <p class="hint e-html-note"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> 주사위·표·꾸민 글씨 같은 기능이 들어 있는 메시지예요. HTML을 직접 고치면 모양이 그대로 남아요. 서식 편집으로 바꾸면 일부 모양이 사라질 수 있어요.</p>
    ${m?.roll ? `<p class="hint">주사위 결과는 그대로 유지돼요: ${esc(m.roll.result.split('\n')[0])}…</p>` : ''}
    <p class="hint">Ctrl+Enter로 확인</p>`, (d) => {
    const text = htmlMode ? sanitizeHTML(d.querySelector('.e-html').value) : sanitizeHTML(storeText(d.querySelector('.rich').innerHTML));
    const newTab = d.querySelector('#e-tab').value.trim() || 'main';
    const newName = d.querySelector('#e-name').value.trim();
    const av = d.querySelector('#e-avatar').value.trim();
    change(() => {
      if (isNew) {
        insertAfter(afterId, { id: nextId(log), kind: 'message', tab: newTab, name: newName, color: '', avatar: av, text, roll: null, type: newName ? 'talk' : 'desc', time: '', timestamp: null, hidden: false });
      } else {
        Object.assign(m, { text, tab: newTab, name: newName });
        // 비공개 이미지 아바타는 칸에 보이지 않으니, 칸을 건드리지 않았으면 그대로 둔다
        if (av || !String(m.avatar || '').startsWith(PRIVATE_PREFIX)) m.avatar = av;
        if (!log.tabs.includes(newTab)) log.tabs.push(newTab);
      }
    }, { all: true });
  });
  const showMode = () => {
    dlg.querySelectorAll('#e-mode button').forEach((b) => b.classList.toggle('on', (b.dataset.m === 'html') === htmlMode));
    dlg.querySelector('.e-rich').hidden = htmlMode;
    dlg.querySelector('.e-html').hidden = !htmlMode;
    dlg.querySelector('.e-html-note').hidden = !(htmlMode && COMPLEX_HTML.test(dlg.querySelector('.e-html').value));
  };
  dlg.querySelector('#e-mode').addEventListener('click', (e) => {
    const want = e.target.dataset.m;
    if (!want || (want === 'html') === htmlMode) return;
    // 지금 고친 내용을 다른 쪽으로 옮긴다
    if (want === 'html') dlg.querySelector('.e-html').value = storeText(dlg.querySelector('.rich').innerHTML);
    else dlg.querySelector('.rich').innerHTML = displayText(sanitizeHTML(dlg.querySelector('.e-html').value));
    htmlMode = want === 'html';
    showMode();
  });
  showMode();
  setupRichBar(dlg);
  resolvePrivateImages(dlg);
  (htmlMode ? dlg.querySelector('.e-html') : dlg.querySelector('.rich')).focus();
}

function setupRichBar(dlg) {
  const rich = dlg.querySelector('.rich');
  let range = null;
  const save = () => {
    const s = getSelection();
    if (s.rangeCount && rich.contains(s.anchorNode)) range = s.getRangeAt(0).cloneRange();
  };
  const restore = () => {
    rich.focus();
    if (range) { const s = getSelection(); s.removeAllRanges(); s.addRange(range); }
  };
  rich.addEventListener('keyup', save);
  rich.addEventListener('mouseup', save);
  rich.addEventListener('blur', save);
  document.execCommand('styleWithCSS', false, true);
  dlg.querySelectorAll('.rich-bar button').forEach((b) => b.addEventListener('mousedown', (e) => {
    e.preventDefault();
    restore();
    document.execCommand(b.dataset.cmd, false, null);
    save();
  }));
  dlg.querySelectorAll('.rich-bar input[type=color]').forEach((inp) => inp.addEventListener('input', () => {
    restore();
    document.execCommand(inp.dataset.cmd, false, inp.value);
    save();
  }));
}

// ---------- 분할 · 삽화 · BGM ----------
// m: 새 섹션의 첫 블록이 될 블록
function sectionDialog(m) {
  openForm(m.section ? '목차 제목 수정' : `분할 - #${m.id} 블록부터 새 목차`, `
    <div class="form"><label>목차 제목 <input type="text" id="s-title" value="${esc(m.section || '')}" placeholder="예: 2일차 밤"></label></div>
    <p class="hint">새 블록은 만들지 않아요. 이 블록 오른쪽에 목차 태그가 붙고, 읽기 화면에서는 태그 없이 목차에서 바로 이동할 수 있어요.</p>`, (d) => {
    const title = d.querySelector('#s-title').value.trim() || '목차';
    change(() => { m.section = title; }, { all: true });
  }, { wide: false });
  $('#s-title').focus();
}

function imageDialog(m, afterId) {
  openForm(m ? '삽화 수정' : '삽화 넣기', `
    <div class="form">
      ${m ? `<img class="dlg-thumb" ${imgSrcAttrs(m.src)} alt="">` : ''}
      <label>이미지 파일 <input type="file" id="i-file" accept="image/*"></label>
      <label>또는 이미지 주소 <input type="text" id="i-url" value="${esc(m && !m.src.startsWith(PRIVATE_PREFIX) ? m.src : '')}" placeholder="https://..."></label>
      <label>파일로 올릴 때 <select id="i-privacy"><option value="public">공개</option><option value="private">비공개</option></select></label>
      <div class="row"><label class="inline">크기 <input type="number" id="i-width" value="${m?.width || 100}" min="1" style="width:90px"></label>
        <select id="i-unit"><option value="%"${m?.unit !== 'px' ? ' selected' : ''}>%</option><option value="px"${m?.unit === 'px' ? ' selected' : ''}>px</option></select></div>
    </div>`, async (d) => {
    const file = d.querySelector('#i-file').files[0];
    const url = d.querySelector('#i-url').value.trim();
    const width = Number(d.querySelector('#i-width').value) || 100;
    const unit = d.querySelector('#i-unit').value;
    let src = m?.src || '';
    if (file) {
      const res = await busy(async (p) => storeImages([{ key: 'i', blob: file, privacy: d.querySelector('#i-privacy').value, name: file.name }], p));
      if (!res) return false;
      src = res.i;
    } else if (url) src = url;
    if (!src) { toast('이미지 파일이나 주소를 넣어 주세요.', true); return false; }
    change(() => {
      if (m) Object.assign(m, { src, width, unit });
      else insertAfter(afterId, { id: nextId(log), kind: 'image', src, width, unit });
    }, { all: true });
    if (file) toast('이미지를 올렸어요. 로그도 저장해 주세요.');
  });
  resolvePrivateImages($('#dlg-form'));
}

function bgmDialog(m, afterId) {
  openForm(m ? 'BGM 수정' : 'BGM 넣기', `
    <div class="form">
      <label>유튜브 주소 <input type="text" id="b-url" value="${esc(m?.url || '')}" placeholder="https://www.youtube.com/watch?v=..."></label>
      <label>표시할 제목 <input type="text" id="b-title" value="${esc(m?.title || '')}" placeholder="예: 비 오는 밤"></label>
    </div>
    <p class="hint">읽기 화면에서 누르면 오른쪽 아래 미니 플레이어로 재생돼요. 다른 BGM을 누르면 바로 바뀌어요.</p>`, (d) => {
    const url = d.querySelector('#b-url').value.trim();
    if (!youtubeId(url)) { toast('유튜브 영상 주소를 넣어 주세요.', true); return false; }
    const title = d.querySelector('#b-title').value.trim();
    change(() => {
      if (m) Object.assign(m, { url, title });
      else insertAfter(afterId, { id: nextId(log), kind: 'bgm', url, title });
    }, { all: true });
  }, { wide: false });
}

// ================= 사이드 패널 =================
function drawPanel() {
  app.querySelectorAll('.ed-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.panel === panel));
  // 메뉴를 다시 그릴 때마다 새 상자로 바꾼다.
  // (같은 상자에 클릭 처리기가 계속 덧붙으면, 한 번 누를 때 "지울까요?" 같은 확인 창이 여러 번 떠요)
  const old = $('#ed-panel');
  const box = old.cloneNode(false);
  old.replaceWith(box);
  box.scrollTop = old.scrollTop;
  ({ basic: panelBasic, tabs: panelTabs, chars: panelChars, illust: panelIllust, design: panelDesign, etc: panelEtc }[panel] || panelBasic)(box);
  resolvePrivateImages(box);
}

const sw = (key, on, label, help = '') => `
  <label class="switch-row"><span><b>${label}</b>${help ? `<small>${help}</small>` : ''}</span>
  <input type="checkbox" class="switch" data-k="${key}"${on ? ' checked' : ''}></label>`;

// ---------- 기본 ----------
function cardPreviewHtml() {
  const dr = dateRange(log.startDate, log.endDate);
  return `
    <div class="mini-poster${log.coverShape === 'landscape' ? ' land' : ''}">
      <div class="mini-img">${log.cover ? `<img ${imgSrcAttrs(log.cover)} alt="">${log.coverCredit?.trim() ? `<span class="cover-credit">© ${esc(log.coverCredit.trim())} All rights reserved.</span>` : ''}` : `<div class="no-cover">${esc((log.title || '?').slice(0, 1))}</div>`}
        ${log.status ? `<div class="poster-status">${statusBadge(log.status)}</div>` : ''}
      </div>
      <div class="mini-body">
        ${log.campaign ? `<div class="card-rule" style="color:${RULE_COLORS[ruleColor()]}">${esc(log.campaign)}</div>` : ''}
        <b>${esc(log.title)}</b>
        ${log.subtitle ? `<div class="subtitle">${esc(log.subtitle)}</div>` : ''}
        ${log.gm || log.pl || dr ? `<dl class="card-info">
          ${log.gm ? `<dt>GM</dt><dd>${esc(log.gm)}</dd>` : ''}
          ${log.pl ? `<dt>PL</dt><dd>${esc(log.pl)}</dd>` : ''}
          ${dr ? `<dt>날짜</dt><dd>${esc(dr)}</dd>` : ''}</dl>` : '<div class="meta">정보를 넣으면 여기에 보여요</div>'}
      </div>
    </div>`;
}

function panelBasic(box) {
  box.innerHTML = `
    <section class="panel-sec">
      <h4><i class="fa-solid fa-address-card" aria-hidden="true"></i> 목록 카드 정보 <small>목록의 포스터형·티켓형 카드와 읽기 화면 위쪽에 보이는 정보예요</small></h4>
      <div class="card-preview">${cardPreviewHtml()}</div>
      <div class="form">
        <label>제목 <input type="text" id="p-title" value="${esc(log.title)}"></label>
        <label>부제목 <small>(선택 · 제목 바로 아래에 작게 보여요)</small><input type="text" id="p-subtitle" value="${esc(log.subtitle)}" placeholder="비워 두면 표시하지 않아요"></label>
        <label>룰</label>
        <div id="p-campaign-wrap">${campaignFieldHtml(log.campaign || '', [...campaigns, log.campaign])}</div>
        <label>상태
          <select id="p-status"><option value="">표시 안 함</option>
            ${Object.entries(STATUSES).map(([k, l]) => `<option value="${k}"${log.status === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>GM <input type="text" id="p-gm" value="${esc(log.gm)}" placeholder="GM 이름"></label>
        <label>PL <input type="text" id="p-pl" value="${esc(log.pl)}" placeholder="여러 명이면 쉼표로 구분 (예: 단미, 하논)"></label>
        <div class="date-pair">
          <label>시작 날짜 <input type="date" id="p-start" value="${esc(log.startDate)}"></label>
          <label>종료 날짜 <input type="date" id="p-end" value="${esc(log.endDate)}"></label>
        </div>
        <label>대표 이미지</label>
        <div class="cover-edit">
          ${log.cover ? `<img class="cover-thumb" ${imgSrcAttrs(log.cover)} alt="">` : '<div class="cover-thumb empty">없음</div>'}
          <div class="cover-btns">
            <div class="row">
              <label class="btn small">파일 올리기<input type="file" accept="image/*" id="p-cover-file" hidden></label>
              <select id="p-cover-priv" title="파일로 올릴 때"><option value="public">공개</option><option value="private">비공개</option></select>
            </div>
            <div class="row">
              <button class="btn small" data-cover="url">주소로</button>
              <button class="btn small" data-cover="pick">저장소·로그에서 고르기</button>
              ${log.cover ? '<button class="btn small danger" data-cover="clear"><i class="fa-solid fa-trash-can" aria-hidden="true"></i> 지우기</button>' : ''}
            </div>
            <div class="row cover-shape"><span class="meta">포스터 모양</span>
              <div class="seg-btns" id="p-shape">${Object.entries(COVER_SHAPES).map(([k, l]) => `<button type="button" data-shape="${k}" class="${(log.coverShape || 'portrait') === k ? 'on' : ''}">${k === 'portrait' ? '<i class="fa-solid fa-image-portrait" aria-hidden="true"></i>' : '<i class="fa-solid fa-image" aria-hidden="true"></i>'} ${l}</button>`).join('')}</div>
              ${log.cover ? '<button type="button" class="btn small ghost" data-cover="auto" title="이미지의 가로·세로 비율을 보고 정해요">자동</button>' : ''}
            </div>
            <p class="hint">가로로 긴 이미지는 <b>가로형</b>으로 두면 목록의 포스터형에서 잘리지 않고 두 칸 너비로 보여요.</p>
            <label>대표 이미지 출처 <small>(목록 카드와 읽기 화면의 대표 이미지 왼쪽 아래에 "© 출처 All rights reserved."로 보여요. 비우면 표시하지 않아요)</small>
              <input type="text" id="p-credit" value="${esc(log.coverCredit || '')}" placeholder="예: 그린 사람 이름, 사이트 이름"></label>
          </div>
        </div>
      </div>
      <p class="hint">바꾼 내용은 <b>저장하기</b>를 누르면 목록 카드에 반영돼요.</p>
    </section>

    <section class="panel-sec">
      <h4><i class="fa-solid fa-book-open" aria-hidden="true"></i> 읽기 화면 필터 <small>체크한 탭·인물만 읽기 화면에 필터 버튼으로 나와요. 아무것도 체크하지 않으면 필터 줄이 보이지 않아요.</small></h4>
      <div class="rf-group" data-rf="tabs">
        <div class="row between"><b class="meta">탭</b><span><button class="btn small ghost" data-rf-all="tabs">모두</button><button class="btn small ghost" data-rf-none="tabs">해제</button></span></div>
        <div class="rf-list">${readerTabs(log).map((t) => `<label class="chip-check"><input type="checkbox" value="${esc(t)}"${log.readerFilters.tabs.includes(t) ? ' checked' : ''}><span>${esc(tabSetting(log, t).label)}</span></label>`).join('')}</div>
      </div>
      <div class="rf-group" data-rf="people">
        <div class="row between"><b class="meta">인물</b><span><button class="btn small ghost" data-rf-all="people">모두</button><button class="btn small ghost" data-rf-none="people">해제</button></span></div>
        <div class="rf-list">${speakerNames().map((n) => `<label class="chip-check"><input type="checkbox" value="${esc(n)}"${log.readerFilters.people.includes(n) ? ' checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div>
      </div>
    </section>

    <section class="panel-sec">
      <h4><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> 새 로그 기본값</h4>
      <p class="hint">지금 로그의 <b>탭</b> 메뉴 설정(탭 이름 표시·통합·탭별 종류·색·서식)과 <b>디자인</b> 메뉴 설정을,
      앞으로 올리는 <b>${isRoll20 ? 'Roll20' : '코코포리아'}</b> 로그에 처음부터 적용해요. 코코포리아와 Roll20은 기본값을 따로 기억해요. 탭별 설정은 이름이 같은 탭에 적용돼요.</p>
      <button class="btn small primary" id="p-remember">탭·디자인 설정을 새 로그 기본값으로 기억하기</button>
    </section>

    <section class="panel-sec">
      <p class="meta">메시지 ${log.messages.filter((m) => m.kind === 'message').length}개 · 원본: ${esc(log.originalName)}<br>마지막 저장 ${new Date(log.updatedAt).toLocaleString('ko-KR')}</p>
      <h4>사용법</h4>
      <p class="hint">블록에 마우스를 올리면 오른쪽 위에 <i class="fa-solid fa-arrow-up" aria-hidden="true"></i><i class="fa-solid fa-arrow-down" aria-hidden="true"></i> 이동, <i class="fa-solid fa-eye-slash" aria-hidden="true"></i> 숨김, <i class="fa-solid fa-pen" aria-hidden="true"></i> 편집, <i class="fa-solid fa-trash-can" aria-hidden="true"></i> 삭제가 나와요.
      블록 아래쪽에 마우스를 올리면 <b>분할 · 삽화 · BGM · 대사 추가</b> 버튼이 나와요.
      Ctrl+Z 실행 취소, Ctrl+Y 다시 실행, Ctrl+S 저장.</p>
      ${sw('confirm', confirmDelete(), '블록 삭제 시 재확인', '<i class="fa-solid fa-trash-can" aria-hidden="true"></i>로 블록을 지울 때 한 번 더 물어봐요. (실행 취소로 되돌릴 수도 있어요)')}
    </section>`;

  const refreshPreview = () => { box.querySelector('.card-preview').innerHTML = cardPreviewHtml(); resolvePrivateImages(box.querySelector('.card-preview')); };
  const bind = (sel, field) => {
    const el = box.querySelector(sel);
    el.addEventListener('input', () => { log[field] = el.value.trim(); refreshPreview(); setDirty(); });
    el.addEventListener('change', () => { snapshot(); log[field] = el.value.trim(); setDirty(); drawHeader(); refreshPreview(); });
  };
  bind('#p-subtitle', 'subtitle'); bind('#p-status', 'status'); bind('#p-credit', 'coverCredit');
  bindCampaignField(box.querySelector('#p-campaign-wrap'), (v) => { snapshot(); log.campaign = v; setDirty(); refreshPreview(); });
  bind('#p-gm', 'gm'); bind('#p-pl', 'pl'); bind('#p-start', 'startDate'); bind('#p-end', 'endDate');
  const t = box.querySelector('#p-title');
  t.addEventListener('input', () => { if (t.value.trim()) { log.title = t.value.trim(); refreshPreview(); setDirty(); } });
  t.addEventListener('change', () => { snapshot(); log.title = t.value.trim() || log.title; setDirty(); drawHeader(); });

  // 대표 이미지를 바꾸면 가로/세로를 알아서 맞춘다 (버튼으로 다시 바꿀 수 있어요)
  const autoShape = async () => {
    const s = await shapeOfImg(app.querySelector('#ed-panel img.cover-thumb'));
    if (s && s !== (log.coverShape || 'portrait')) { change(() => { log.coverShape = s; }, { all: true }); toast(`대표 이미지가 ${COVER_SHAPES[s]}이라 ${COVER_SHAPES[s]} 포스터로 바꿨어요.`); }
  };
  const setCover = (ref) => { change(() => { log.cover = ref; if (!ref) log.coverShape = ''; }, { all: true }); if (ref) autoShape(); };
  box.querySelector('#p-shape').onclick = (e) => {
    const k = e.target.closest('[data-shape]')?.dataset.shape;
    if (k) change(() => { log.coverShape = k; }, { all: true });
  };
  box.querySelector('#p-cover-file').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const res = await busy((p) => storeImages([{ key: 'c', blob: f, privacy: box.querySelector('#p-cover-priv').value, name: f.name }], p));
    if (res) { setCover(res.c); toast('대표 이미지를 올렸어요. 로그도 저장해 주세요.'); }
  };
  box.querySelector('.cover-btns').onclick = async (e) => {
    const a = e.target.dataset.cover;
    if (a === 'url') { const u = prompt('대표 이미지 주소')?.trim(); if (u) setCover(u); }
    if (a === 'pick') { const r = await pickRepoImage({ fromLog: true }); if (r) setCover(r); }
    if (a === 'clear' && confirm('대표 이미지를 지울까요? (저장소에 올린 이미지 파일은 그대로 남아요. 파일까지 지우려면 [이미지] 화면에서 지워 주세요)')) setCover('');
    if (a === 'auto') { const s = await shapeOfImg(box.querySelector('img.cover-thumb')); if (s) change(() => { log.coverShape = s; }, { all: true }); else toast('이미지를 아직 불러오지 못했어요.', true); }
  };
  // 읽기 화면 필터: 체크한 순서가 아니라 로그에 나오는 순서로 저장
  const rfOrder = { tabs: () => readerTabs(log), people: () => speakerNames() };
  const rfSave = (k, set) => { log.readerFilters[k] = rfOrder[k]().filter((x) => set.has(x)); };
  box.querySelectorAll('.rf-group').forEach((g) => {
    const k = g.dataset.rf;
    g.addEventListener('change', () => {
      snapshot();
      rfSave(k, new Set([...g.querySelectorAll('input:checked')].map((c) => c.value)));
      setDirty();
    });
  });
  box.addEventListener('click', (e) => {
    const all = e.target.dataset.rfAll;
    const none = e.target.dataset.rfNone;
    const k = all || none;
    if (!k) return;
    snapshot();
    box.querySelectorAll(`.rf-group[data-rf="${k}"] input`).forEach((c) => { c.checked = !!all; });
    rfSave(k, new Set(all ? rfOrder[k]() : []));
    setDirty();
  });
  box.querySelector('#p-remember').onclick = async () => {
    const ok = await busy(async (p) => {
      p('새 로그 기본값으로 저장하는 중…');
      const st = await loadSettings();
      st.defaults ||= {};
      st.defaults[designGroup(log.source)] = {
        design: { ...log.design },
        tabOptions: JSON.parse(JSON.stringify(log.tabOptions)),
        tabSettings: JSON.parse(JSON.stringify(log.tabSettings)),
      };
      await saveSettings(st);
      return true;
    });
    if (ok) toast(`앞으로 올리는 ${isRoll20 ? 'Roll20' : '코코포리아'} 로그에 이 탭·디자인 설정이 적용돼요.`);
  };
  resolvePrivateImages(box);
  box.querySelector('[data-k=confirm]')?.addEventListener('change', (e) => {
    try { localStorage.setItem(CONFIRM_KEY, e.target.checked ? 'on' : 'off'); } catch { /* 무시 */ }
  });
}

// 지금 로그에서 쓰고 있는 이름 색·탭 색 (색 고르기 창의 "사용 중인 색상")
function usedColors() {
  const out = [];
  const defs = speakerDefaults();
  for (const [n, d] of Object.entries(defs)) out.push(log.speakers[n]?.color || d.color);
  for (const t of log.tabs) { const ts = tabSetting(log, t); out.push(ts.color, ts.textColor); }
  return out.filter(Boolean);
}

// ---------- 탭 (코코포리아) ----------
function panelTabs(box) {
  const chips = (opt) => `<div class="chips">${Object.entries(TAB_TYPES).map(([t, l]) =>
    `<button class="chip${log.tabOptions[opt][t] ? ' on' : ''}" data-opt="${opt}" data-type="${t}">${l}</button>`).join('')}</div>`;
  const counts = {};
  for (const m of log.messages) if (m.kind === 'message') counts[m.tab] = (counts[m.tab] || 0) + 1;
  box.innerHTML = `
    <label class="switch-row"><span><b>탭 이름 표시</b><small>켜면 아래에서 고른 종류의 탭에 탭 이름이 붙어요</small></span>
      <input type="checkbox" class="switch" id="p-shownameon"${log.tabOptions.showNameOn ? ' checked' : ''}></label>
    ${chips('showName')}
    <h4>발언자별 통합 <small>같은 사람의 연속 대사를 한 블록처럼</small></h4>${chips('mergeSpeaker')}
    <h4>탭별 통합 <small>같은 탭의 연속 블록을 하나로 이어 줘요</small></h4>${chips('mergeTab')}
    <div class="row between"><h4>개별 탭 설정</h4><button class="btn small" id="p-random"><i class="fa-solid fa-palette" aria-hidden="true"></i> 무작위 색상 지정</button></div>
    <p class="hint">토글을 끄면 그 탭의 대사가 미리보기·읽기 화면·공유본에서 모두 빠져요(위쪽 "숨긴·끈 것만"을 켜면 다시 볼 수 있어요). <b>Alt+클릭</b>하면 그 탭만 남기고, 다시 Alt+클릭하면 모두 켜져요.</p>
    <div class="tab-list">${log.tabs.map((t, i) => {
      const s = tabSetting(log, t);
      return `<div class="tab-row" data-i="${i}">
        <div class="row">
          <input type="checkbox" class="switch" data-f="visible"${s.visible ? ' checked' : ''} title="읽기 화면·공유본에 표시">
          <input type="text" data-f="label" value="${esc(s.label)}" title="표시 이름">
          <span class="meta">${counts[t] || 0}개</span>
        </div>
        <div class="row">
          <div class="seg-btns">${Object.entries(TAB_TYPES).map(([k, l]) => `<button class="${s.type === k ? 'on' : ''}" data-type-set="${k}">${l}</button>`).join('')}</div>
          ${colorButtonHtml(s.color || '#a593d6', 'data-fc="color" title="탭 색 (탭 이름표·정보/비밀 상자)"')}
          <button type="button" class="fmt color-fmt${s.textColor ? ' on' : ''}" data-fc="textColor" title="글자색 (오른쪽 클릭: 원래대로)" style="--c:${toHex(s.textColor || '#888888')}"><u>A</u></button>
          <button class="fmt${s.bold ? ' on' : ''}" data-f="bold" title="굵게"><b>B</b></button>
          <button class="fmt${s.italic ? ' on' : ''}" data-f="italic" title="기울임"><i>I</i></button>
        </div>
      </div>`;
    }).join('')}</div>
    <p class="hint">탭 종류: <b>잡담</b>은 작고 흐리게, <b>정보</b>는 상자, <b>비밀</b>은 보라색 상자로 보여요. 꺼 둔 탭은 읽기 화면과 공유본에서 빠져요.</p>`;

  const setTab = (i, patch) => { const t = log.tabs[i]; log.tabSettings[t] = { ...tabSetting(log, t), ...patch }; };
  box.querySelector('#p-shownameon').onchange = (e) => change(() => { log.tabOptions.showNameOn = e.target.checked; }, { all: true });
  box.querySelectorAll('.color-fmt').forEach((l) => l.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    change(() => setTab(Number(l.closest('.tab-row').dataset.i), { textColor: '' }), { all: true });
  }));
  box.addEventListener('click', async (e) => {
    const fc = e.target.closest('[data-fc]');
    if (fc) {
      const i = Number(fc.closest('.tab-row').dataset.i);
      const cur = tabSetting(log, log.tabs[i])[fc.dataset.fc];
      const c = await pickColor(fc, cur || (fc.dataset.fc === 'color' ? '#a593d6' : '#888888'), usedColors());
      if (c) change(() => setTab(i, { [fc.dataset.fc]: c }), { all: true });
      return;
    }
    if (e.target.dataset.f !== 'visible' || !e.altKey) return;
    e.preventDefault();
    const row = e.target.closest('.tab-row');
    change(() => soloToggle(log.tabs, (t) => tabSetting(log, t).visible, (t, on) => setTab(log.tabs.indexOf(t), { visible: on }), log.tabs[row.dataset.i]), { all: true });
  }, true);
  box.onclick = (e) => {
    const chip = e.target.closest('[data-opt]');
    if (chip) change(() => { const o = log.tabOptions[chip.dataset.opt]; o[chip.dataset.type] = !o[chip.dataset.type]; }, { all: true });
    const row = e.target.closest('.tab-row');
    const typeBtn = e.target.closest('[data-type-set]');
    if (row && typeBtn) change(() => setTab(Number(row.dataset.i), { type: typeBtn.dataset.typeSet }), { all: true });
    const fmt = e.target.closest('.fmt[data-f]');
    if (row && fmt) change(() => { const s = tabSetting(log, log.tabs[row.dataset.i]); setTab(Number(row.dataset.i), { [fmt.dataset.f]: !s[fmt.dataset.f] }); }, { all: true });
    if (e.target.id === 'p-random') change(() => log.tabs.forEach((t, i) => setTab(i, { color: randomColor() })), { all: true });
  };
  box.onchange = (e) => {
    const row = e.target.closest('.tab-row');
    if (!row) return;
    const f = e.target.dataset.f;
    const v = f === 'visible' ? e.target.checked : e.target.value.trim();
    if (f === 'visible' || f === 'label' || f === 'color' || f === 'textColor') change(() => setTab(Number(row.dataset.i), { [f]: f === 'label' ? (v || log.tabs[row.dataset.i]) : v }), { all: true });
  };
}

// ---------- 캐릭터 (발언자 · 스탠딩 · 이미지) ----------
let campaigns = [];        // 다른 로그에서 쓴 룰들
const pickedChars = new Set();   // 캐릭터 탭에서 일괄 변경하려고 고른 캐릭터
let campaignColors = {};   // 목록 필터에서 정한 룰 색 (읽기 화면 룰 표시 색)
function speakerDefaults() {
  const map = {};
  for (const m of log.messages) {
    if (m.kind !== 'message' || !m.name) continue;
    const d = (map[m.name] ||= { color: '', avatar: '', count: 0 });
    if (!d.color && m.color) d.color = m.color;
    if (!d.avatar && m.avatar) d.avatar = m.avatar;
    d.count++;
  }
  for (const n of Object.keys(log.speakers)) map[n] ||= { color: '', avatar: '', count: 0 };
  return map;
}
function thumb(ref) {
  const kind = refKind(ref);
  if (kind === 'private') return `src="${LOCK_SRC}" data-private="${esc(ref.slice(PRIVATE_PREFIX.length))}"`;
  if (kind === 'embedded' || !ref) return `src="${MISSING_SRC}"`;
  return `src="${esc(ref)}"`;
}

let charSort = 'appear';   // 'appear' 등장순 | 'name' 이름순
const NARR_STYLES = [['center', '기본'], ['italic', '이탤릭'], ['paragraph', '단락']];
const openGalleries = new Set();

// Alt+클릭: 이것만 켜기 / 이미 이것만 켜져 있으면 모두 켜기
function soloToggle(keys, isOn, setOn, key) {
  const onlyThis = keys.every((k) => (k === key ? isOn(k) : !isOn(k)));
  keys.forEach((k) => setOn(k, onlyThis ? true : k === key));
}

// 이 발언자가 로그에서 쓴 스탠딩 이미지들 (지금 주소 → 사용 횟수)
function standingsOf(name) {
  const map = new Map();
  for (const m of log.messages) {
    if (m.kind === 'message' && m.name === name && m.avatar) map.set(m.avatar, (map.get(m.avatar) || 0) + 1);
  }
  return [...map.entries()];
}

// 보관함 기록: 이름 색·스탠딩을 바꿀 때마다 (로그 저장 때 함께 저장)
// (캐릭터 보관함 기능은 없앴어요. 아래 기록 함수는 아무 일도 하지 않아요)
function recordColor() {}
function recordAvatar() {}
function recordStanding() {}

// 대사별 스탠딩 하나를 다른 이미지로
function replaceStanding(name, oldRef, newRef) {
  change(() => {
    for (const m of log.messages) if (m.kind === 'message' && m.name === name && m.avatar === oldRef) m.avatar = newRef;
    recordStanding(name, oldRef, newRef);
  }, { all: true });
}

// 새 이미지 고르기: 파일 / 주소 / 저장소에서
async function chooseImage(how, privacy) {
  if (how === 'url') {
    const url = prompt('이미지 주소를 넣어 주세요.')?.trim();
    return url || null;
  }
  if (how === 'pick') return pickRepoImage();
  return null;
}

// ---------- 이미지 한 줄 (이미지 탭 방식: 썸네일 + 정보 + 버튼) ----------
const scopeRefs = new Map();   // 목록 키 → 이미지 ref 배열
function imageRowsHtml(key, refs, counts, { scope, name = '' }) {
  scopeRefs.set(key, refs);
  if (!refs.length) return '<p class="hint">이미지가 없어요.</p>';
  return `<ul class="image-list compact" data-key="${esc(key)}" data-scope="${scope}" data-name="${esc(name)}">${refs.map((ref, i) => {
    const kind = refKind(ref);
    const bad = kind === 'external' || kind === 'embedded';
    const pref = kind === 'private' ? 'private' : (log.imagePrivacy?.[ref] || CONFIG.DEFAULT_IMAGE_PRIVACY);
    return `
    <li data-i="${i}">
      <img ${thumb(ref)} alt="" loading="lazy">
      <div class="image-info">
        <div class="row"><span class="badge kind-${kind}">${KIND_LABEL[kind]}</span><span class="meta">${counts.get(ref) || 0}번 사용</span></div>
        <div class="meta ellipsis" title="${esc(ref)}">${esc(ref.startsWith(EMBED_PREFIX) ? '파일 안에 든 이미지' : ref)}</div>
        <div class="row">
          ${kind === 'public' ? '<button class="btn small" data-act="to-private"><i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개로</button>' : ''}
          ${kind === 'private' ? '<button class="btn small" data-act="to-public">공개로</button>' : ''}
          ${kind === 'external' ? '<button class="btn small" data-act="retry">다시 가져오기</button>' : ''}
          <label class="btn small">${bad ? '파일로 채우기' : '파일로 교체'}<input type="file" accept="image/*" data-act="file" hidden></label>
          <select data-act="privacy" title="파일로 올릴 때">
            <option value="public"${pref === 'public' ? ' selected' : ''}>공개</option>
            <option value="private"${pref === 'private' ? ' selected' : ''}>비공개</option>
          </select>
          <button class="btn small" data-act="pick" title="저장소에 있는 이미지 중에서 고르기">저장소에서</button>
          <button class="btn small danger" data-act="remove" title="${scope === 'standing' ? '이 스탠딩을 대사에서 빼요' : '이 이미지를 로그에서 빼요'}"><i class="fa-solid fa-trash-can" aria-hidden="true"></i> 지우기</button>
        </div>
        <div class="row"><input type="text" data-act="url-input" placeholder="다른 이미지 주소로 바꾸기"><button class="btn small" data-act="url">적용</button></div>
      </div>
    </li>`;
  }).join('')}</ul>`;
}

// 이미지 줄의 버튼들. 스탠딩 목록에서 바꾸면 그 캐릭터의 대사에만 적용된다.
const imageRowBoxes = new WeakSet();
function bindImageRows(box) {
  // 같은 상자에 두 번 붙지 않게 (두 번 붙으면 확인 창이 여러 번 떠요)
  if (imageRowBoxes.has(box)) return;
  imageRowBoxes.add(box);
  const target = (e) => {
    const li = e.target.closest('li[data-i]');
    const ul = li?.closest('ul[data-key]');
    if (!ul) return null;
    return { li, ref: scopeRefs.get(ul.dataset.key)[Number(li.dataset.i)], standing: ul.dataset.scope === 'standing', name: ul.dataset.name };
  };
  const apply = (t, newRef) => {
    if (t.standing) replaceStanding(t.name, t.ref, newRef);
    else change(() => replaceWithUrl(log, t.ref, newRef), { all: true });
  };
  box.addEventListener('click', async (e) => {
    const act = e.target.dataset.act;
    if (!['to-private', 'to-public', 'retry', 'url', 'pick', 'remove'].includes(act)) return;
    const t = target(e);
    if (!t) return;
    if (act === 'remove') {
      const msg = t.standing ? `"${t.name}"의 이 스탠딩을 지울까요? 이 스탠딩을 쓰던 대사는 스탠딩 없이 보여요.`
        : '이 이미지를 로그에서 지울까요? 삽화 블록은 지워지고, 본문 그림·대표 이미지·스탠딩 자리는 비워져요.';
      if (!confirm(`${msg}\n(저장소의 이미지 파일은 그대로 남아요. 실행 취소로 되돌릴 수 있어요)`)) return;
      if (t.standing) replaceStanding(t.name, t.ref, '');
      else change(() => removeImage(log, t.ref), { all: true });
      return;
    }
    if (act === 'url') {
      const url = t.li.querySelector('[data-act=url-input]').value.trim();
      if (url) apply(t, url);
    }
    if (act === 'pick') {
      const r = await pickRepoImage({ fromLog: true });
      if (r) apply(t, r);
    }
    if (act === 'to-private') {
      if (!confirm('이 이미지를 비공개 사본으로 바꿀까요?\n이 로그의 모든 곳에 적용되고, 이미 공개 저장소에 올라간 기록은 남아요.')) return;
      await runAndSave('이미지 비공개 전환', (p) => { p('비공개로 옮기는 중…'); return changePrivacy(log, t.ref, 'private'); });
    }
    if (act === 'to-public') {
      if (!confirm('이 이미지를 공개할까요? 공개한 뒤에는 완전히 되돌릴 수 없어요.')) return;
      await runAndSave('이미지 공개 전환', (p) => { p('공개 저장소로 옮기는 중…'); return changePrivacy(log, t.ref, 'public'); });
    }
    if (act === 'retry') {
      let got = false;
      await runAndSave('이미지 다시 가져오기', async (p) => { p('가져오는 중…'); got = await retryImage(log, t.ref); });
      if (!got) toast('이번에도 가져오지 못했어요. 이미지를 직접 저장해서 "파일로 채우기"를 써 주세요.', true);
    }
  });
  box.addEventListener('change', async (e) => {
    const act = e.target.dataset.act;
    if (act !== 'privacy' && act !== 'file') return;
    const t = target(e);
    if (!t) return;
    if (act === 'privacy') { log.imagePrivacy[t.ref] = e.target.value; return; }
    const file = e.target.files[0];
    if (!file) return;
    const privacy = t.li.querySelector('[data-act=privacy]').value;
    if (t.standing) {
      const res = await busy((p) => storeImages([{ key: 's', blob: file, privacy, name: file.name }], p));
      if (res) { replaceStanding(t.name, t.ref, res.s); toast('스탠딩을 바꿨어요. 로그도 저장해 주세요.'); }
    } else {
      await runAndSave('이미지 교체', (p) => { p('이미지 올리는 중…'); return replaceWithFile(log, t.ref, file, privacy); });
    }
  });
}

function panelChars(box) {
  const defs = speakerDefaults();
  let names = Object.keys(defs);
  if (charSort === 'name') names = [...names].sort((a, b) => a.localeCompare(b, 'ko'));
  const narrNames = log.narrators.map((n) => n.name);
  const chatNames = names.filter((x) => log.speakers[x]?.chat);
  const counts = collectImageRefs(log);
  // 스탠딩이 아닌 이미지 (본문 이미지·삽화·대표 이미지)
  const avatarRefs = new Set(log.messages.filter((m) => m.kind === 'message' && m.avatar).map((m) => m.avatar));
  Object.values(log.speakers).forEach((sp) => sp.avatar && avatarRefs.add(sp.avatar));
  const otherRefs = [...counts.keys()].filter((r) => !avatarRefs.has(r));
  const failed = [...counts.keys()].filter((r) => ['external', 'embedded'].includes(refKind(r))).length;
  scopeRefs.clear();

  box.innerHTML = `
    ${failed ? `<div class="notice"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> 보관되지 않은 이미지가 ${failed}개 있어요. 아래 목록에서 <b><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> 보관 안 됨</b> 표시가 붙은 이미지를 파일로 채워 주세요.</div>` : ''}
    <h4>나레이션 캐릭터</h4>
    <p class="hint">고른 캐릭터의 대사는 이름·스탠딩 없이 가운데 정렬된 굵은 대사만 보여요. 여러 명을 고를 수 있고, 캐릭터마다 출력 방식을 따로 정할 수 있어요.<br>
    <b>메인 탭과 비밀 탭</b>에서 나레이션으로 보여요. 잡담·정보 탭에서는 보통 대사처럼 보여요.</p>
    <div class="narr-cards">${log.narrators.map((n, i) => `
      <div class="narr-card" data-i="${i}">
        <div class="row">
          <b class="narr-title">나레이션 ${i + 1}</b>
          <select data-n="name">
            <option value="">선택 안 함</option>
            ${names.filter((x) => x === n.name || !narrNames.includes(x)).map((x) => `<option value="${esc(x)}"${x === n.name ? ' selected' : ''}>${esc(x)}</option>`).join('')}
          </select>
          <button class="btn small ghost" data-n="remove" title="이 나레이션 캐릭터 빼기"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </div>
        <div class="row"><span class="meta">출력 디자인</span>
          <div class="seg-btns">${NARR_STYLES.map(([k, l]) => `<button class="${n.style === k ? 'on' : ''}" data-style="${k}">${l}</button>`).join('')}</div></div>
<label class="check"><input type="checkbox" class="switch" data-n="split"${n.split ? ' checked' : ''}> 나레이션 문단 자동 나누기</label>
      </div>`).join('')}</div>
    <button class="btn small wide-btn" id="p-addnarr"><i class="fa-solid fa-plus" aria-hidden="true"></i> 나레이션 캐릭터 추가</button>

    <h4>잡담 캐릭터</h4>
    <p class="hint">고른 캐릭터의 대사는 어느 탭에 있어도 코코포리아의 <b>other(잡담) 탭</b>에서 한 말과 똑같이 다뤄요.
    스탠딩 없이 이름과 대사 한 줄로 보이고, 디자인 메뉴의 "잡담 색상을 회색으로 통일"도 적용돼요.
    읽기 화면에서는 <b>other</b> 탭으로 묶여서, 기본 메뉴의 "읽기 화면 필터"에 other가 생겨요.</p>
    <div class="narr-cards chat-cards">${chatNames.map((n, i) => `
      <div class="narr-card" data-i="${i}">
        <div class="row">
          <b class="narr-title">잡담 캐릭터${chatNames.length > 1 ? ` (${i + 1})` : ''}</b>
          <select data-c="name">
            ${names.filter((x) => x === n || (!chatNames.includes(x) && !narrNames.includes(x))).map((x) => `<option value="${esc(x)}"${x === n ? ' selected' : ''}>${esc(x)}</option>`).join('')}
          </select>
          <button class="btn small ghost" data-c="remove" title="이 잡담 캐릭터 빼기"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </div>
      </div>`).join('')}</div>
    <button class="btn small wide-btn" id="p-addchat"><i class="fa-solid fa-plus" aria-hidden="true"></i> 잡담 캐릭터 추가</button>

    <div class="row between"><h4>캐릭터 목록</h4>
      <button class="btn small ghost" id="p-sort"><i class="fa-solid fa-arrow-down-wide-short" aria-hidden="true"></i> ${charSort === 'appear' ? '등장순' : '이름순'}</button></div>
    <p class="hint">토글을 끄면 그 캐릭터의 대사가 미리보기·읽기 화면·공유본에서 모두 빠져요(위쪽 "숨긴·끈 것만"을 켜면 다시 볼 수 있어요). <b>Alt+클릭</b>하면 그 캐릭터만 남기고, 다시 Alt+클릭하면 모두 켜져요.<br>
    <i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개 이미지는 이 보관함에서만 보이고 공유본에서는 빠져요.</p>
    <div class="row"><input type="text" id="p-newchar" placeholder="추가할 캐릭터 이름 입력…"><button class="btn small primary" id="p-addchar"><i class="fa-solid fa-plus" aria-hidden="true"></i> 추가</button></div>
    <div class="char-bulk${pickedChars.size ? ' on' : ''}">
      <div class="row between"><b><i class="fa-solid fa-square-check" aria-hidden="true"></i> ${pickedChars.size ? `${pickedChars.size}명 선택` : '캐릭터 오른쪽 위 체크칸으로 여러 명을 고를 수 있어요'}</b>
        <span class="row"><button class="btn small ghost" id="cb-all">모두 고르기</button>${pickedChars.size ? '<button class="btn small ghost" id="cb-none">선택 해제</button>' : ''}</span></div>
      ${pickedChars.size ? `<div class="row cb-actions"><span class="meta">고른 캐릭터의 스탠딩 일괄 변경</span>
        <label class="btn small">파일<input type="file" accept="image/*" id="cb-file" hidden></label>
        <button class="btn small" id="cb-url">주소로</button>
        <button class="btn small" id="cb-pick">저장소에서</button>
        <button class="btn small danger" id="cb-none-av"><i class="fa-solid fa-ban" aria-hidden="true"></i> 스탠딩 없음</button>
        <button class="btn small" id="cb-restore"><i class="fa-solid fa-arrow-rotate-left" aria-hidden="true"></i> 스탠딩 되살리기</button>
        <button class="btn small ghost" id="cb-clear" title="공통 스탠딩을 지우고 대사별 스탠딩으로">대사별로</button></div>` : ''}
    </div>
    <div class="speakers">${names.map((name) => {
      const df = defs[name];
      const sp = log.speakers[name] || {};
      const visible = sp.visible !== false;
      const sts = standingsOf(name);
      return `<div class="speaker${visible ? '' : ' off'}${pickedChars.has(name) ? ' picked' : ''}" data-name="${esc(name)}">
        <label class="speaker-pick" title="일괄 변경할 캐릭터로 고르기"><input type="checkbox" data-sp="pick"${pickedChars.has(name) ? ' checked' : ''}></label>
        <div class="row speaker-top">
          <input type="checkbox" class="switch" data-sp="visible"${visible ? ' checked' : ''} title="출력에 표시 (Alt+클릭: 이 캐릭터만)">
          ${sp.noAvatar ? '<span class="speaker-avatar none" title="스탠딩 없음">없음</span>' : `<img class="speaker-avatar" ${thumb(sp.avatar || df.avatar)} alt="">`}
          <b class="speaker-name">${esc(name)}</b>
          <button class="icon-btn" data-sp="rename" title="이름 바꾸기 (모든 대사에 적용)"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>
          ${narrNames.includes(name) ? '<span class="badge">나레이션</span>' : ''}
          ${sp.chat ? '<span class="badge">잡담</span>' : ''}
<span class="meta">${df.count}개</span>
        </div>
        <div class="row">
          ${colorButtonHtml(sp.color || df.color, 'data-sp="color-btn" title="이름 색"')}
          <input type="text" value="${esc(sp.avatar || '')}" placeholder="공통 스탠딩 주소 (비우면 대사별)" title="모든 대사에 같은 스탠딩을 쓸 때만 넣어요" data-sp="avatar">
          <label class="btn small" title="모든 대사에 같은 스탠딩: 파일 올리기">파일<input type="file" accept="image/*" data-sp="file" hidden></label>
          <button class="btn small" data-sp="pick-all" title="저장소에서 고르기">저장소에서</button>
          ${sp.avatar ? '<button class="btn small danger" data-sp="clear-avatar" title="공통 스탠딩 지우기 (대사별 스탠딩으로 돌아가요)"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>' : ''}
          <button class="btn small${sp.noAvatar ? ' primary' : ' danger'}" data-sp="no-avatar" title="${sp.noAvatar ? '다시 스탠딩을 보여 줘요 (지정해 둔 공통·대사별 스탠딩 그대로)' : '이 캐릭터의 모든 대사를 스탠딩 없이 (자리는 비워 두고 이름·대사 위치는 그대로)'}">${sp.noAvatar ? '<i class="fa-solid fa-arrow-rotate-left" aria-hidden="true"></i> 스탠딩 되살리기' : '<i class="fa-solid fa-ban" aria-hidden="true"></i> 스탠딩 없음'}</button>
          <button class="btn small ghost" data-sp="reset" title="색·스탠딩 덮어쓰기를 지우고 원래 로그 값으로">기본값</button>
        </div>
        <details class="standings" data-name="${esc(name)}"${openGalleries.has(name) ? ' open' : ''}>
          <summary>스탠딩 이미지 ${sts.length}개 보기·교체</summary>
          ${sp.avatar ? '<p class="hint">지금은 위에서 정한 "모든 대사에 같은 스탠딩"이 쓰이고 있어요. 대사별 스탠딩을 쓰려면 위 칸을 비워 주세요.</p>' : ''}
          ${imageRowsHtml(`st:${name}`, sts.map(([r]) => r), new Map(sts), { scope: 'standing', name })}
        </details>
      </div>`;
    }).join('')}</div>

    <h4>그 밖의 이미지 <small>본문 이미지·삽화·대표 이미지 ${otherRefs.length}개</small></h4>
    ${imageRowsHtml('other', otherRefs, counts, { scope: 'other' })}`;

  bindImageRows(box);

  // ----- 나레이션 카드 -----
  const cards = box.querySelector('.narr-cards');
  if (cards) {
    cards.onchange = (e) => {
      const i = Number(e.target.closest('.narr-card').dataset.i);
      const k = e.target.dataset.n;
      if (k === 'name') change(() => { log.narrators[i].name = e.target.value; }, { all: true });
      if (k === 'split') change(() => { log.narrators[i][k] = e.target.checked; });
    };
    cards.onclick = (e) => {
      const card = e.target.closest('.narr-card');
      if (!card) return;
      const i = Number(card.dataset.i);
      if (e.target.dataset.style) change(() => { log.narrators[i].style = e.target.dataset.style; }, { all: true });
      if (e.target.dataset.n === 'remove') change(() => { log.narrators.splice(i, 1); }, { all: true });
    };
    box.querySelector('#p-addnarr').onclick = () => change(() => { log.narrators.push(newNarrator()); }, { all: true });
  }
  // ----- 잡담 캐릭터 -----
  const chatCards = box.querySelector('.chat-cards');
  if (chatCards) {
    chatCards.onchange = (e) => {
      if (e.target.dataset.c !== 'name') return;
      const old = chatNames[Number(e.target.closest('.narr-card').dataset.i)];
      change(() => { delete spOf(old).chat; spOf(e.target.value).chat = true; }, { all: true });
    };
    chatCards.onclick = (e) => {
      if (e.target.dataset.c !== 'remove') return;
      const old = chatNames[Number(e.target.closest('.narr-card').dataset.i)];
      change(() => { delete spOf(old).chat; }, { all: true });
    };
    box.querySelector('#p-addchat').onclick = () => {
      const next = names.find((x) => !chatNames.includes(x) && !narrNames.includes(x));
      if (!next) return toast('더 고를 캐릭터가 없어요.', true);
      change(() => { spOf(next).chat = true; }, { all: true });
    };
  }

  // ----- 여러 캐릭터 스탠딩 일괄 변경 -----
  const pickedNow = () => names.filter((n) => pickedChars.has(n));
  const applyAll = (fn, msg) => { const ns = pickedNow(); if (!ns.length) return; change(() => ns.forEach(fn), { all: true }); if (msg) toast(msg(ns.length)); };
  box.querySelector('#cb-all').onclick = () => { names.forEach((n) => pickedChars.add(n)); drawPanel(); };
  box.querySelector('#cb-none')?.addEventListener('click', () => { pickedChars.clear(); drawPanel(); });
  box.querySelector('#cb-file')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const res = await busy((p) => storeImages([{ key: 'a', blob: file, privacy: CONFIG.DEFAULT_IMAGE_PRIVACY, name: file.name }], p));
    if (res) applyAll((n) => { const sp = spOf(n); sp.avatar = res.a; delete sp.noAvatar; }, (c) => `${c}명의 스탠딩을 바꿨어요. 로그도 저장해 주세요.`);
  });
  box.querySelector('#cb-url')?.addEventListener('click', () => {
    const url = prompt('모든 대사에 쓸 스탠딩 이미지 주소')?.trim();
    if (url) applyAll((n) => { const sp = spOf(n); sp.avatar = url; delete sp.noAvatar; }, (c) => `${c}명의 스탠딩을 바꿨어요.`);
  });
  box.querySelector('#cb-pick')?.addEventListener('click', async () => {
    const ref = await pickRepoImage({ fromLog: true });
    if (ref) applyAll((n) => { const sp = spOf(n); sp.avatar = ref; delete sp.noAvatar; }, (c) => `${c}명의 스탠딩을 바꿨어요.`);
  });
  box.querySelector('#cb-none-av')?.addEventListener('click', () => {
    if (confirm(`고른 ${pickedNow().length}명의 모든 대사를 스탠딩 없이 보여 줄까요? ("스탠딩 되살리기"로 다시 켤 수 있어요)`)) applyAll((n) => { spOf(n).noAvatar = true; }, (c) => `${c}명을 스탠딩 없음으로 바꿨어요.`);
  });
  box.querySelector('#cb-restore')?.addEventListener('click', () => applyAll((n) => { delete spOf(n).noAvatar; }, (c) => `${c}명의 스탠딩을 되살렸어요.`));
  box.querySelector('#cb-clear')?.addEventListener('click', () => applyAll((n) => { spOf(n).avatar = ''; delete spOf(n).noAvatar; }, (c) => `${c}명을 대사별 스탠딩으로 되돌렸어요.`));

  // ----- 발언자 목록 -----
  box.querySelector('#p-sort').onclick = () => { charSort = charSort === 'appear' ? 'name' : 'appear'; drawPanel(); };
  box.querySelector('#p-addchar').onclick = () => {
    const n = box.querySelector('#p-newchar').value.trim();
    if (!n) return;
    if (defs[n]) return toast('이미 있는 캐릭터예요.', true);
    change(() => { log.speakers[n] = { color: '', avatar: '' }; }, { all: true });
  };
  const spOf = (name) => (log.speakers[name] ||= { color: '', avatar: '' });
  const list = box.querySelector('.speakers');
  list.addEventListener('toggle', (e) => {
    const d = e.target.closest?.('details.standings');
    if (d) { if (d.open) openGalleries.add(d.dataset.name); else openGalleries.delete(d.dataset.name); }
  }, true);
  list.addEventListener('click', async (e) => {
    const row = e.target.closest('.speaker');
    const k = e.target.closest('[data-sp]')?.dataset.sp;
    if (!row || !k) return;
    const name = row.dataset.name;
    if (k === 'color-btn') {
      const btn = e.target.closest('.color-btn');
      const c = await pickColor(btn, log.speakers[name]?.color || defs[name]?.color, usedColors());
      if (c) change(() => { spOf(name).color = c; recordColor(name, c); }, { all: true });
      return;
    }
    if (k === 'visible' && e.altKey) {
      e.preventDefault();
      change(() => soloToggle(names, (x) => log.speakers[x]?.visible !== false, (x, on) => { spOf(x).visible = on; }, name), { all: true });
    }
    if (k === 'rename') {
      const to = prompt(`"${name}"의 새 이름 (모든 대사에 적용돼요)`, name)?.trim();
      if (to && to !== name) change(() => renameSpeaker(log, name, to), { all: true });
    }
    if (k === 'reset') change(() => {
      const { visible: v, chat } = log.speakers[name] || {};
      delete log.speakers[name];
      if (v === false) spOf(name).visible = false;
      if (chat) spOf(name).chat = true;
    }, { all: true });
    if (k === 'clear-avatar') change(() => { spOf(name).avatar = ''; recordAvatar(name, ''); }, { all: true });
    if (k === 'no-avatar') {
      const on = !log.speakers[name]?.noAvatar;
      if (on && !confirm(`"${name}"의 모든 대사를 스탠딩 없이 보여 줄까요?\n(이미지 파일은 지우지 않아요. "스탠딩 되살리기"로 다시 켤 수 있어요)`)) return;
      change(() => {
        if (on) spOf(name).noAvatar = true; else delete spOf(name).noAvatar;
}, { all: true });
    }
    if (k === 'pick-all') {
      const ref = await pickRepoImage({ fromLog: true });
      if (ref) change(() => { spOf(name).avatar = ref; recordAvatar(name, ref); }, { all: true });
    }
  });
  list.addEventListener('change', async (e) => {
    const row = e.target.closest('.speaker');
    const k = e.target.dataset.sp;
    if (!row || !k) return;
    if (k === 'pick') {
      if (e.target.checked) pickedChars.add(row.dataset.name); else pickedChars.delete(row.dataset.name);
      drawPanel();
      return;
    }
    const name = row.dataset.name;
    if (k === 'visible') change(() => { spOf(name).visible = e.target.checked; }, { all: true });
if (k === 'color') change(() => { spOf(name).color = e.target.value; recordColor(name, e.target.value); }, { all: true });
    if (k === 'avatar') change(() => { spOf(name).avatar = e.target.value.trim(); recordAvatar(name, e.target.value.trim()); }, { all: true });
    if (k === 'file' && e.target.files[0]) {
      const file = e.target.files[0];
      const res = await busy((p) => storeImages([{ key: 'a', blob: file, privacy: CONFIG.DEFAULT_IMAGE_PRIVACY, name: file.name }], p));
      if (res) { change(() => { spOf(name).avatar = res.a; recordAvatar(name, res.a); }, { all: true }); toast('스탠딩을 올렸어요. 로그도 저장해 주세요.'); }
    }
  });

}

// ---------- 저장소에 있는 이미지에서 고르기 ----------
let repoImages = null;
async function pickRepoImage({ fromLog = false } = {}) {
  if (!repoImages) {
    repoImages = await busy(async (p) => {
      p('저장소 이미지 목록 불러오는 중…');
      const [pub, priv] = await Promise.all([listFiles(REPO.images, 'images/'), listFiles(REPO.data, 'images/')]);
      return {
        public: pub.paths.map((path) => cdnUrl(REPO.images, path, pub.commitSha)),
        private: priv.paths.map((path) => PRIVATE_PREFIX + path),
      };
    });
    if (!repoImages) return null;
  }
  const sets = { ...repoImages };
  if (fromLog) sets.log = [...collectImageRefs(log).keys()].filter((r) => ['public', 'private', 'external'].includes(refKind(r)));
  return new Promise((resolve) => {
    let picked = null;
    const grid = (refs) => refs.length
      ? `<div class="pick-grid">${refs.map((r) => `<button type="button" class="pick" data-ref="${esc(r)}"><img ${r.startsWith(PRIVATE_PREFIX) ? `src="${LOCK_SRC}" data-lazy-private="${esc(r.slice(PRIVATE_PREFIX.length))}"` : `src="${esc(r)}" loading="lazy"`} alt=""></button>`).join('')}</div>`
      : '<p class="hint">이미지가 없어요.</p>';
    const dlg = openForm('저장소에서 이미지 고르기', `
      <div class="seg-btns wide" id="pk-tabs">
        ${sets.log ? `<button class="on" data-t="log">이 로그 (${sets.log.length})</button>` : ''}
        <button${sets.log ? '' : ' class="on"'} data-t="public">공개 (${sets.public.length})</button>
        <button data-t="private"><i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개 (${sets.private.length})</button></div>
      <div id="pk-body">${grid(sets.log || sets.public)}</div>
      <p class="hint">이미지를 누르고 확인을 눌러 주세요. 방금 올린 이미지가 안 보이면 창을 닫았다가 다시 열어 주세요.</p>`, () => {
      if (!picked) { toast('이미지를 골라 주세요.', true); return false; }
      resolve(picked);
    });
    const body = dlg.querySelector('#pk-body');
    // 비공개 이미지는 화면에 보일 때만 불러온다
    const io = new IntersectionObserver((ents) => ents.forEach((en) => {
      if (!en.isIntersecting) return;
      const img = en.target;
      io.unobserve(img);
      img.dataset.private = img.dataset.lazyPrivate;
      img.removeAttribute('data-lazy-private');
      resolvePrivateImages(img.parentElement);
    }), { root: body });
    const observe = () => body.querySelectorAll('img[data-lazy-private]').forEach((i) => io.observe(i));
    dlg.querySelector('#pk-tabs').onclick = (e) => {
      const t = e.target.dataset.t;
      if (!t) return;
      dlg.querySelectorAll('#pk-tabs button').forEach((b) => b.classList.toggle('on', b === e.target));
      body.innerHTML = grid(sets[t]);
      picked = null;
      observe();
    };
    body.onclick = (e) => {
      const b = e.target.closest('.pick');
      if (!b) return;
      body.querySelectorAll('.pick').forEach((x) => x.classList.toggle('on', x === b));
      picked = b.dataset.ref;
    };
    dlg.addEventListener('close', () => { io.disconnect(); resolve(null); }, { once: true });
    observe();
  });
}

// ---------- 삽화 (코코포리아) ----------
function panelIllust(box) {
  const imgs = log.messages.filter((m) => m.kind === 'image');
  box.innerHTML = `
    <h4>일괄 설정 변경</h4>
    <div class="row"><input type="number" id="p-bw" value="100" min="1" style="width:90px">
      <select id="p-bu"><option value="%">%</option><option value="px">px</option></select>
      <button class="btn small" id="p-bapply">일괄 적용</button></div>
    <div class="row between"><h4>삽화 목록 <small>${imgs.length}개</small></h4><button class="btn small" id="p-addimg"><i class="fa-solid fa-plus" aria-hidden="true"></i> 맨 끝에 삽화</button></div>
    ${imgs.length ? `<ul class="illust-list">${imgs.map((m) => `
      <li data-id="${m.id}">
        <img ${thumb(m.src)} alt="">
        <div class="row">
          <span class="meta">#${m.id}</span>
          <input type="number" data-w value="${m.width || 100}" min="1" style="width:76px">
          <select data-u><option value="%"${m.unit !== 'px' ? ' selected' : ''}>%</option><option value="px"${m.unit === 'px' ? ' selected' : ''}>px</option></select>
          <button class="btn small" data-go>위치로</button>
          <button class="btn small danger" data-del title="이 삽화 블록 지우기"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>
        </div>
      </li>`).join('')}</ul>` : '<p class="hint">아직 삽화가 없어요. 블록 아래쪽에 마우스를 올려 [삽화]를 누르면 넣을 수 있어요.</p>'}`;
  box.querySelector('#p-bapply').onclick = () => {
    const w = Number(box.querySelector('#p-bw').value) || 100;
    const u = box.querySelector('#p-bu').value;
    change(() => imgs.forEach((m) => { m.width = w; m.unit = u; }), { all: true });
  };
  box.querySelector('#p-addimg').onclick = () => imageDialog(null, null);
  box.querySelector('.illust-list')?.addEventListener('change', (e) => {
    const li = e.target.closest('li');
    const m = log.messages[indexOfId(log, Number(li.dataset.id))];
    change(() => { m.width = Number(li.querySelector('[data-w]').value) || 100; m.unit = li.querySelector('[data-u]').value; });
  });
  box.querySelector('.illust-list')?.addEventListener('click', (e) => {
    if (e.target.dataset.go !== undefined) scrollToBlock(Number(e.target.closest('li').dataset.id));
    if (e.target.dataset.del !== undefined && (!confirmDelete() || confirm('이 삽화를 지울까요?'))) {
      const bid = Number(e.target.closest('li').dataset.id);
      change(() => { log.messages.splice(indexOfId(log, bid), 1); }, { all: true });
    }
  });
}

// ---------- 디자인 ----------
function panelDesign(box) {
  const d = log.design;
  // Roll20 로그에만 있는 것: 내가 쓴 메시지, 표 → 그런 내용이 있을 때만 해당 설정을 보여 준다
  const hasMine = log.messages.some((m) => m.mine);
  const hasTable = log.messages.some((m) => m.kind === 'message' && /<table/i.test(m.text || ''));
  box.innerHTML = `
    <h4>테마</h4>
    <div class="seg-btns wide" id="p-theme">
      <button data-v=""${!d.theme ? ' class="on"' : ''}>보는 사람 설정</button>
      <button data-v="light"${d.theme === 'light' ? ' class="on"' : ''}>화이트 모드</button>
      <button data-v="dark"${d.theme === 'dark' ? ' class="on"' : ''}>다크 모드</button>
    </div>
    <h4>로그 표시</h4>
    ${sw('dividers', d.dividers, '로그 구분선 표시', '메시지 사이에 가는 선을 그어요.')}
    ${sw('faceCrop', d.faceCrop, '상단 1:1 확대')}
    ${sw('hideAvatar', d.hideAvatar, '스탠딩 숨김')}
    ${sw('avatarNoBg', d.avatarNoBg, '스탠딩 배경 숨김')}
    ${isRoll20 ? `<h4>Roll20 모양</h4>
      <div class="seg-btns wide" id="p-r20theme">
        <button data-v=""${!d.r20Theme ? ' class="on"' : ''}>기본</button>
        <button data-v="tistory"${d.r20Theme === 'tistory' ? ' class="on"' : ''}>티스토리 테마</button>
      </div>
      ${d.r20Theme === 'tistory' ? `
        <p class="hint">티스토리 테마(티알 스타일 커스텀)의 CSS와 같은 모양으로 보여요. 색은 테마의 변수 값과 같게 맞춰 주세요.</p>
        <div class="r20-vars">${Object.entries(R20_VAR_LABELS).map(([k, l]) => `
          <label class="r20-var"><span>${l} <small class="meta">--${k}</small></span>
            <input type="color" data-r20="${k}" value="${toHex(d.r20Vars[k])}"><input type="text" data-r20t="${k}" value="${esc(d.r20Vars[k])}" spellcheck="false"></label>`).join('')}</div>
        <details class="r20-paste"><summary>테마의 CSS 변수 붙여 넣기</summary>
          <p class="hint">티스토리 스킨 CSS에서 <code>--general1-bg: #…;</code> 처럼 변수를 정한 부분을 복사해 붙여 넣으면 한 번에 맞춰요.</p>
          <textarea id="p-r20paste" rows="6" spellcheck="false" placeholder=":root { --general1-bg: #2b2b2b; --general1-txt: #eee; … }"></textarea>
          <div class="row end"><button class="btn small" id="p-r20apply">변수 적용</button></div>
        </details>` : ''}` : ''}
    ${hasMine || hasTable ? `<h4>Roll20 로그 전용</h4>
      ${hasMine ? sw('mineGray', d.mineGray, '내 메시지 색 통일', '내가 쓴 메시지의 배경을 회색으로 바꿔요.') : ''}
      ${hasTable ? sw('tableFit', d.tableFit, '표 너비 최적화', '캐릭터 시트·주사위 표의 너비를 화면 크기에 맞춰요.') : ''}` : ''}
    ${fontControls(d)}`;
  box.querySelector('#p-r20theme')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (b) change(() => { log.design.r20Theme = b.dataset.v; }, { all: true });
  });
  const setVar = (k, v) => change(() => { log.design.r20Vars = { ...log.design.r20Vars, [k]: v }; }, { all: true });
  box.querySelectorAll('[data-r20]').forEach((inp) => inp.addEventListener('change', () => setVar(inp.dataset.r20, inp.value)));
  box.querySelectorAll('[data-r20t]').forEach((inp) => inp.addEventListener('change', () => { if (inp.value.trim()) setVar(inp.dataset.r20t, inp.value.trim()); }));
  box.querySelector('#p-r20apply')?.addEventListener('click', () => {
    const text = box.querySelector('#p-r20paste').value;
    const found = {};
    for (const k of Object.keys(R20_VAR_LABELS)) {
      const m = text.match(new RegExp(`--${k}\\s*:\\s*([^;}\\n]+)`));
      if (m) found[k] = m[1].trim();
    }
    if (!Object.keys(found).length) return toast('붙여 넣은 내용에서 --general1-bg 같은 변수를 찾지 못했어요.', true);
    change(() => { log.design.r20Vars = { ...log.design.r20Vars, ...found }; }, { all: true });
    toast(`변수 ${Object.keys(found).length}개를 적용했어요.`);
  });
  box.querySelector('#p-theme').onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (b) change(() => { log.design.theme = b.dataset.v; }, { all: true });
  };
  box.querySelectorAll('.switch-row [data-k]').forEach((c) => c.onchange = () => change(() => {
    log.design[c.dataset.k] = c.checked;
  }));
  box.querySelector('#p-font').onchange = (e) => {
    change(() => { log.design.font = e.target.value; });
    checkFont(box.querySelector('#p-font-status'), e.target.value);
  };
  checkFont(box.querySelector('#p-font-status'), d.font);
  box.querySelector('#p-size').oninput = (e) => { box.querySelector('#p-size-v').textContent = `${e.target.value}px`; };
  box.querySelector('#p-size').onchange = (e) => change(() => { log.design.fontSize = Number(e.target.value); });
}
// 사이트에 직접 올리는 글꼴(조선일보명조 등)은 파일이 제대로 들어 있는지 알려 준다
async function checkFont(el, font) {
  const f = FONTS.find((x) => x.value === font);
  if (!el) return;
  if (!f?.local) { el.textContent = ''; return; }
  el.textContent = '글꼴 파일 확인 중…';
  let ok = false;
  try { ok = (await document.fonts.load(`16px "${font}"`, '가나다')).length > 0; } catch { ok = false; }
  el.className = `font-status ${ok ? 'ok' : 'bad'}`;
  el.innerHTML = ok ? `<i class="fa-solid fa-circle-check" aria-hidden="true"></i> ${esc(f.label)} 글꼴을 불러왔어요. 대사·이름·주사위 결과 등 로그 안의 모든 글자에 적용돼요.`
    : `<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${esc(f.label)} 글꼴 파일을 찾지 못했어요. 사이트 저장소의 <b>fonts</b> 폴더에 <b>ChosunilboNM.ttf</b>를 넣어 주세요. 파일이 없으면 기본 글꼴로 보여요.`;
}
function fontControls(d) {
  return `
    <h4>글꼴</h4>
    <select id="p-font">${FONTS.map((f) => `<option value="${esc(f.value)}"${d.font === f.value ? ' selected' : ''}>${esc(f.label)}</option>`).join('')}</select>
    <p class="font-status" id="p-font-status"></p>
    <div class="row"><span class="meta">전체 크기</span><input type="range" id="p-size" min="12" max="22" value="${d.fontSize || 15}"><span id="p-size-v" class="meta">${d.fontSize || 15}px</span></div>
    <p class="hint">이 설정을 앞으로 올리는 로그에도 쓰려면 <b>기본</b> 메뉴의 "새 로그 기본값으로 기억하기"를 눌러 주세요.</p>`;
}

// ---------- 일괄 편집 ----------
// ---------- 기타: 일괄 편집 → 공유 · 원본 · 삭제 ----------
function panelEtc(box) {
  box.innerHTML = '<section class="etc-bulk"></section><section class="etc-share"></section>';
  panelBulk(box.querySelector('.etc-bulk'));
  panelShare(box.querySelector('.etc-share'));
}

function panelBulk(box) {
  const names = speakerNames();
  const hiddenCount = log.messages.filter(isRoll20Hidden).length;
  const myHidden = log.messages.filter((m) => m.kind === 'message' && m.hidden).length;
  const count = (fn) => log.messages.filter((m) => m.kind === 'message' && fn(m)).length;
  box.innerHTML = `
    <h4>특정 캐릭터 메시지 일괄 삭제</h4>
    <div class="row"><select id="b-who">${names.map((n) => `<option value="${esc(n)}">${esc(n)} (${count((m) => m.name === n)})</option>`).join('')}</select>
      <button class="btn small danger" id="b-delwho">삭제하기</button></div>

    <h4>특정 탭 메시지 일괄 삭제</h4>
    <div class="row"><select id="b-tab">${log.tabs.map((t) => `<option value="${esc(t)}">${esc(tabSetting(log, t).label)} (${count((m) => m.tab === t)})</option>`).join('')}</select>
      <button class="btn small danger" id="b-deltab">삭제하기</button></div>

    <h4><i class="fa-solid fa-eye-slash" aria-hidden="true"></i> 숨긴 블록 일괄 삭제</h4>
    <p class="hint">편집기에서 <i class="fa-solid fa-eye-slash" aria-hidden="true"></i>로 숨긴 메시지를 모두 지워요. 지금 ${myHidden}개 있어요.</p>
    <button class="btn small danger" id="b-delmine" ${myHidden ? '' : 'disabled'}>삭제하기</button>

    ${isRoll20 || hiddenCount ? `
    <h4>Roll20 숨김 메시지 일괄 삭제</h4>
    <p class="hint">Roll20에서 숨김 처리된 메시지("This message has been hidden.")를 모두 지워요. 지금 ${hiddenCount}개 있어요.</p>
    <button class="btn small danger" id="b-delhidden" ${hiddenCount ? '' : 'disabled'}>삭제하기</button>` : ''}

    <p class="hint">연속된 메시지의 이름·아바타 반복 없애기는 <b>탭</b> 메뉴의 "같은 발언자 통합"에서 정해요.<br>
    실수로 지웠다면 <i class="fa-solid fa-rotate-left" aria-hidden="true"></i> 실행 취소로 되돌릴 수 있어요.</p>`;
const delWhere = (fn, what) => {
    const c = count(fn);
    if (c && confirm(`${what} 메시지 ${c}개를 모두 삭제할까요?`)) change(() => { log.messages = log.messages.filter((m) => !(m.kind === 'message' && fn(m))); }, { all: true });
  };
  box.querySelector('#b-delwho').onclick = () => { const n = box.querySelector('#b-who').value; if (n) delWhere((m) => m.name === n, `"${n}"의`); };
  box.querySelector('#b-deltab').onclick = () => { const t = box.querySelector('#b-tab').value; if (t) delWhere((m) => m.tab === t, `"${tabSetting(log, t).label}" 탭의`); };
  box.querySelector('#b-delmine').onclick = () => delWhere((m) => m.hidden, '숨긴');
  box.querySelector('#b-delhidden')?.addEventListener('click', () => change(() => { log.messages = log.messages.filter((m) => !isRoll20Hidden(m)); }, { all: true }));
}

// ================= 이미지 =================
const KIND_LABEL = { public: '공개', private: '<i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개', external: '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> 보관 안 됨', embedded: '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> 보관 안 됨' };

// 목록 필터에서 정한 이 로그의 룰 색 (0~8)
const ruleColor = () => (log.campaign ? campaignColors[log.campaign] ?? tagColor(log.campaign) : null);

// 이미지 파일이 이미 올라간 작업은 로그도 바로 저장
async function runAndSave(label, fn) {
  snapshot();
  const ok = await busy(async (p) => {
    await fn(p);
    p('로그에 반영하는 중…');
    log.messages.forEach((m) => { if (m.kind === 'message') m.text = sanitizeHTML(m.text); });
    await saveLog(log, label);
    return true;
  });
  if (ok) { setDirty(false); drawAll(); }
  return ok;
}

// ================= 공유 · 원본 =================
function panelShare(box) {
  const url = log.share ? shareUrl(log.share) : '';
  box.innerHTML = `
    <h4>공유 ${log.share ? '<span class="badge share">공유 중</span>' : ''}</h4>
    ${log.share ? `
      <p class="hint">링크를 가진 사람만 볼 수 있어요. 숨긴 메시지·꺼 둔 탭·<i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개 이미지는 빠져요.
      편집 후에는 <b>공유본 갱신</b>을 눌러야 반영돼요. (반영까지 1~2분)</p>
      <div class="row"><input type="text" readonly value="${esc(url)}"><button class="btn small" id="sh-copy">복사</button></div>
      <div class="meta">마지막 갱신: ${new Date(log.share.updatedAt).toLocaleString('ko-KR')}</div>
      <div class="row"><button class="btn small primary" id="sh-update">공유본 갱신</button><button class="btn small danger" id="sh-stop">공유 해제</button></div>` : `
      <p class="hint">공유하면 링크를 받은 사람이 토큰 없이 읽을 수 있어요. 공유본은 암호화되어 있어 링크 없이는 열 수 없어요.</p>
      <button class="btn small primary" id="sh-start">공유 링크 만들기</button>`}

    <h4>원본</h4>
    <div class="row">
      <button class="btn small" id="o-view">원본 보기</button>
      <button class="btn small" id="o-dl">원본 다운로드</button>
      <button class="btn small warn" id="o-revert">원본으로 되돌리기</button>
    </div>
    <p class="hint">편집 내용을 모두 버리고 원본에서 다시 만들어요. 이미지 보관 상태와 공개 여부는 유지돼요.</p>
    <h4>삭제</h4>
    <button class="btn small danger" id="o-del">이 로그 삭제</button>`;
  box.querySelector('#sh-copy')?.addEventListener('click', () => copyText(url));
  box.querySelector('#sh-start')?.addEventListener('click', doShare);
  box.querySelector('#sh-update')?.addEventListener('click', doShare);
  box.querySelector('#sh-stop')?.addEventListener('click', async () => {
    if (!confirm('공유를 해제할까요? 지금 링크로는 더 이상 열리지 않아요.')) return;
    await runAndSave('공유 해제', async (p) => { p('공유 해제 중…'); await unpublishShare(log); });
  });
  box.querySelector('#o-view').onclick = showOriginal;
  box.querySelector('#o-dl').onclick = downloadOriginal;
  box.querySelector('#o-revert').onclick = revert;
  box.querySelector('#o-del').onclick = remove;
}

async function doShare() {
  if (dirty && !confirm('저장하지 않은 편집 내용도 함께 저장하고 공유할까요?')) return;
  const ok = await runAndSave('공유본 갱신', async (p) => { p('공유본 만드는 중…'); await publishShare(log); });
  if (ok) toast('공유본을 올렸어요. 1~2분 뒤 링크가 열려요.');
}

async function save() {
  const ok = await busy(async (p) => {
    p('저장하는 중…');
    log.messages.forEach((m) => { if (m.kind === 'message') m.text = sanitizeHTML(m.text); });
    log.campaignColor = ruleColor();   // 공유본·읽기 화면에서 쓸 룰 색
    await saveLog(log, '로그 편집');
    return true;
  });
  if (ok) {
    setDirty(false);
    if (panel === 'chars') drawPanel();
    drawHeader();
    toast(log.share ? '저장했어요. 공유본에도 반영하려면 "공유본 갱신"을 눌러 주세요.' : '저장했어요.');
  }
}

let originalCache = null;
async function getOriginal() {
  if (!originalCache) originalCache = await loadOriginal(log);
  return originalCache;
}
async function showOriginal() {
  const bytes = await busy(async (p) => { p('원본 불러오는 중…'); return getOriginal(); });
  if (!bytes) return;
  const text = decodeBytes(bytes);
  $('#orig-title').textContent = `원본: ${log.originalName}`;
  const body = $('#orig-body');
  if (log.originalPath.endsWith('.json')) {
    let pretty = text;
    try { pretty = JSON.stringify(JSON.parse(text), (k, v) => (typeof v === 'string' && v.startsWith('data:') ? `${v.slice(0, 40)}… (이미지)` : v), 2); } catch { /* 그대로 */ }
    body.innerHTML = '<pre class="orig-pre"></pre>';
    body.firstChild.textContent = pretty;
  } else {
    body.innerHTML = '<iframe sandbox="" title="원본 로그"></iframe>';
    body.firstChild.srcdoc = text;
  }
  $('#dlg-orig').showModal();
}
async function downloadOriginal() {
  const bytes = await busy(async (p) => { p('원본 불러오는 중…'); return getOriginal(); });
  if (bytes) downloadFile(log.originalName, bytes);
}

async function revert() {
  if (!confirm('편집한 내용을 모두 버리고 원본 파일에서 다시 만들까요?\n(이전 상태는 GitHub 기록에 남아 있고, 저장 전이라면 실행 취소로도 되돌릴 수 있어요.)')) return;
  const ok = await runAndSave('원본으로 되돌리기', async (p) => {
    p('원본 불러오는 중…');
    const { log: fresh, embedded } = parseLogFile(await getOriginal(), log.originalName);
    for (const k of ['id', 'title', 'campaign', 'originalName', 'originalPath', 'createdAt', 'imageMap', 'imagePrivacy', 'share', 'design']) {
      if (log[k] !== undefined) fresh[k] = log[k];
    }
    await migrateImages(fresh, { embedded, defaultPrivacy: 'private', onProgress: p });
    log = normalizeLog(fresh);
  });
  if (ok) toast(log.share ? '원본 상태로 되돌렸어요. 공유본에 반영하려면 "공유본 갱신"을 눌러 주세요.' : '원본 상태로 되돌렸어요.');
}

async function remove() {
  if (!confirm(`"${log.title}" 로그를 삭제할까요?\n원본과 정리본이 모두 지워지고, 공유 중이면 공유도 해제돼요.`)) return;
  const ok = await busy(async (p) => {
    if (log.share) { p('공유 해제 중…'); await unpublishShare(log); }
    p('삭제하는 중…');
    await deleteLog(log);
    return true;
  });
  if (ok) { dirty = false; location.href = 'index.html'; }
}

