// 공통 화면: 머리글, 테마, 토큰 설정, 알림, 진행 표시
import { CONFIG } from '../../config.js?v=2026.12.27-e';
import { getToken, setToken, checkRepos } from './github.js?v=2026.12.27-e';
import { esc } from '../parsers/common.js?v=2026.12.27-e';
import { MISSING_SRC } from './private-images.js?v=2026.12.27-e';

export const $ = (sel, root = document) => root.querySelector(sel);

// 사이트 버전: 고친 파일이 제대로 올라갔는지 확인할 때 (머리글 오른쪽 끝에 보여요)
export const APP_VERSION = '2026.12.27-e';
const THEME_KEY = 'trpg-log:theme';

export function getTheme() {
  try { return localStorage.getItem(THEME_KEY) || CONFIG.DEFAULT_THEME; } catch { return CONFIG.DEFAULT_THEME; }
}
function setTheme(t) {
  try { localStorage.setItem(THEME_KEY, t); } catch { /* 무시 */ }
  document.documentElement.dataset.theme = t;
  window.dispatchEvent(new CustomEvent('themechange', { detail: t }));
}

// minimal: 공유 링크로 연 사람에게는 메뉴를 숨긴다.
export function setupPage(active, { minimal = false } = {}) {
  document.documentElement.dataset.theme = getTheme();
  const links = [['index.html', '로그', 'list'], ['images.html', '이미지', 'images']];
  const header = document.createElement('header');
  header.className = 'site-header';
  header.dataset.page = active;
  header.innerHTML = `
    <a class="site-title" href="${minimal ? '#' : 'index.html'}">${esc(CONFIG.SITE_TITLE)}</a>
    ${minimal ? '' : `<nav class="site-nav">${links.map(([h, l, k]) => `<a href="${h}"${k === active ? ' class="active"' : ''}>${l}</a>`).join('')}</nav>`}
    <div class="header-actions">
      <button class="btn ghost" id="btn-theme"></button>
      ${minimal ? '' : '<button class="btn ghost" id="btn-settings"></button>'}
      <span class="app-ver" title="사이트 버전">v${APP_VERSION}</span>
    </div>`;
  document.body.prepend(header);
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="dlg-settings" class="dialog">
      <h3>GitHub 연결</h3>
      <p class="hint">저장소 3개에 Contents 읽기/쓰기 권한이 있는 토큰을 넣어 주세요. 토큰은 이 브라우저에만 저장돼요.</p>
      <input type="password" id="token-input" placeholder="github_pat_...">
      <div class="row">
        <button id="btn-token-save" class="btn primary">저장</button>
        <button id="btn-token-check" class="btn">연결 확인</button>
        <button id="btn-token-clear" class="btn">지우기</button>
        <form method="dialog"><button class="btn ghost">닫기</button></form>
      </div>
      <ul id="check-results" class="check-results"></ul>
    </dialog>
    <div id="busy" class="busy" hidden><div class="busy-box"><div class="spinner"></div><div id="busy-label">처리 중…</div></div></div>`);

  const themeBtn = $('#btn-theme');
  const themeLabel = () => { const dark = getTheme() === 'dark';
    // 모바일에서는 글씨(btn-label)를 숨기고 아이콘만
    themeBtn.innerHTML = dark ? '<i class="fa-solid fa-sun" aria-hidden="true"></i><span class="btn-label"> 밝게</span>' : '<i class="fa-solid fa-moon" aria-hidden="true"></i><span class="btn-label"> 어둡게</span>';
    themeBtn.title = dark ? '밝게' : '어둡게';
    themeBtn.setAttribute('aria-label', themeBtn.title); };
  themeLabel();
  themeBtn.addEventListener('click', () => { setTheme(getTheme() === 'dark' ? 'light' : 'dark'); themeLabel(); });

  // 불러오지 못한 이미지는 깨진 아이콘 대신 "이미지 없음"으로
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName !== 'IMG' || img.dataset.failed || img.src.startsWith('data:')) return;
    img.dataset.failed = '1';
    // 대사 옆 스탠딩은 "이미지 없음" 대신 자리만 남기고 안 보이게
    if (img.classList.contains('msg-avatar')) { img.classList.add('gone'); return; }
    img.title = `불러오지 못한 이미지: ${img.src}`;
    img.src = MISSING_SRC;
  }, true);
  if (minimal) return;

  const btn = $('#btn-settings');
  const refresh = () => { const label = getToken() ? '연결됨' : '연결하기';
    btn.innerHTML = `<i class="fa-solid fa-gear" aria-hidden="true"></i><span class="btn-label"> ${label}</span>`;
    btn.title = `GitHub ${label}`;
    btn.setAttribute('aria-label', btn.title); };
  refresh();
  btn.addEventListener('click', () => { $('#token-input').value = getToken(); $('#dlg-settings').showModal(); });
  $('#btn-token-save').addEventListener('click', () => { setToken($('#token-input').value); refresh(); toast('저장했어요. 새로고침하면 반영돼요.'); });
  $('#btn-token-clear').addEventListener('click', () => { setToken(''); $('#token-input').value = ''; refresh(); toast('토큰을 지웠어요.'); });
  $('#btn-token-check').addEventListener('click', async () => {
    if ($('#token-input').value.trim() !== getToken()) { setToken($('#token-input').value); refresh(); }
    const ul = $('#check-results');
    ul.innerHTML = '<li>확인 중…</li>';
    const results = await checkRepos();
    ul.innerHTML = results.map((r) => `<li class="${r.ok ? 'ok' : 'bad'}">${r.ok ? '<i class="fa-solid fa-circle-check" aria-hidden="true"></i>' : '<i class="fa-solid fa-circle-xmark" aria-hidden="true"></i>'} ${esc(r.label)} (${esc(r.repo)}): ${esc(r.note)}</li>`).join('');
  });
}

export function toast(msg, isError = false) {
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), isError ? 7000 : 2500);
}

// 오래 걸리는 작업 중 화면 잠금 + 진행 메시지. 실패하면 알림을 띄우고 undefined 반환.
export async function busy(task) {
  const overlay = $('#busy');
  const label = $('#busy-label');
  overlay.hidden = false;
  try {
    return await task((msg) => { label.textContent = msg; });
  } catch (e) {
    console.error(e);
    toast(e.message || String(e), true);
    return undefined;
  } finally {
    overlay.hidden = true;
    label.textContent = '처리 중…';
  }
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('복사했어요.'); }
  catch { prompt('아래 내용을 복사해 주세요.', text); }
}

export function downloadFile(name, content, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const params = new URLSearchParams(location.search);

// 지금 화면 위에 큰 창을 띄운다 (로그 올리기·이미지 올리기). Esc나 ✕로 닫는다.
export function openSheet(title, { onClose } = {}) {
  document.querySelector('.sheet-overlay')?.remove();
  const ov = document.createElement('div');
  ov.className = 'sheet-overlay';
  ov.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-head"><h2>${esc(title)}</h2><button type="button" class="btn ghost sheet-close" title="닫기 (Esc)"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
      <div class="sheet-body"></div>
    </div>`;
  document.body.appendChild(ov);
  document.documentElement.classList.add('sheet-open');
  const close = () => {
    ov.remove();
    document.documentElement.classList.remove('sheet-open');
    document.removeEventListener('keydown', key);
    onClose?.();
  };
  const key = (e) => {
    if (e.key !== 'Escape' || document.querySelector('.cp-pop, .lt-pop') || !$('#busy').hidden) return;
    close();
  };
  document.addEventListener('keydown', key);
  ov.querySelector('.sheet-close').addEventListener('click', close);
  return { body: ov.querySelector('.sheet-body'), close };
}
