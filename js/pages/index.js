// 목록 화면: 카드 (포스터형 / 티켓형)
import { CONFIG } from '../../config.js?v=2026.12.27-e';
import { getToken } from '../core/github.js?v=2026.12.27-e';
import { loadIndex, loadLog, saveLogs } from '../core/store.js?v=2026.12.27-e';
import { publishShare } from '../core/share.js?v=2026.12.27-e';
import { STATUSES } from '../core/model.js?v=2026.12.27-e';
import { esc, statusBadge, dateRange, imgSrcAttrs } from '../core/render.js?v=2026.12.27-e';
import { resolvePrivateImages } from '../core/private-images.js?v=2026.12.27-e';
import { $, setupPage, openSheet, params, toast } from '../core/ui.js?v=2026.12.27-e';
import { createListTools } from '../core/listtools.js?v=2026.12.27-e';
import { STAMP_COLORS as RULE_COLORS } from '../core/cover.js?v=2026.12.27-e';
import { loadSettings, saveSettings } from '../core/store.js?v=2026.12.27-e';
import { mountUpload } from './upload-view.js?v=2026.12.27-e';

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
      <p>오른쪽 위 <b><i class="fa-solid fa-gear" aria-hidden="true"></i> 연결하기</b>에 GitHub 토큰을 넣으면 보관한 로그가 보여요.</p>
      <p class="hint">공유받은 로그라면 받은 링크로 바로 열 수 있어요.</p>
    </section>`;
} else {
  app.innerHTML = `
    <section class="card list-head">
      <div class="row between">
        <h2>보관한 로그 <small class="meta" id="count"></small></h2>
        <button class="btn primary" id="btn-upload"><i class="fa-solid fa-plus" aria-hidden="true"></i> 로그 올리기</button>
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
// 'A, B · C'에서 이름 하나만 바꾸기 (구분 기호·띄어쓰기는 그대로, 같은 이름이 둘이 되면 하나로)
function replaceName(s, from, to) {
  const parts = String(s || '').split(/(\s*[,、·/]\s*)/);
  const seen = new Set();
  const out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const n = parts[i].trim() === from ? to : parts[i].trim();
    if (!n || seen.has(n)) continue;
    seen.add(n);
    if (out.length) out.push(parts[i - 1] ?? ', ');
    out.push(n);
  }
  return out.join('');
}
const byEnd = (dir) => (x, y) => {
  // 엔딩 날짜가 없는 로그는 맨 뒤에 (그중에서는 시작 날짜 순)
  if (!x.endDate !== !y.endDate) return x.endDate ? -1 : 1;
  return (x.endDate || x.startDate || '').localeCompare(y.endDate || y.startDate || '') * dir;
};

// 룰 이름 글씨색 = 목록 필터에서 정한 그 룰의 색
let ruleColorOf = () => '';
// 상태 태그 색 = 목록 필터에서 정한 그 상태의 색
let statusColorOf = () => '';
const statusHtml = (e) => statusBadge(e.status, statusColorOf(e));
// 카드에 룰 색을 넘겨서 상태 뱃지·GM/PL 글씨도 같은 색으로
const ruleAttr = (e) => (e.campaign ? ` ruled" style="--rule-c:${ruleColorOf(e)}"` : '"');
const ruleHtml = (e) => (e.campaign ? `<div class="card-rule" style="color:${ruleColorOf(e)}">${esc(e.campaign)}</div>` : '');
// 대표 이미지 출처: 적었을 때만 왼쪽 아래에 "© 출처 All rights reserved."
const creditHtml = (e) => (e.cover && e.coverCredit?.trim() ? `<span class="cover-credit">© ${esc(e.coverCredit.trim())} All rights reserved.</span>` : '');
const coverHtml = (e) => (e.cover ? `<img ${imgSrcAttrs(e.cover)} alt="" loading="lazy">${creditHtml(e)}` : `<div class="no-cover">${esc((e.title || '?').slice(0, 1))}</div>`);

function posterCard(e) {
  const href = `read.html?id=${encodeURIComponent(e.id)}`;
  return `
    <article class="poster${e.coverShape === 'landscape' ? ' land' : ''}${ruleAttr(e)}>
      <a class="poster-img" href="${href}">
        ${coverHtml(e)}
        ${e.status ? `<div class="poster-status">${statusHtml(e)}</div>` : ''}
      </a>
      <div class="poster-body">
        ${ruleHtml(e)}
        <a class="card-title" href="${href}">${esc(e.title)}</a>
        ${e.subtitle ? `<div class="subtitle">${esc(e.subtitle)}</div>` : ''}
        <dl class="card-info">
          ${e.gm ? `<dt>GM</dt><dd>${esc(e.gm)}</dd>` : ''}
          ${e.pl ? `<dt>PL</dt><dd>${esc(e.pl)}</dd>` : ''}
        </dl>
        ${dateRange(e.startDate, e.endDate) ? `<div class="poster-dates"><i class="fa-solid fa-calendar" aria-hidden="true"></i> ${esc(dateRange(e.startDate, e.endDate))}</div>` : ''}
        <div class="card-foot">
          <span class="meta">${esc(e.sourceLabel || '')}${e.shared ? ' · 공유 중' : ''}</span>
          <a class="btn small" href="edit.html?id=${encodeURIComponent(e.id)}">편집</a>
        </div>
      </div>
    </article>`;
}

function ticketCard(e) {
  const href = `read.html?id=${encodeURIComponent(e.id)}`;
  const dr = dateRange(e.startDate, e.endDate);
  // 점선 왼쪽: 가로로 긴 대표 이미지 / 오른쪽: 룰 → 제목 → 부제목 → GM → PL, 맨 아래 날짜
  return `
    <article class="ticket${ruleAttr(e)}>
      <a class="ticket-img" href="${href}">
        ${coverHtml(e)}
        ${e.status ? `<div class="ticket-status">${statusHtml(e)}</div>` : ''}
      </a>
      <div class="ticket-info">
        ${ruleHtml(e)}
        <a class="card-title" href="${href}">${esc(e.title)}</a>
        ${e.subtitle ? `<div class="subtitle">${esc(e.subtitle)}</div>` : ''}
        <dl class="card-info">
${e.gm ? `<dt>GM</dt><dd>${esc(e.gm)}</dd>` : ''}
          ${e.pl ? `<dt>PL</dt><dd>${esc(e.pl)}</dd>` : ''}
        </dl>
        <div class="ticket-foot">
          <span class="ticket-dates">${dr ? `<i class="fa-solid fa-calendar" aria-hidden="true"></i> ${esc(dr)}` : '<span class="meta">날짜 없음</span>'}</span>
          <a class="btn small" href="edit.html?id=${encodeURIComponent(e.id)}">편집</a>
        </div>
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
  let settings = {};
  try { settings = (await loadSettings()) || {}; } catch { settings = {}; }
  // 필터 안에서 고친 옵션 순서·색은 보관함(settings.json)에 저장 → 다른 기기에서도 같게
  let saveTimer = null;
  const saveMeta = (meta) => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        const fresh = (await loadSettings()) || {};
        fresh.filterMeta = { ...(fresh.filterMeta || {}), list: meta };
        await saveSettings(fresh);
      } catch (err) { toast(`필터 순서·색을 저장하지 못했어요: ${err.message}`, true); }
    }, 1200);
  };
  // 필터의 옵션 이름 바꾸기: 그 값을 쓰는 모든 로그(목록·로그 파일·공유본)에 반영
  async function renameEverywhere(label, match, apply, from, to) {
    const hits = (await loadIndex()).filter((e) => match(e, from));
    if (!hits.length) return;
    toast(`${label} '${from}' → '${to}' 바꾸는 중… (로그 ${hits.length}개)`);
    try {
      const logs = [];
      for (const e of hits) { const log = await loadLog(e.id); apply(log, from, to); logs.push(log); }
      for (const log of logs) if (log.share) await publishShare(log);
      await saveLogs(logs, `${label} 이름 바꾸기: ${from} → ${to}`);
      list = await loadIndex();
      tools.setItems(list);
      toast(`로그 ${hits.length}개의 ${label} '${from}'을(를) '${to}'(으)로 바꿨어요.`);
    } catch (err) {
      toast(`이름을 바꾸지 못했어요: ${err.message}`, true);
      throw err;
    }
  }
  const renameRule = (from, to) => renameEverywhere('룰', (e, v) => e.campaign === v, (log) => { log.campaign = to; }, from, to);
  const renamePerson = (key, label) => (from, to) => renameEverywhere(label, (e, v) => splitNames(e[key]).includes(v), (log) => { log[key] = replaceName(log[key], from, to); }, from, to);
  const tools = createListTools($('#tools'), {
    key: 'list',
    meta: settings.filterMeta?.list || {},
    onMetaChange: saveMeta,
    searchPlaceholder: '제목·GM·PL 검색',
    extra: `<div class="seg-btns" id="view"><button data-v="poster"><i class="fa-solid fa-image" aria-hidden="true"></i> 포스터형</button><button data-v="ticket"><i class="fa-solid fa-ticket" aria-hidden="true"></i> 티켓형</button></div>`,
    search: (e) => [e.title, e.subtitle, e.campaign, e.gm, e.pl].join(' '),
    fields: [
      { key: 'campaign', label: '룰', icon: '<i class="fa-solid fa-folder" aria-hidden="true"></i>', values: (e) => [e.campaign], rename: renameRule },
      { key: 'status', label: '상태', icon: '<i class="fa-solid fa-circle-half-stroke" aria-hidden="true"></i>', values: (e) => [e.status], name: (v) => STATUSES[v] || v, color: (v) => STATUS_COLOR[v] ?? 0, order: Object.keys(STATUSES) },
      { key: 'gm', label: 'GM', icon: '<i class="fa-solid fa-dice" aria-hidden="true"></i>', values: (e) => splitNames(e.gm), rename: renamePerson('gm', 'GM') },
      { key: 'pl', label: 'PL', icon: '<i class="fa-solid fa-users" aria-hidden="true"></i>', values: (e) => splitNames(e.pl), rename: renamePerson('pl', 'PL') },
      { key: 'year', label: '연도', icon: '<i class="fa-solid fa-calendar" aria-hidden="true"></i>', values: (e) => [(e.endDate || e.startDate || '').slice(0, 4)], name: (v) => `${v}년` },
      { key: 'source', label: '출처', icon: '<i class="fa-solid fa-box-archive" aria-hidden="true"></i>', values: (e) => [e.sourceLabel] },
      { key: 'shared', label: '공유', icon: '<i class="fa-solid fa-link" aria-hidden="true"></i>', values: (e) => [e.shared ? 'y' : 'n'], name: (v) => (v === 'y' ? '공유 중' : '공유 안 함'), color: (v) => (v === 'y' ? 5 : 0), order: ['y', 'n'] },
    ],
    sorts: [
      { value: 'added', label: '올린 순서 (최근 먼저)', fn: (x, y) => (y.createdAt || '').localeCompare(x.createdAt || '') },
      { value: 'end-desc', label: '엔딩 날짜 (최근 먼저)', fn: byEnd(-1) },
      { value: 'end-asc', label: '엔딩 날짜 (오래된 먼저)', fn: byEnd(1) },
      { value: 'title', label: '제목 가나다순', fn: (x, y) => (x.title || '').localeCompare(y.title || '', 'ko', { numeric: true }) },
      { value: 'updated', label: '최근 고친 순', fn: (x, y) => (y.updatedAt || '').localeCompare(x.updatedAt || '') },
    ],
    layout: { max: 8 },
    onChange: () => draw(),
  });
  tools.setItems(list);
  ruleColorOf = (e) => { const c = tools.optionColor('campaign', e.campaign); return RULE_COLORS[Number.isInteger(c) ? c : 0]; };
  statusColorOf = (e) => { const c = tools.optionColor('status', e.status); return RULE_COLORS[Number.isInteger(c) ? c : (STATUS_COLOR[e.status] ?? 0)]; };

  function draw() {
    app.querySelectorAll('#view button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
    tools.setLayoutKey(view);
    const shown = tools.apply();
    $('#count').textContent = shown.length === list.length ? `${list.length}개` : `${shown.length} / ${list.length}개`;
    const box = $('#cards');
    box.className = `cards view-${view}`;
    tools.applyLayout(box);
    box.innerHTML = shown.length ? shown.map(view === 'ticket' ? ticketCard : posterCard).join('')
      : `<p class="hint">${list.length ? '조건에 맞는 로그가 없어요.' : '아직 보관한 로그가 없어요. <b><i class="fa-solid fa-plus" aria-hidden="true"></i> 로그 올리기</b>로 시작해 보세요.'}</p>`;
    resolvePrivateImages(box);
    markOneCol();
  }
  // 한 줄에 카드가 하나뿐이면 가로형 포스터도 한 칸만
  const markOneCol = () => {
    const box = $('#cards');
    if (view !== 'poster') return box.classList.remove('one-col');
    box.classList.add('one-col');   // 재는 동안은 한 칸씩 (두 칸짜리가 칸을 늘리지 않게)
    box.classList.toggle('one-col', getComputedStyle(box).gridTemplateColumns.split(' ').length < 2);
  };
  window.addEventListener('resize', markOneCol);
  $('#view').addEventListener('click', (e) => {
    const v = e.target.closest('[data-v]')?.dataset.v;
    if (!v) return;
    view = v;
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* 무시 */ }
    draw();
  });
  draw();
}
