// 이미지: 올린 이미지 전부 보기 + "이미지 올리기" 창 (imgBB 대신 쓰는 곳)
//   공개 이미지 = 공개 이미지 저장소의 images/ (CDN 주소로 어디든 붙여 넣기)
//   비공개 이미지 = 비공개 데이터 저장소의 images/ (로그 안에서만 보임)
import { CONFIG } from '../../config.js?v=2026.12.18-f';
import { getToken, listFiles, cdnUrl, REPO, readJSON, commitFiles, readBytes, isPublicImageUrl } from '../core/github.js?v=2026.12.18-f';
import { loadIndex, loadLog, saveLog } from '../core/store.js?v=2026.12.18-f';
import { uploadFiles, PRIVATE_PREFIX, collectImageRefs, remapRef } from '../core/images.js?v=2026.12.18-f';
import { esc, imgSrcAttrs } from '../core/render.js?v=2026.12.18-f';
import { resolvePrivateImages } from '../core/private-images.js?v=2026.12.18-f';
import { createListTools } from '../core/listtools.js?v=2026.12.18-f';
import { $, setupPage, toast, busy, copyText, openSheet } from '../core/ui.js?v=2026.12.18-f';

setupPage('images');
document.title = `이미지 · ${CONFIG.SITE_TITLE}`;
const app = $('#app');
app.classList.add('wide');

const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(b / 1024))}KB`);
const sizeBand = (b) => (b < 200 * 1024 ? 's' : b < 1024 * 1024 ? 'm' : 'l');
const SIZE_NAMES = { s: '작음 (200KB 미만)', m: '보통 (200KB~1MB)', l: '큼 (1MB 이상)' };
const extOf = (p) => p.split('.').pop().toLowerCase().replace('jpeg', 'jpg');

let images = [];
let tools;
// 이미지 그룹: 비공개 데이터 저장소의 image-groups.json
//   { groups: [{ id, name, color }], assign: { "pub:images/..." | "priv:images/...": [그룹 id] } }
const GROUPS_PATH = 'image-groups.json';
let groups = { groups: [], assign: {} };
let activeGroup = '';          // '' = 전체, '__none__' = 그룹 없음
let selecting = false;
const picked = new Set();      // 고른 이미지 key
const keyOf = (im) => `${im.privacy === 'public' ? 'pub' : 'priv'}:${im.path}`;
const groupsOf = (im) => groups.assign[keyOf(im)] || [];

if (!getToken()) {
  app.innerHTML = `
    <section class="card">
      <h2>보관함에 연결해 주세요</h2>
      <p>오른쪽 위 <b><i class="fa-solid fa-gear" aria-hidden="true"></i> 연결하기</b>에 GitHub 토큰을 넣으면 올린 이미지가 보여요.</p>
    </section>`;
} else {
  app.innerHTML = `
    <section class="card list-head">
      <div class="row between">
        <h2>이미지 <small class="meta" id="count"></small></h2>
        <button class="btn primary" id="btn-upload"><i class="fa-solid fa-plus" aria-hidden="true"></i> 이미지 올리기</button>
      </div>
      <p class="hint"><i class="fa-solid fa-lock-open" aria-hidden="true"></i> 공개 이미지는 주소를 복사해 티스토리 등 어디에나 붙여 넣을 수 있어요. <i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개 이미지는 이 보관함의 로그 안에서만 보여요.</p>
      <div class="group-tabs" id="group-tabs"></div>
      <div id="tools"></div>
      <div class="sel-bar" id="sel-bar" hidden></div>
    </section>
    <div id="cards" class="cards view-images"><p class="hint">불러오는 중…</p></div>`;
  tools = createListTools($('#tools'), {
    key: 'images',
    searchPlaceholder: '파일 이름 검색',
    search: (im) => `${im.path} ${groupsOf(im).map((g) => groups.groups.find((x) => x.id === g)?.name || '').join(' ')}`,
    extra: '<button type="button" class="btn small" id="btn-select"><i class="fa-solid fa-square-check" aria-hidden="true"></i> 여러 장 고르기</button>',
    fields: [
      { key: 'privacy', label: '공개 범위', icon: '<i class="fa-solid fa-lock" aria-hidden="true"></i>', values: (im) => [im.privacy], name: (v) => (v === 'public' ? '공개' : '비공개'), color: (v) => (v === 'public' ? 4 : 0), order: ['public', 'private'] },
      { key: 'ext', label: '형식', icon: '<i class="fa-solid fa-image" aria-hidden="true"></i>', values: (im) => [im.ext], name: (v) => v.toUpperCase() },
      { key: 'size', label: '파일 크기', icon: '<i class="fa-solid fa-box" aria-hidden="true"></i>', values: (im) => [sizeBand(im.size)], name: (v) => SIZE_NAMES[v], color: (v) => ({ s: 4, m: 3, l: 8 })[v], order: ['s', 'm', 'l'] },
    ],
    sorts: [
      { value: 'name', label: '이름순' },
      { value: 'big', label: '큰 파일 먼저', fn: (a, b) => b.size - a.size },
      { value: 'small', label: '작은 파일 먼저', fn: (a, b) => a.size - b.size },
      { value: 'privacy', label: '공개 먼저', fn: (a, b) => a.privacy.localeCompare(b.privacy) * -1 || a.path.localeCompare(b.path) },
    ],
    layout: { max: 10 },
    onChange: () => draw(),
  });
  $('#btn-upload').addEventListener('click', openUpload);
  $('#btn-select').addEventListener('click', () => { selecting = !selecting; picked.clear(); draw(); });
  load();
}

async function load() {
  try {
    groups = (await readJSON(REPO.data, GROUPS_PATH, null).catch(() => null)) || { groups: [], assign: {} };
    groups.groups ||= []; groups.assign ||= {};
    const [pub, priv] = await Promise.all([
      listFiles(REPO.images, 'images/').catch((e) => { toast(`공개 이미지 저장소: ${e.message}`, true); return null; }),
      listFiles(REPO.data, 'images/').catch((e) => { toast(`비공개 이미지: ${e.message}`, true); return null; }),
    ]);
    images = [];
    const isImg = (p) => /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i.test(p);
    for (const e of pub?.entries || []) {
      if (!isImg(e.path)) continue;
      const url = cdnUrl(REPO.images, e.path, pub.commitSha);
      images.push({ path: e.path, size: e.size || 0, privacy: 'public', ext: extOf(e.path), ref: url, url });
    }
    for (const e of priv?.entries || []) {
      if (!isImg(e.path)) continue;
      images.push({ path: e.path, size: e.size || 0, privacy: 'private', ext: extOf(e.path), ref: PRIVATE_PREFIX + e.path });
    }
    images.sort((a, b) => a.path.localeCompare(b.path));
  } catch (e) {
    $('#cards').innerHTML = `<p class="hint">이미지를 불러오지 못했어요: ${esc(e.message)}</p>`;
    return;
  }
  tools.setItems(images);
  draw();
}

function cardHtml(im, i) {
  const name = im.path.split('/').pop();
  const gs = groupsOf(im).map((g) => groups.groups.find((x) => x.id === g)).filter(Boolean);
  const on = picked.has(keyOf(im));
  return `
    <article class="img-card${on ? ' picked' : ''}" data-i="${i}">
      <button type="button" class="img-thumb" data-a="${selecting ? 'pick' : 'view'}" title="${selecting ? '고르기' : '크게 보기'}">
        <img ${imgSrcAttrs(im.ref)} alt="" loading="lazy">
        <span class="img-badge ${im.privacy}">${im.privacy === 'public' ? '<i class="fa-solid fa-lock-open" aria-hidden="true"></i> 공개' : '<i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개'}</span>
        ${selecting ? `<span class="img-check">${on ? '<i class="fa-solid fa-check" aria-hidden="true"></i>' : ''}</span>` : ''}
      </button>
      <div class="img-body">
        <div class="img-name" title="${esc(im.path)}">${esc(name)}</div>
        <div class="meta">${esc(im.ext.toUpperCase())} · ${fmtSize(im.size)}</div>
        ${gs.length ? `<div class="img-groups">${gs.map((g) => `<span class="lt-tag t${g.color ?? 0}">${esc(g.name)}</span>`).join('')}</div>` : ''}
        <div class="img-actions">
          ${im.privacy === 'public'
            ? '<button type="button" class="btn small" data-a="url">주소 복사</button><button type="button" class="btn small ghost" data-a="tag" title="&lt;img&gt; 태그 복사">&lt;img&gt;</button>'
            : '<button type="button" class="btn small" data-a="view">크게 보기</button>'}
          <button type="button" class="btn small ghost" data-a="group" title="그룹 정하기"><i class="fa-solid fa-tag" aria-hidden="true"></i></button>
          <button type="button" class="btn small ghost" data-a="move" title="${im.privacy === 'public' ? '비공개로 바꾸기' : '공개로 바꾸기'}">${im.privacy === 'public' ? '<i class="fa-solid fa-lock" aria-hidden="true"></i>' : '<i class="fa-solid fa-lock-open" aria-hidden="true"></i>'}</button>
          <button type="button" class="btn small danger" data-a="delete" title="저장소에서 지우기"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>
        </div>
      </div>
    </article>`;
}

const liveGroups = (im) => groupsOf(im).filter((g) => groups.groups.some((x) => x.id === g));
function inGroup(im) {
  if (!activeGroup) return true;
  return activeGroup === '__none__' ? !liveGroups(im).length : liveGroups(im).includes(activeGroup);
}

function drawGroupTabs() {
  const count = (fn) => images.filter(fn).length;
  const g = groups.groups.find((x) => x.id === activeGroup);
  $('#group-tabs').innerHTML = `
    <button type="button" class="gtab${activeGroup === '' ? ' on' : ''}" data-g="">전체 <small>${images.length}</small></button>
    ${groups.groups.map((x) => `<button type="button" class="gtab${activeGroup === x.id ? ' on' : ''}" data-g="${esc(x.id)}">
      <span class="lt-dot t${x.color ?? 0}"></span>${esc(x.name)} <small>${count((im) => liveGroups(im).includes(x.id))}</small></button>`).join('')}
    <button type="button" class="gtab${activeGroup === '__none__' ? ' on' : ''}" data-g="__none__">그룹 없음 <small>${count((im) => !liveGroups(im).length)}</small></button>
    <button type="button" class="gtab add" data-gact="new"><i class="fa-solid fa-plus" aria-hidden="true"></i> 새 그룹</button>
    ${g ? '<span class="gtab-tools"><button type="button" class="btn small ghost" data-gact="left" title="그룹을 왼쪽으로"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><button type="button" class="btn small ghost" data-gact="right" title="그룹을 오른쪽으로"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button><button type="button" class="btn small ghost" data-gact="rename"><i class="fa-solid fa-pen" aria-hidden="true"></i> 이름</button><button type="button" class="btn small ghost" data-gact="color"><i class="fa-solid fa-palette" aria-hidden="true"></i> 색</button><button type="button" class="btn small ghost danger" data-gact="remove">그룹 삭제</button></span>' : ''}`;
}

let shown = [];
function draw() {
  tools.setLayoutKey('images');
  drawGroupTabs();
  const inTab = images.filter(inGroup);
  shown = tools.apply(inTab);
  $('#count').textContent = shown.length === images.length ? `${images.length}개` : `${shown.length} / ${images.length}개`;
  $('#btn-select').classList.toggle('on', selecting);
  const bar = $('#sel-bar');
  bar.hidden = !selecting;
  if (selecting) {
    bar.innerHTML = `<b>${picked.size}장 고름</b>
      <button type="button" class="btn small" data-s="all">보이는 것 모두</button>
      <button type="button" class="btn small" data-s="none">고른 것 해제</button>
      <span class="sel-sp"></span>
      <button type="button" class="btn small" data-s="group"${picked.size ? '' : ' disabled'}><i class="fa-solid fa-tag" aria-hidden="true"></i> 그룹 정하기</button>
      ${activeGroup && activeGroup !== '__none__' ? `<button type="button" class="btn small" data-s="ungroup"${picked.size ? '' : ' disabled'}>이 그룹에서 빼기</button>` : ''}
      <button type="button" class="btn small" data-s="to-private"${picked.size ? '' : ' disabled'}><i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개로</button>
      <button type="button" class="btn small" data-s="to-public"${picked.size ? '' : ' disabled'}><i class="fa-solid fa-lock-open" aria-hidden="true"></i> 공개로</button>
      <button type="button" class="btn small danger" data-s="delete"${picked.size ? '' : ' disabled'}><i class="fa-solid fa-trash-can" aria-hidden="true"></i> 삭제</button>
      <button type="button" class="btn small ghost" data-s="done">끝내기</button>`;
  }
  const box = $('#cards');
  tools.applyLayout(box);
  box.innerHTML = shown.length ? shown.map(cardHtml).join('')
    : `<p class="hint">${images.length ? (inTab.length ? '조건에 맞는 이미지가 없어요.' : '이 그룹에는 아직 이미지가 없어요. 이미지의 <i class="fa-solid fa-tag" aria-hidden="true"></i> 버튼으로 넣어 보세요.') : '아직 올린 이미지가 없어요. <b><i class="fa-solid fa-plus" aria-hidden="true"></i> 이미지 올리기</b>로 시작해 보세요.'}</p>`;
  resolvePrivateImages(box);
}

// ---------- 그룹 저장 ----------
async function saveGroups(msg = '이미지 그룹 저장') {
  // 지워진 그룹·이미지의 흔적은 정리
  const ids = new Set(groups.groups.map((g) => g.id));
  const alive = new Set(images.map(keyOf));
  for (const [k, v] of Object.entries(groups.assign)) {
    const keep = v.filter((g) => ids.has(g));
    if (!keep.length || !alive.has(k)) delete groups.assign[k]; else groups.assign[k] = keep;
  }
  try {
    await commitFiles(REPO.data, [{ path: GROUPS_PATH, content: JSON.stringify(groups, null, 2) }], msg);
  } catch (e) { toast(`그룹을 저장하지 못했어요: ${e.message}`, true); }
}
const newGroupId = () => `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
function addGroup() {
  const name = prompt('새 그룹 이름')?.trim();
  if (!name) return null;
  const g = { id: newGroupId(), name, color: groups.groups.length % 9 };
  groups.groups.push(g);
  return g;
}

// 이미지 한 장·여러 장의 그룹을 정하는 작은 창
function groupDialog(list, anchor) {
  document.querySelector('.lt-pop')?.dispatchEvent(new Event('lt-close'));
  const pop = document.createElement('div');
  pop.className = 'lt-pop group-pop';
  const state = (g) => {
    const n = list.filter((im) => groupsOf(im).includes(g.id)).length;
    return n === 0 ? '' : n === list.length ? 'all' : 'some';
  };
  const render = () => {
    pop.innerHTML = `<div class="lt-pop-title">${list.length > 1 ? `${list.length}장의 ` : ''}그룹</div>
      <div class="lt-opts">${groups.groups.length ? groups.groups.map((g) => `<label class="lt-opt"><input type="checkbox" data-g="${esc(g.id)}"${state(g) === 'all' ? ' checked' : ''}>
        <span class="lt-tag t${g.color ?? 0}">${esc(g.name)}</span></label>`).join('') : '<p class="hint">아직 그룹이 없어요.</p>'}</div>
      <div class="lt-pop-foot"><button type="button" class="btn small" data-new><i class="fa-solid fa-plus" aria-hidden="true"></i> 새 그룹</button><button type="button" class="btn small primary" data-ok>닫기</button></div>`;
    pop.querySelectorAll('[data-g]').forEach((c) => { if (state(groups.groups.find((g) => g.id === c.dataset.g)) === 'some') c.indeterminate = true; });
  };
  render();
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.left))}px`;
  pop.style.top = `${r.bottom + pop.offsetHeight + 8 < window.innerHeight ? r.bottom + 6 : Math.max(8, r.top - pop.offsetHeight - 6)}px`;
  let changed = false;
  const outside = (e) => { if (!pop.contains(e.target)) close(); };
  function close() {
    pop.remove();
    document.removeEventListener('pointerdown', outside, true);
    if (changed) { saveGroups(); picked.clear(); draw(); }
  }
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  pop.addEventListener('lt-close', close);
  pop.addEventListener('change', (e) => {
    const g = e.target.dataset.g;
    if (!g) return;
    for (const im of list) {
      const cur = new Set(groupsOf(im));
      if (e.target.checked) cur.add(g); else cur.delete(g);
      groups.assign[keyOf(im)] = [...cur];
    }
    changed = true;
  });
  pop.addEventListener('click', (e) => {
    if (e.target.closest('[data-new]')) {
      const g = addGroup();
      if (g) { for (const im of list) groups.assign[keyOf(im)] = [...new Set([...groupsOf(im), g.id])]; changed = true; render(); }
    }
    if (e.target.closest('[data-ok]')) close();
  });
}

// ---------- 저장소에서 지우기 ----------
async function deleteImages(list) {
  if (!list.length) return;
  const pub = list.filter((im) => im.privacy === 'public');
  const msg = `${list.length === 1 ? '이 이미지를' : `이미지 ${list.length}장을`} 저장소에서 지울까요?\n\n`
    + '• 이 이미지를 쓰는 로그·글에서는 더 이상 보이지 않아요.\n'
    + (pub.length ? '• 공개 이미지는 CDN에 남은 사본이 한동안(최대 며칠) 보일 수 있고, 공개 저장소의 기록(커밋 내역)에는 남아요.\n' : '')
    + '• 지운 뒤에는 되돌릴 수 없어요.';
  if (!confirm(msg)) return;
  const ok = await busy(async (p) => {
    const byRepo = [[REPO.images, pub], [REPO.data, list.filter((im) => im.privacy === 'private')]];
    for (const [repo, items] of byRepo) {
      if (!items.length) continue;
      p(`${repo === REPO.images ? '공개' : '비공개'} 이미지 ${items.length}장 지우는 중…`);
      await commitFiles(repo, items.map((im) => ({ path: im.path, delete: true })), `이미지 ${items.length}장 삭제`);
    }
    return true;
  });
  if (!ok) return;
  const gone = new Set(list.map(keyOf));
  const hadGroups = [...gone].some((k) => groups.assign[k]);
  images = images.filter((im) => !gone.has(keyOf(im)));
  for (const k of gone) picked.delete(k);
  tools.setItems(images);
  if (hadGroups) await saveGroups('지운 이미지를 그룹에서 정리');
  toast(`${list.length}장을 지웠어요.`);
  draw();
}

// ---------- 공개 ↔ 비공개 옮기기 ----------
// 파일을 다른 저장소로 옮기고, 그 이미지를 쓰던 로그의 주소도 모두 바꿔 준다.
async function moveImages(list, to) {
  if (!list.length) return toast(to === 'private' ? '고른 것 중 공개 이미지가 없어요.' : '고른 것 중 비공개 이미지가 없어요.', true);
  const msg = `${list.length === 1 ? '이 이미지를' : `이미지 ${list.length}장을`} ${to === 'private' ? '비공개' : '공개'}로 바꿀까요?\n\n`
    + (to === 'private'
      ? '• 비공개 저장소로 옮겨서, 이 보관함의 로그 안에서만 보여요. 티스토리 등 다른 곳에 붙여 넣은 주소로는 더 이상 보이지 않아요.\n• 공유 링크에서도 빠져요. 공유 중인 로그는 공유 링크를 다시 만들어 주세요.\n• 공개 저장소의 기록(커밋 내역)과 CDN 사본에는 한동안 남을 수 있어요.\n'
      : '• 공개 저장소로 옮겨서, 주소만 있으면 누구나 볼 수 있어요.\n')
    + '• 이 이미지를 쓰는 로그의 주소는 자동으로 바꿔요.';
  if (!confirm(msg)) return;
  const from = to === 'private' ? REPO.images : REPO.data;
  const dest = to === 'private' ? REPO.data : REPO.images;
  const result = await busy(async (p) => {
    const files = [];
    for (const [i, im] of list.entries()) {
      p(`이미지 읽는 중… (${i + 1}/${list.length})`);
      files.push({ path: im.path, content: await readBytes(from, im.path) });
    }
    p('새 저장소에 올리는 중…');
    const sha = await commitFiles(dest, files, `이미지 ${list.length}장을 ${to === 'private' ? '비공개' : '공개'}로`);
    p('원래 저장소에서 지우는 중…');
    await commitFiles(from, list.map((im) => ({ path: im.path, delete: true })), `이미지 ${list.length}장 옮김`);
    // 로그 안의 주소 바꾸기
    const next = new Map(list.map((im) => [im.path, to === 'private' ? PRIVATE_PREFIX + im.path : cdnUrl(REPO.images, im.path, sha)]));
    const pathOf = (ref) => {
      if (to === 'private' && isPublicImageUrl(ref)) {
        try { return decodeURIComponent(ref.replace(/^https:\/\/cdn\.jsdelivr\.net\/gh\/[^/]+\/[^@]+@[^/]+\//, '')); } catch { return null; }
      }
      if (to === 'public' && ref.startsWith(PRIVATE_PREFIX)) return ref.slice(PRIVATE_PREFIX.length);
      return null;
    };
    const index = await loadIndex();
    let fixed = 0;
    for (const [i, entry] of index.entries()) {
      p(`로그의 이미지 주소 바꾸는 중… (${i + 1}/${index.length})`);
      const log = await loadLog(entry.id);
      let changed = false;
      for (const ref of [...collectImageRefs(log).keys(), log.cover].filter(Boolean)) {
        const path = pathOf(ref);
        if (path && next.has(path)) { remapRef(log, ref, next.get(path), to); changed = true; }
      }
      if (changed) { await saveLog(log, '이미지 공개 범위 변경에 맞춰 주소 바꾸기'); fixed++; }
    }
    // 그룹도 따라가게
    for (const im of list) {
      const oldKey = keyOf(im);
      const newKey = `${to === 'private' ? 'priv' : 'pub'}:${im.path}`;
      if (groups.assign[oldKey]) { groups.assign[newKey] = groups.assign[oldKey]; delete groups.assign[oldKey]; }
      im.privacy = to;
      im.ref = next.get(im.path);
      im.url = to === 'public' ? im.ref : undefined;
    }
    return { fixed };
  });
  if (!result) return;
  await saveGroups('옮긴 이미지의 그룹 유지');
  picked.clear();
  tools.setItems(images);
  draw();
  toast(`${list.length}장을 ${to === 'private' ? '비공개' : '공개'}로 바꿨어요.${result.fixed ? ` 로그 ${result.fixed}개의 주소도 바꿨어요.` : ''}`);
}

// 그룹 색 고르기: 필터의 옵션 색 편집과 같은 색 목록
const COLOR_NAMES = ['회색', '갈색', '주황', '노랑', '초록', '파랑', '보라', '분홍', '빨강'];
function openGroupColor(g, anchor) {
  document.querySelector('.lt-pop')?.dispatchEvent(new Event('lt-close'));
  const pop = document.createElement('div');
  pop.className = 'lt-pop group-color-pop';
  pop.innerHTML = `<div class="lt-pop-title">"${esc(g.name)}" 그룹 색</div>
    <div class="lt-palette">${COLOR_NAMES.map((n, k) => `<button type="button" class="lt-dot t${k}${(g.color ?? 0) === k ? ' on' : ''}" data-c="${k}" title="${n}"></button>`).join('')}</div>`;
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.left))}px`;
  pop.style.top = `${r.bottom + 6}px`;
  const outside = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
  const key = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    pop.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', key, true);
  }
  setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', key, true); }, 0);
  pop.addEventListener('lt-close', close);
  pop.addEventListener('click', async (e) => {
    const c = e.target.closest('[data-c]');
    if (!c) return;
    g.color = Number(c.dataset.c);
    close();
    draw();
    await saveGroups('이미지 그룹 색 변경');
  });
}

$('#group-tabs')?.addEventListener('click', async (e) => {
  const tab = e.target.closest('[data-g]');
  if (tab) { activeGroup = tab.dataset.g; picked.clear(); draw(); return; }
  const act = e.target.closest('[data-gact]')?.dataset.gact;
  const g = groups.groups.find((x) => x.id === activeGroup);
  if (act === 'new') { const ng = addGroup(); if (ng) { activeGroup = ng.id; draw(); await saveGroups('이미지 그룹 추가'); } }
  if (act === 'rename' && g) { const n = prompt('그룹 이름', g.name)?.trim(); if (n) { g.name = n; draw(); await saveGroups(); } }
  if ((act === 'left' || act === 'right') && g) {
    const i = groups.groups.indexOf(g);
    const j = act === 'left' ? i - 1 : i + 1;
    if (j < 0 || j >= groups.groups.length) return;
    [groups.groups[i], groups.groups[j]] = [groups.groups[j], groups.groups[i]];
    draw();
    await saveGroups('이미지 그룹 순서 변경');
  }
  if (act === 'color' && g) openGroupColor(g, e.target.closest('[data-gact]'));
  if (act === 'remove' && g && confirm(`"${g.name}" 그룹을 지울까요? (이미지는 지워지지 않아요)`)) {
    groups.groups = groups.groups.filter((x) => x !== g);
    activeGroup = '';
    draw();
    await saveGroups('이미지 그룹 삭제');
  }
});

$('#sel-bar')?.addEventListener('click', (e) => {
  const s = e.target.closest('[data-s]')?.dataset.s;
  if (!s) return;
  const pickedList = () => images.filter((im) => picked.has(keyOf(im)));
  if (s === 'all') shown.forEach((im) => picked.add(keyOf(im)));
  if (s === 'none') picked.clear();
  if (s === 'done') { selecting = false; picked.clear(); }
  if (s === 'group') return groupDialog(pickedList(), e.target);
  if (s === 'ungroup') {
    for (const im of pickedList()) groups.assign[keyOf(im)] = groupsOf(im).filter((x) => x !== activeGroup);
    picked.clear();
    saveGroups();
  }
  if (s === 'delete') return deleteImages(pickedList());
  if (s === 'to-private') return moveImages(pickedList().filter((im) => im.privacy === 'public'), 'private');
  if (s === 'to-public') return moveImages(pickedList().filter((im) => im.privacy === 'private'), 'public');
  draw();
});

$('#cards')?.addEventListener('click', (e) => {
  const a = e.target.closest('[data-a]')?.dataset.a;
  if (!a) return;
  const im = shown[Number(e.target.closest('.img-card').dataset.i)];
  if (a === 'pick') { const k = keyOf(im); if (picked.has(k)) picked.delete(k); else picked.add(k); draw(); return; }
  if (a === 'url') copyText(im.url);
  if (a === 'tag') copyText(`<img src="${im.url}" alt="">`);
  if (a === 'view') openViewer(im);
  if (a === 'group') groupDialog([im], e.target);
  if (a === 'delete') deleteImages([im]);
  if (a === 'move') moveImages([im], im.privacy === 'public' ? 'private' : 'public');
});

function openViewer(im) {
  const { body } = openSheet(im.path.split('/').pop());
  body.innerHTML = `
    <div class="img-viewer">
      <img ${imgSrcAttrs(im.ref)} alt="">
      <div class="img-viewer-info">
        <div class="meta">${im.privacy === 'public' ? '<i class="fa-solid fa-lock-open" aria-hidden="true"></i> 공개' : '<i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개'} · ${esc(im.ext.toUpperCase())} · ${fmtSize(im.size)} · ${esc(im.path)}</div>
        ${im.privacy === 'public' ? `
          <input type="text" readonly value="${esc(im.url)}">
          <div class="row"><button class="btn small" data-a="url">주소 복사</button><button class="btn small" data-a="tag">&lt;img&gt; 태그 복사</button></div>`
        : '<p class="hint">비공개 이미지는 주소를 다른 곳에 붙여 넣어도 보이지 않아요. 로그 편집기에서 로그에 넣어 쓸 수 있어요.</p>'}
      </div>
    </div>`;
  resolvePrivateImages(body);
  body.addEventListener('click', (e) => {
    const a = e.target.dataset.a;
    if (a === 'url') copyText(im.url);
    if (a === 'tag') copyText(`<img src="${im.url}" alt="">`);
  });
}

function openUpload() {
  let uploaded = false;
  const { body } = openSheet('이미지 올리기', { onClose: () => { if (uploaded) load(); } });
  body.innerHTML = `
    <p class="hint">공개로 올리면 빠른 CDN 주소가 생겨 티스토리나 다른 곳에 그대로 붙여 넣을 수 있어요.
      비공개로 올리면 이 보관함의 로그 안에서만 보여요.</p>
    <div class="form">
      <label>이미지 (여러 장 가능) <input type="file" id="up-files" accept="image/*" multiple></label>
      <label>공개 범위 <select id="up-privacy"><option value="public">공개</option><option value="private">비공개</option></select></label>
      <label>그룹 <select id="up-group"><option value="">그룹 없음</option>${groups.groups.map((g) => `<option value="${esc(g.id)}"${g.id === activeGroup ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
      <div class="row end"><button id="btn-up" class="btn primary">올리기</button></div>
    </div>
    <ul id="up-results" class="image-list"></ul>`;
  body.querySelector('#btn-up').addEventListener('click', async () => {
    const files = [...body.querySelector('#up-files').files];
    if (!files.length) return toast('이미지를 골라 주세요.', true);
    const privacy = body.querySelector('#up-privacy').value;
    const results = await busy((p) => uploadFiles(files, privacy, p));
    if (!results) return;
    uploaded = true;
    // 고른 그룹에 넣기
    const gid = body.querySelector('#up-group').value;
    if (gid) {
      for (const r of results) {
        const key = r.ref.startsWith(PRIVATE_PREFIX) ? `priv:${r.ref.slice(PRIVATE_PREFIX.length)}` : `pub:${decodeURIComponent((r.ref.match(/@[^/]+\/(.+)$/) || [])[1] || '')}`;
        groups.assign[key] = [...new Set([...(groups.assign[key] || []), gid])];
      }
      await commitFiles(REPO.data, [{ path: GROUPS_PATH, content: JSON.stringify(groups, null, 2) }], '올린 이미지를 그룹에 넣기').catch((e) => toast(`그룹을 저장하지 못했어요: ${e.message}`, true));
    }
    body.querySelector('#up-files').value = '';
    toast(`${results.length}장 올렸어요. 창을 닫으면 목록에 보여요.`);
    for (const r of results) {
      const pub = !r.ref.startsWith(PRIVATE_PREFIX);
      const li = document.createElement('li');
      li.innerHTML = `
        <img ${imgSrcAttrs(r.ref)} alt="">
        <div class="image-info">
          <div class="meta">${esc(r.name)} · ${pub ? '<i class="fa-solid fa-lock-open" aria-hidden="true"></i> 공개' : '<i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개'}</div>
          ${pub ? `<input type="text" readonly value="${esc(r.ref)}">
          <div class="row">
            <button class="btn small" data-c="url">주소 복사</button>
            <button class="btn small" data-c="tag">&lt;img&gt; 태그 복사</button>
          </div>` : ''}
        </div>`;
      li.querySelector('[data-c=url]')?.addEventListener('click', () => copyText(r.ref));
      li.querySelector('[data-c=tag]')?.addEventListener('click', () => copyText(`<img src="${r.ref}" alt="">`));
      body.querySelector('#up-results').prepend(li);
    }
    resolvePrivateImages(body);
  });
}
