// 목록 화면: 카드 (포스터형 / 티켓형)
import { CONFIG } from '../../config.js';
import { getToken } from '../core/github.js';
import { loadIndex } from '../core/store.js';
import { STATUSES } from '../core/model.js';
import { esc, statusBadge, dateRange, imgSrcAttrs } from '../core/render.js';
import { resolvePrivateImages } from '../core/private-images.js';
import { $, setupPage } from '../core/ui.js';

setupPage('list');
document.title = CONFIG.SITE_TITLE;
const app = $('#app');
app.classList.add('wide');
const VIEW_KEY = 'trpg-log:list-view';
let view = 'poster';
try { view = localStorage.getItem(VIEW_KEY) || 'poster'; } catch { /* 무시 */ }

if (!getToken()) {
  app.innerHTML = `
    <section class="card">
      <h2>보관함에 연결해 주세요</h2>
      <p>오른쪽 위 <b>⚙ 연결하기</b>에 GitHub 토큰을 넣으면 보관한 로그가 보여요.</p>
      <p class="hint">공유받은 로그라면 받은 링크로 바로 열 수 있어요.</p>
    </section>`;
} else {
  app.innerHTML = `
    <section class="card list-head">
      <div class="row between">
        <h2>보관한 로그</h2>
        <div class="row">
          <div class="seg-btns" id="view">
            <button data-v="poster">🖼 포스터형</button><button data-v="ticket">🎫 티켓형</button>
          </div>
          <a class="btn primary" href="upload.html">+ 로그 올리기</a>
        </div>
      </div>
      <div class="row filters">
        <input type="search" id="q" placeholder="제목·GM·PL 검색">
        <select id="campaign"><option value="">모든 분류</option></select>
        <select id="status"><option value="">모든 상태</option>
          ${Object.entries(STATUSES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
      </div>
    </section>
    <div id="cards" class="cards"><p class="hint">불러오는 중…</p></div>`;
  load();
}

function posterCard(e) {
  const href = `read.html?id=${encodeURIComponent(e.id)}`;
  return `
    <article class="poster">
      <a class="poster-img" href="${href}">
        ${e.cover ? `<img ${imgSrcAttrs(e.cover)} alt="" loading="lazy">` : `<div class="no-cover">${esc((e.title || '?').slice(0, 1))}</div>`}
        ${e.status ? `<div class="poster-status">${statusBadge(e.status)}</div>` : ''}
      </a>
      <div class="poster-body">
        <a class="card-title" href="${href}">${esc(e.title)}</a>
        ${e.subtitle ? `<div class="subtitle">${esc(e.subtitle)}</div>` : ''}
        ${e.campaign ? `<div class="meta">${esc(e.campaign)}</div>` : ''}
        <dl class="card-info">
          ${e.gm ? `<dt>GM</dt><dd>${esc(e.gm)}</dd>` : ''}
          ${e.pl ? `<dt>PL</dt><dd>${esc(e.pl)}</dd>` : ''}
          ${dateRange(e.startDate, e.endDate) ? `<dt>날짜</dt><dd>${esc(dateRange(e.startDate, e.endDate))}</dd>` : ''}
        </dl>
        <div class="card-foot">
          <span class="meta">${esc(e.sourceLabel || '')}${e.shared ? ' · 공유 중' : ''}</span>
          <a class="btn small" href="edit.html?id=${encodeURIComponent(e.id)}">편집</a>
        </div>
      </div>
    </article>`;
}

function ticketCard(e) {
  const href = `read.html?id=${encodeURIComponent(e.id)}`;
  const fd = (d) => esc(d.replace(/-/g, '.'));
  const a = e.startDate;
  const z = e.endDate;
  // 날짜 사이에 물결(~)을 따로 한 줄로
  const dates = a && z && a !== z ? `<div>${fd(a)}</div><div class="tilde">~</div><div>${fd(z)}</div>`
    : a && !z ? `<div>${fd(a)}</div><div class="tilde">~</div>`
    : !a && z ? `<div class="tilde">~</div><div>${fd(z)}</div>`
    : a ? `<div>${fd(a)}</div>` : '';
  return `
    <article class="ticket">
      <a class="ticket-img" href="${href}">
        ${e.cover ? `<img ${imgSrcAttrs(e.cover)} alt="" loading="lazy">` : `<div class="no-cover">${esc((e.title || '?').slice(0, 1))}</div>`}
      </a>
      <div class="ticket-main">
        ${e.campaign ? `<div class="meta">${esc(e.campaign)}</div>` : ''}
        <a class="card-title" href="${href}">${esc(e.title)}</a>
        ${e.subtitle ? `<div class="subtitle">${esc(e.subtitle)}</div>` : ''}
        <div class="ticket-people">
          ${e.gm ? `<span><b>GM</b> ${esc(e.gm)}</span>` : ''}
          ${e.pl ? `<span><b>PL</b> ${esc(e.pl)}</span>` : ''}
        </div>
      </div>
      <div class="ticket-stub">
        ${statusBadge(e.status) || '<span class="meta">—</span>'}
        <div class="ticket-date">${dates || '<span class="meta">날짜 없음</span>'}</div>
        <a class="btn small" href="edit.html?id=${encodeURIComponent(e.id)}">편집</a>
      </div>
    </article>`;
}

async function load() {
  let list;
  try {
    list = await loadIndex();
  } catch (e) {
    $('#cards').innerHTML = `<p class="hint">목록을 불러오지 못했어요: ${esc(e.message)}</p>`;
    return;
  }
  const campaigns = [...new Set(list.map((e) => e.campaign).filter(Boolean))].sort();
  $('#campaign').innerHTML += campaigns.map((c) => `<option>${esc(c)}</option>`).join('');

  const draw = () => {
    app.querySelectorAll('#view button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
    const q = $('#q').value.trim().toLowerCase();
    const c = $('#campaign').value;
    const st = $('#status').value;
    const shown = list.filter((e) => (!c || e.campaign === c) && (!st || e.status === st)
      && (!q || [e.title, e.subtitle, e.gm, e.pl].some((x) => (x || '').toLowerCase().includes(q))));
    const box = $('#cards');
    box.className = `cards view-${view}`;
    box.innerHTML = shown.length ? shown.map(view === 'ticket' ? ticketCard : posterCard).join('') : '<p class="hint">조건에 맞는 로그가 없어요.</p>';
    resolvePrivateImages(box);
  };
  $('#view').addEventListener('click', (e) => {
    const v = e.target.closest('[data-v]')?.dataset.v;
    if (!v) return;
    view = v;
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* 무시 */ }
    draw();
  });
  ['#q', '#campaign', '#status'].forEach((s) => $(s).addEventListener(s === '#q' ? 'input' : 'change', draw));
  draw();
}
