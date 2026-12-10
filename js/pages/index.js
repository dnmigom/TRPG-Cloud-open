// 목록 화면
import { CONFIG } from '../../config.js';
import { getToken } from '../core/github.js';
import { loadIndex } from '../core/store.js';
import { esc } from '../core/render.js';
import { $, setupPage } from '../core/ui.js';

setupPage('list');
document.title = CONFIG.SITE_TITLE;
const app = $('#app');

if (!getToken()) {
  app.innerHTML = `
    <section class="card">
      <h2>보관함에 연결해 주세요</h2>
      <p>오른쪽 위 <b>⚙ 연결하기</b>에 GitHub 토큰을 넣으면 보관한 로그가 보여요.</p>
      <p class="hint">공유받은 로그라면 받은 링크로 바로 열 수 있어요.</p>
    </section>`;
} else {
  app.innerHTML = `
    <section class="card">
      <div class="row between">
        <h2>보관한 로그</h2>
        <a class="btn primary" href="upload.html">+ 로그 올리기</a>
      </div>
      <div class="row filters">
        <input type="search" id="q" placeholder="제목 검색">
        <select id="campaign"><option value="">모든 분류</option></select>
      </div>
      <ul id="list" class="log-list"><li class="hint">불러오는 중…</li></ul>
    </section>`;
  load();
}

async function load() {
  let list;
  try {
    list = await loadIndex();
  } catch (e) {
    $('#list').innerHTML = `<li class="hint">목록을 불러오지 못했어요: ${esc(e.message)}</li>`;
    return;
  }
  const campaigns = [...new Set(list.map((e) => e.campaign).filter(Boolean))].sort();
  $('#campaign').innerHTML += campaigns.map((c) => `<option>${esc(c)}</option>`).join('');

  const draw = () => {
    const q = $('#q').value.trim().toLowerCase();
    const c = $('#campaign').value;
    const shown = list.filter((e) => (!c || e.campaign === c) && (!q || e.title.toLowerCase().includes(q)));
    $('#list').innerHTML = shown.length ? shown.map((e) => `
      <li>
        <div class="log-main">
          <a class="log-title" href="read.html?id=${encodeURIComponent(e.id)}">${esc(e.title)}</a>
          <div class="meta">
            ${e.campaign ? `<span class="badge">${esc(e.campaign)}</span>` : ''}
            <span>${esc(e.sourceLabel || e.source)}</span> ·
            <span>${e.messageCount}개 메시지</span> ·
            <span>${new Date(e.createdAt).toLocaleDateString('ko-KR')}</span>
            ${e.shared ? '<span class="badge share">공유 중</span>' : ''}
          </div>
        </div>
        <div class="row">
          <a class="btn small" href="read.html?id=${encodeURIComponent(e.id)}">읽기</a>
          <a class="btn small" href="edit.html?id=${encodeURIComponent(e.id)}">편집</a>
        </div>
      </li>`).join('') : '<li class="hint">아직 로그가 없어요.</li>';
  };
  $('#q').addEventListener('input', draw);
  $('#campaign').addEventListener('change', draw);
  draw();
}
