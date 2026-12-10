// 읽기 화면: read.html?id=… (내 보관함) 또는 read.html?share=…#k=… (공유 링크)
import { CONFIG } from '../../config.js';
import { loadLog } from '../core/store.js';
import { loadShared } from '../core/share.js';
import { renderMessage, renderList, messageTheme, esc } from '../core/render.js';
import { $, setupPage, getTheme, params } from '../core/ui.js';

const shareId = params.get('share');
const id = params.get('id');
setupPage('read', { minimal: !!shareId });
const app = $('#app');
app.classList.add('reader');

const FONT_KEY = 'trpg-log:font';
let font = 15;
try { font = Number(localStorage.getItem(FONT_KEY)) || 15; } catch { /* 무시 */ }

let log = null;
let stop = () => {};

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
      log.messages = log.messages.filter((m) => !m.hidden);
    } else {
      throw new Error('열 로그가 지정되지 않았어요.');
    }
  } catch (e) {
    app.innerHTML = `<section class="card"><p>${esc(e.message)}</p></section>`;
    return;
  }
  document.title = `${log.title} · ${CONFIG.SITE_TITLE}`;
  layout();
  draw();
}

function layout() {
  const names = [...new Set(log.messages.map((m) => m.name).filter(Boolean))];
  app.innerHTML = `
    <section class="card reader-head">
      <div class="meta">${log.campaign ? `<span class="badge">${esc(log.campaign)}</span> ` : ''}${esc(log.sourceLabel || '')}</div>
      <h1>${esc(log.title)}</h1>
      <div class="toolbar">
        <select id="tab"><option value="">모든 탭</option>${log.tabs.map((t) => `<option>${esc(t)}</option>`).join('')}</select>
        <select id="who"><option value="">모든 인물</option>${names.map((n) => `<option>${esc(n)}</option>`).join('')}</select>
        <label class="check"><input type="checkbox" id="rolls" checked> 주사위</label>
        <button class="btn small" id="font-down">가-</button>
        <button class="btn small" id="font-up">가+</button>
        ${shareId ? '' : `<a class="btn small" href="edit.html?id=${encodeURIComponent(id)}">✏ 편집</a>`}
      </div>
    </section>
    <section class="card log-card"><div id="messages" class="messages"></div></section>
    <button id="to-top" class="btn to-top" title="맨 위로">↑</button>`;

  ['#tab', '#who', '#rolls'].forEach((s) => $(s).addEventListener('change', draw));
  $('#font-down').addEventListener('click', () => setFont(font - 1));
  $('#font-up').addEventListener('click', () => setFont(font + 1));
  $('#to-top').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  window.addEventListener('themechange', draw);
  setFont(font);
}

function setFont(n) {
  font = Math.min(22, Math.max(12, n));
  $('#messages').style.fontSize = `${font}px`;
  try { localStorage.setItem(FONT_KEY, String(font)); } catch { /* 무시 */ }
}

function draw() {
  stop();
  const tab = $('#tab').value;
  const who = $('#who').value;
  const rolls = $('#rolls').checked;
  const items = log.messages.filter((m) => (!tab || m.tab === tab) && (!who || m.name === who) && (rolls || m.type !== 'roll'));
  const theme = messageTheme(log, getTheme());
  $('.log-card').dataset.theme = theme;
  stop = renderList($('#messages'), items, (m) => renderMessage(log, m, { theme }), { chunk: CONFIG.RENDER_CHUNK });
}
