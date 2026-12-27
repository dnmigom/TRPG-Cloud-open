// 읽기 화면: read.html?id=… (내 보관함) 또는 read.html?share=…#k=… (공유 링크)
import { CONFIG } from '../../config.js?v=2026.12.27-c';
import { loadLog, loadSettings } from '../core/store.js?v=2026.12.27-c';
import { loadShared } from '../core/share.js?v=2026.12.27-c';
import { tabSetting, effTab, sortTabs } from '../core/model.js?v=2026.12.27-c';
import { tagColor } from '../core/listtools.js?v=2026.12.27-c';
import { STAMP_COLORS as RULE_COLORS } from '../core/cover.js?v=2026.12.27-c';
import {
  renderBlock, renderList, decorate, applyDesign, setLogFont, visibleBlocks, setupBgmPlayer, statusBadge, infoHtml, imgSrcAttrs, esc,
} from '../core/render.js?v=2026.12.27-c';
import { resolvePrivateImages } from '../core/private-images.js?v=2026.12.27-c';
import { $, setupPage, getTheme, params } from '../core/ui.js?v=2026.12.27-c';

const shareId = params.get('share');
const id = params.get('id');
setupPage('read', { minimal: !!shareId });
const app = $('#app');
app.classList.add('reader');

let log = null;
let list = null;
let blocks = [];
let fontDelta = 0;
// 모바일(폭 640px 이하)에서는 기본 글씨 크기를 12pt(=16px)로
const MOBILE_MQ = window.matchMedia('(max-width: 640px)');
const MOBILE_BASE = 16;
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
  allTabs = sortTabs(log.readerFilters.tabs.filter((t) => presentTabs.has(t) && tabSetting(log, t).visible));   // main → info → other → … → whisper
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
  const sections = blocks.filter((m) => m.section);
  const info = infoHtml(log);
  app.innerHTML = `
    ${log.cover ? `<figure class="reader-cover-top${log.coverShape === 'landscape' ? ' land' : ''}"><span class="cover-wrap"><img ${imgSrcAttrs(log.cover)} alt="대표 이미지">${log.coverCredit?.trim() ? `<span class="cover-credit">© ${esc(log.coverCredit.trim())} All rights reserved.</span>` : ''}</span></figure>` : ''}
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
          ${shareId ? '' : `<a class="btn small" href="edit.html?id=${encodeURIComponent(id)}"><i class="fa-solid fa-pen" aria-hidden="true"></i> 편집</a>`}
        </div>
      </div>
    </section>
    <section class="card log-card"><div id="messages" class="messages"></div></section>
    ${sections.length ? `<nav class="toc" aria-label="목차">
      <button type="button" class="btn toc-btn" title="목차" aria-expanded="false"><i class="fa-solid fa-bars" aria-hidden="true"></i> 목차</button>
      <ol class="toc-list">${sections.map((s, i) => `<li><a href="#sec-${s.id}" data-sec="${s.id}" title="${esc(s.section)}">
        <span class="toc-no">${i + 1}.</span><span class="toc-title">${esc(s.section || '제목 없음')}</span></a></li>`).join('')}</ol></nav>` : ''}
    <button id="to-top" class="btn to-top" title="맨 위로"><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>`;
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
  MOBILE_MQ.addEventListener('change', () => draw());
  $('#to-top').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  window.addEventListener('themechange', draw);
  setupBgmPlayer(app);

  // 목차: 로그 오른쪽에 자리가 있으면 로그 바로 옆에 붙이고, 좁으면 오른쪽 위 버튼
  const toc = app.querySelector('.toc');
  if (toc) {
    const btn = toc.querySelector('.toc-btn');
    const setOpen = (on) => { toc.classList.toggle('open', on); btn.setAttribute('aria-expanded', on ? 'true' : 'false'); };
    btn.addEventListener('click', () => setOpen(!toc.classList.contains('open')));
    document.addEventListener('pointerdown', (e) => { if (!toc.contains(e.target)) setOpen(false); });
    const order = new Map(blocks.map((m, i) => [m.id, i]));
    toc.querySelectorAll('[data-sec]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      const sid = Number(a.dataset.sec);
      // 섹션의 첫 블록이 필터로 빠졌으면, 그 뒤에 보이는 첫 블록으로
      const pos = order.get(sid);
      const idx = current.findIndex((d) => (order.get(d.m.id) ?? -1) >= pos);
      if (idx < 0) return;
      list.ensure(idx);
      const target = document.getElementById(`sec-${sid}`) || $('#messages').querySelector(`.blk[data-id="${current[idx].m.id}"]`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setOpen(false);
    }));
    // 지금 읽고 있는 섹션 표시
    const spy = () => {
      let on = null;
      for (const s of sections) {
        const el = document.getElementById(`sec-${s.id}`);
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.35) on = s.id;
      }
      toc.querySelectorAll('[data-sec]').forEach((a) => a.classList.toggle('on', Number(a.dataset.sec) === on));
    };
    const card = app.querySelector('.log-card');
    const GAP = 16;        // 로그와 목차 사이 간격
    const MIN_W = 150;     // 이보다 자리가 좁으면 버튼으로
    const place = () => {
      const hb = Math.max(0, document.querySelector('.site-header')?.getBoundingClientRect().bottom || 0);
      const r = card.getBoundingClientRect();
      const room = window.innerWidth - r.right - GAP - 14;
      const side = room >= MIN_W;
      toc.classList.toggle('side', side);
      if (side) {
        // 로그 바로 오른쪽. 너비는 정해 두고 긴 제목은 줄바꿈
        toc.style.left = `${Math.round(r.right + GAP)}px`;
        toc.style.right = 'auto';
        toc.style.width = `${Math.round(Math.min(240, room))}px`;
        const list = toc.querySelector('.toc-list');
        const minTop = hb + 16;
        const maxBottom = window.innerHeight - 16;
        list.style.maxHeight = `${Math.round(maxBottom - minTop)}px`;
        // 세로 위치: 대표 이미지부터 로그 끝까지 중 지금 화면에 보이는 부분의 가운데
        const first = app.querySelector('.reader-cover-top') || app.querySelector('.reader-head') || card;
        const visTop = Math.max(first.getBoundingClientRect().top, minTop);
        const visBottom = Math.min(r.bottom, maxBottom);
        const h = toc.offsetHeight;
        let top = (visTop + visBottom) / 2 - h / 2;
        top = Math.min(top, maxBottom - h);
        top = Math.max(top, minTop);
        toc.style.top = `${Math.round(top)}px`;
        setOpen(false);
      } else {
        toc.style.left = ''; toc.style.right = ''; toc.style.width = '';
        toc.querySelector('.toc-list').style.maxHeight = '';
        toc.style.top = `${Math.max(10, hb + 10)}px`;
      }
    };
    window.addEventListener('scroll', () => requestAnimationFrame(() => { spy(); place(); }), { passive: true });
    window.addEventListener('resize', place);
    // 대표 이미지·삽화가 늦게 불러와져 높이가 바뀌어도 다시 맞추기
    new ResizeObserver(() => place()).observe(app);
    spy();
    place();
  }
}

function draw() {
  list?.stop();
  const filtering = picked.tab.size < allTabs.length || picked.who.size < allNames.length;
  const items = blocks.filter((m) => {
    if (m.kind !== 'message') return !filtering;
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
  const base = MOBILE_MQ.matches ? MOBILE_BASE : (log.design.fontSize || 15);
  const pt = (px) => `${Math.round(px * 0.75 * 10) / 10}pt`;
  const label = (px) => (MOBILE_MQ.matches ? pt(px) : `${px}px`);
  box.style.fontSize = `${base + fontDelta}px`;
  $('#font-v').textContent = fontDelta ? `${label(base + fontDelta)} (원래 ${label(base)})` : label(base);
  $('.log-card').dataset.theme = theme;
  current = decorate(log, items);
  list = renderList(box, current, (d) => renderBlock(log, d, { theme }), { chunk: CONFIG.RENDER_CHUNK, empty: '고른 탭·인물의 대사가 없어요.', fillAll: true });
}
