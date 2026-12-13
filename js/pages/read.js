// 읽기 화면: read.html?id=… (내 보관함) 또는 read.html?share=…#k=… (공유 링크)
import { CONFIG } from '../../config.js';
import { loadLog, loadSettings } from '../core/store.js';
import { loadShared } from '../core/share.js';
import { tabSetting, effTab } from '../core/model.js';
import { tagColor } from '../core/listtools.js';
import { STAMP_COLORS as RULE_COLORS } from '../core/cover.js';
import {
  renderBlock, renderList, decorate, applyDesign, setLogFont, visibleBlocks, setupBgmPlayer, statusBadge, infoHtml, imgSrcAttrs, esc,
} from '../core/render.js';
import { resolvePrivateImages } from '../core/private-images.js';
import { $, setupPage, getTheme, params } from '../core/ui.js';

const shareId = params.get('share');
const id = params.get('id');
setupPage('read', { minimal: !!shareId });
const app = $('#app');
app.classList.add('reader');

let log = null;
let list = null;
let blocks = [];
let fontDelta = 0;
let current = [];
const picked = { tab: new Set(), who: new Set() };   // 체크된 탭·인물
let allTabs = [];
let allNames = [];

init();

async function init() {
  app.innerHTML = '<p class="hint">불러오는 중…</p>';
  try {
    if (shareId) {
      const key = new URLSearchParams(location.hash.slice(1)).get('k');
      if (!key) throw new Error('링크에 열쇠(# 뒷부분)가 없어요. 링크 전체를 복사했는지 확인해 주세요.');
      log = await loadShared(shareId, key);
    } else if (id) {
      log = await loadLog(id);
    } else {
      throw new Error('열 로그가 지정되지 않았어요.');
    }
  } catch (e) {
    app.innerHTML = `<section class="card"><p>${esc(e.message)}</p></section>`;
    return;
  }
  // 룰 색: 내 보관함이면 목록 필터에서 정한 색, 공유 링크면 저장해 둔 색
  ruleColor = log.campaignColor ?? (log.campaign ? tagColor(log.campaign) : 0);
  if (!shareId && log.campaign) {
    try { ruleColor = (await loadSettings())?.filterMeta?.list?.campaign?.colors?.[log.campaign] ?? ruleColor; } catch { /* 무시 */ }
  }
  blocks = visibleBlocks(log);
  // 편집기의 [기본] → "읽기 화면 필터"에서 고른 탭·인물만 필터 버튼으로 보여 준다.
  const presentTabs = new Set(blocks.filter((m) => m.kind === 'message').map((m) => effTab(log, m)));
  const presentNames = new Set(blocks.filter((m) => m.kind === 'message').map((m) => m.name).filter(Boolean));
  allTabs = log.readerFilters.tabs.filter((t) => presentTabs.has(t) && tabSetting(log, t).visible);
  allNames = log.readerFilters.people.filter((n) => presentNames.has(n));
  allTabs.forEach((t) => picked.tab.add(t));
  allNames.forEach((n) => picked.who.add(n));
  document.title = `${log.title} · ${CONFIG.SITE_TITLE}`;
  layout();
  draw();
}

let ruleColor = 0;
// 읽기 필터 버튼 색: 룰이 있으면 목록 필터에서 정한 룰 색, 없으면 탭 색
const chipColor = (v) => (log.campaign ? 'var(--rule-c)' : (log.tabs.includes(v) || v === 'other' ? tabSetting(log, v).color : '') || 'var(--accent)');
const checks = (kind, items, label, color) => items.map((v) => `
  <label class="chip-check${color ? ' tinted' : ''}"${color ? ` style="--chip-c:${esc(color(v))}"` : ''}><input type="checkbox" data-kind="${kind}" value="${esc(v)}" checked><span>${esc(label(v))}</span></label>`).join('');

function layout() {
  const sections = blocks.filter((m) => m.kind === 'section');
  const info = infoHtml(log);
  app.innerHTML = `
    ${log.cover ? `<figure class="reader-cover-top${log.coverShape === 'landscape' ? ' land' : ''}"><img ${imgSrcAttrs(log.cover)} alt="대표 이미지"></figure>` : ''}
    <section class="card reader-head${log.campaign ? ' ruled' : ''}"${log.campaign ? ` style="--rule-c:${RULE_COLORS[ruleColor] || RULE_COLORS[0]}"` : ''}>
      <div class="reader-title">
        <div class="meta">${statusBadge(log.status)}${log.campaign ? `<span class="lt-tag t${ruleColor} rule-tag">${esc(log.campaign)}</span>` : ''}<span>${esc(log.sourceLabel || '')}</span></div>
        <h1>${esc(log.title)}</h1>
        ${log.subtitle ? `<div class="subtitle">${esc(log.subtitle)}</div>` : ''}
        ${info ? `<div class="info-line">${info}</div>` : ''}
      </div>
      <div class="filters-box">
        ${allTabs.length ? `<div class="filter-row"><span class="filter-label">탭</span>
          <button class="btn small ghost" data-all="tab">전체</button>${checks('tab', allTabs, (t) => tabSetting(log, t).label, chipColor)}</div>` : ''}
        ${allNames.length ? `<div class="filter-row"><span class="filter-label">인물</span>
          <button class="btn small ghost" data-all="who">전체</button>${checks('who', allNames, (n) => n, chipColor)}</div>` : ''}
        <div class="filter-row">
          <span class="filter-label">글씨</span>
          <button class="btn small" id="font-down" title="작게">가-</button>
          <button class="btn small" id="font-reset" title="원래 크기">가</button>
          <button class="btn small" id="font-up" title="크게">가+</button>
          <span class="meta" id="font-v"></span>
          ${shareId ? '' : `<a class="btn small" href="edit.html?id=${encodeURIComponent(id)}">✏ 편집</a>`}
        </div>
      </div>
    </section>
    <section class="card log-card"><div id="messages" class="messages"></div></section>
    ${sections.length ? `<div class="toc"><button class="btn toc-btn" title="목차">☰</button>
      <ol class="toc-list">${sections.map((s) => `<li><a href="#sec-${s.id}" data-sec="${s.id}">${esc(s.title || '섹션')}</a></li>`).join('')}</ol></div>` : ''}
    <button id="to-top" class="btn to-top" title="맨 위로">↑</button>`;
  resolvePrivateImages(app.querySelector('.reader-head'));
  if (app.querySelector('.reader-cover-top')) resolvePrivateImages(app.querySelector('.reader-cover-top'));

  const head = app.querySelector('.filters-box');
  head.addEventListener('change', (e) => {
    const k = e.target.dataset.kind;
    if (!k) return;
    if (e.target.checked) picked[k].add(e.target.value); else picked[k].delete(e.target.value);
    draw();
  });
  head.addEventListener('click', (e) => {
    const k = e.target.dataset.all;
    if (!k) return;
    const allOn = picked[k].size === (k === 'tab' ? allTabs : allNames).length;
    picked[k] = new Set(allOn ? [] : (k === 'tab' ? allTabs : allNames));
    head.querySelectorAll(`input[data-kind="${k}"]`).forEach((c) => { c.checked = !allOn; });
    draw();
  });
  $('#font-down').addEventListener('click', () => { fontDelta = Math.max(-4, fontDelta - 1); draw(); });
  $('#font-up').addEventListener('click', () => { fontDelta = Math.min(8, fontDelta + 1); draw(); });
  $('#font-reset').addEventListener('click', () => { fontDelta = 0; draw(); });
  $('#to-top').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  window.addEventListener('themechange', draw);
  setupBgmPlayer(app);

  // 목차: 아직 그리지 않은 곳이면 거기까지 그린 뒤 이동
  app.querySelector('.toc-btn')?.addEventListener('click', () => app.querySelector('.toc').classList.toggle('open'));
  app.querySelectorAll('[data-sec]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    const sid = Number(a.dataset.sec);
    const idx = current.findIndex((d) => d.m.id === sid);
    if (idx < 0) return;
    list.ensure(idx);
    document.getElementById(`sec-${sid}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    app.querySelector('.toc').classList.remove('open');
  }));
}

function draw() {
  list?.stop();
  const filtering = picked.tab.size < allTabs.length || picked.who.size < allNames.length;
  const items = blocks.filter((m) => {
    if (m.kind !== 'message') return !filtering || m.kind === 'section';
    // 필터 버튼이 있는 탭·인물만 거른다. 버튼이 없는 탭·인물의 대사는 항상 보인다.
    const t = effTab(log, m);   // 잡담 캐릭터의 대사는 other 탭으로
    if (allTabs.includes(t) && !picked.tab.has(t)) return false;
    if (m.name && allNames.includes(m.name) && !picked.who.has(m.name)) return false;
    return true;
  });
  const box = $('#messages');
  const theme = applyDesign(box, log, getTheme());
  const head = document.querySelector('.reader-head');
  if (head) setLogFont(head, log.design.font);   // 제목·정보에도 같은 글꼴
  const base = log.design.fontSize || 15;
  box.style.fontSize = `${base + fontDelta}px`;
  $('#font-v').textContent = fontDelta ? `${base + fontDelta}px (원래 ${base}px)` : `${base}px`;
  $('.log-card').dataset.theme = theme;
  current = decorate(log, items);
  list = renderList(box, current, (d) => renderBlock(log, d, { theme }), { chunk: CONFIG.RENDER_CHUNK, empty: '고른 탭·인물의 대사가 없어요.' });
}
