// 읽기 화면: read.html?id=… (내 보관함) 또는 read.html?share=…#k=… (공유 링크)
import { CONFIG } from '../../config.js';
import { loadLog } from '../core/store.js';
import { loadShared } from '../core/share.js';
import { tabSetting } from '../core/model.js';
import {
  renderBlock, renderList, decorate, applyDesign, visibleBlocks, setupBgmPlayer, esc,
} from '../core/render.js';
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
  blocks = visibleBlocks(log);
  document.title = `${log.title} · ${CONFIG.SITE_TITLE}`;
  layout();
  draw();
}

function layout() {
  const tabs = log.tabs.filter((t) => tabSetting(log, t).visible);
  const names = [...new Set(blocks.filter((m) => m.kind === 'message').map((m) => m.name).filter(Boolean))];
  const sections = blocks.filter((m) => m.kind === 'section');
  app.innerHTML = `
    <section class="card reader-head">
      <div class="meta">${log.campaign ? `<span class="badge">${esc(log.campaign)}</span> ` : ''}${esc(log.sourceLabel || '')}</div>
      <h1>${esc(log.title)}</h1>
      <div class="toolbar">
        <select id="tab"><option value="">모든 탭</option>${tabs.map((t) => `<option value="${esc(t)}">${esc(tabSetting(log, t).label)}</option>`).join('')}</select>
        <select id="who"><option value="">모든 인물</option>${names.map((n) => `<option>${esc(n)}</option>`).join('')}</select>
        <label class="check"><input type="checkbox" id="rolls" checked> 주사위</label>
        <button class="btn small" id="font-down">가-</button>
        <button class="btn small" id="font-up">가+</button>
        ${shareId ? '' : `<a class="btn small" href="edit.html?id=${encodeURIComponent(id)}">✏ 편집</a>`}
      </div>
    </section>
    <section class="card log-card"><div id="messages" class="messages"></div></section>
    ${sections.length ? `<div class="toc"><button class="btn toc-btn" title="목차">☰</button>
      <ol class="toc-list">${sections.map((s) => `<li><a href="#sec-${s.id}" data-sec="${s.id}">${esc(s.title || '섹션')}</a></li>`).join('')}</ol></div>` : ''}
    <button id="to-top" class="btn to-top" title="맨 위로">↑</button>`;

  ['#tab', '#who', '#rolls'].forEach((s) => $(s).addEventListener('change', draw));
  $('#font-down').addEventListener('click', () => { fontDelta = Math.max(-4, fontDelta - 1); draw(); });
  $('#font-up').addEventListener('click', () => { fontDelta = Math.min(6, fontDelta + 1); draw(); });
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

let current = [];
function draw() {
  list?.stop();
  const tab = $('#tab').value;
  const who = $('#who').value;
  const rolls = $('#rolls').checked;
  const filtering = tab || who || !rolls;
  const items = blocks.filter((m) => {
    if (m.kind !== 'message') return !filtering || m.kind === 'section';
    return (!tab || m.tab === tab) && (!who || m.name === who) && (rolls || m.type !== 'roll');
  });
  const box = $('#messages');
  const theme = applyDesign(box, log, getTheme());
  box.style.fontSize = `${(log.design.fontSize || 15) + fontDelta}px`;
  $('.log-card').dataset.theme = theme;
  current = decorate(log, items);
  list = renderList(box, current, (d) => renderBlock(log, d, { theme }), { chunk: CONFIG.RENDER_CHUNK });
}
