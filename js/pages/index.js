// 목록 화면: 카드 (포스터형 / 티켓형)
import { CONFIG } from '../../config.js';
import { getToken } from '../core/github.js';
import { loadIndex } from '../core/store.js';
import { STATUSES } from '../core/model.js';
import { esc, statusBadge, dateRange, imgSrcAttrs } from '../core/render.js';
import { resolvePrivateImages } from '../core/private-images.js';
import { $, setupPage, openSheet, params } from '../core/ui.js';
import { createListTools } from '../core/listtools.js';
import { mountUpload } from './upload-view.js';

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
        <h2>보관한 로그 <small class="meta" id="count"></small></h2>
        <button class="btn primary" id="btn-upload">+ 로그 올리기</button>
      </div>
      <div id="tools"></div>
    </section>
    <div id="cards" class="cards"><p class="hint">불러오는 중…</p></div>`;
  $('#btn-upload').addEventListener('click', openUpload);
  if (params.get('upload')) openUpload();
  load();
}

function openUpload() {
  const { body } = openSheet('로그 올리기', {
    onClose: () => { if (params.get('upload')) history.replaceState(null, '', 'index.html'); },
  });
  mountUpload(body);
}

const STATUS_COLOR = { planned: 5, ongoing: 4, ended: 6, replay: 2, dropped: 0 };
const splitNames = (s) => (s || '').split(/[,、·/]/).map((x) => x.trim()).filter(Boolean);
const byEnd = (dir) => (x, y) => {
  // 엔딩 날짜가 없는 로그는 맨 뒤에 (그중에서는 시작 날짜 순)
  if (!x.endDate !== !y.endDate) return x.endDate ? -1 : 1;
  return (x.endDate || x.startDate || '').localeCompare(y.endDate || y.startDate || '') * dir;
};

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
  const tools = createListTools($('#tools'), {
    key: 'list',
    searchPlaceholder: '제목·GM·PL 검색',
    extra: `<div class="seg-btns" id="view"><button data-v="poster">🖼 포스터형</button><button data-v="ticket">🎫 티켓형</button></div>`,
    search: (e) => [e.title, e.subtitle, e.campaign, e.gm, e.pl].join(' '),
    fields: [
      { key: 'campaign', label: '분류', icon: '📁', values: (e) => [e.campaign] },
      { key: 'status', label: '상태', icon: '◌', values: (e) => [e.status], name: (v) => STATUSES[v] || v, color: (v) => STATUS_COLOR[v] ?? 0, order: Object.keys(STATUSES) },
      { key: 'gm', label: 'GM', icon: '🎲', values: (e) => splitNames(e.gm) },
      { key: 'pl', label: 'PL', icon: '👥', values: (e) => splitNames(e.pl) },
      { key: 'year', label: '연도', icon: '📅', values: (e) => [(e.endDate || e.startDate || '').slice(0, 4)], name: (v) => `${v}년` },
      { key: 'source', label: '출처', icon: '🗂', values: (e) => [e.sourceLabel] },
      { key: 'shared', label: '공유', icon: '🔗', values: (e) => [e.shared ? 'y' : 'n'], name: (v) => (v === 'y' ? '공유 중' : '공유 안 함'), color: (v) => (v === 'y' ? 5 : 0), order: ['y', 'n'] },
    ],
    sorts: [
      { value: 'added', label: '올린 순서 (최근 먼저)', fn: (x, y) => (y.createdAt || '').localeCompare(x.createdAt || '') },
      { value: 'end-desc', label: '엔딩 날짜 ↓ 최근 먼저', fn: byEnd(-1) },
      { value: 'end-asc', label: '엔딩 날짜 ↑ 오래된 먼저', fn: byEnd(1) },
      { value: 'title', label: '제목 가나다순', fn: (x, y) => (x.title || '').localeCompare(y.title || '', 'ko', { numeric: true }) },
      { value: 'updated', label: '최근 고친 순', fn: (x, y) => (y.updatedAt || '').localeCompare(x.updatedAt || '') },
    ],
    layout: { max: 8 },
    onChange: () => draw(),
  });
  tools.setItems(list);

  function draw() {
    app.querySelectorAll('#view button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
    tools.setLayoutKey(view);
    const shown = tools.apply();
    $('#count').textContent = shown.length === list.length ? `${list.length}개` : `${shown.length} / ${list.length}개`;
    const box = $('#cards');
    box.className = `cards view-${view}`;
    tools.applyLayout(box);
    box.innerHTML = shown.length ? shown.map(view === 'ticket' ? ticketCard : posterCard).join('')
      : `<p class="hint">${list.length ? '조건에 맞는 로그가 없어요.' : '아직 보관한 로그가 없어요. <b>+ 로그 올리기</b>로 시작해 보세요.'}</p>`;
    resolvePrivateImages(box);
  }
  $('#view').addEventListener('click', (e) => {
    const v = e.target.closest('[data-v]')?.dataset.v;
    if (!v) return;
    view = v;
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* 무시 */ }
    draw();
  });
  draw();
}
