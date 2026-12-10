// 이미지 올리기 (imgBB 대신): 공개 이미지 주소를 바로 받아 다른 곳에 붙여 넣기
import { CONFIG } from '../../config.js';
import { getToken } from '../core/github.js';
import { uploadFiles } from '../core/images.js';
import { esc } from '../core/render.js';
import { $, setupPage, toast, busy, copyText } from '../core/ui.js';

setupPage('images');
document.title = `이미지 올리기 · ${CONFIG.SITE_TITLE}`;
$('#app').innerHTML = `
  <section class="card">
    <h2>이미지 올리기</h2>
    <p class="hint">공개 이미지 저장소에 올리고 빠른 CDN 주소를 만들어요. 티스토리나 다른 곳에 그대로 붙여 넣을 수 있어요.
    (로그 속 🔒 비공개 이미지는 로그 편집 화면에서 관리해요.)</p>
    <div class="form">
      <label>이미지 <input type="file" id="files" accept="image/*" multiple></label>
      <button id="btn-up" class="btn primary">올리기</button>
    </div>
    <ul id="results" class="image-list"></ul>
  </section>`;

$('#btn-up').addEventListener('click', async () => {
  if (!getToken()) return toast('먼저 ⚙ 연결하기에서 토큰을 넣어 주세요.', true);
  const files = [...$('#files').files];
  if (!files.length) return toast('이미지를 골라 주세요.', true);
  const results = await busy((p) => uploadFiles(files, 'public', p));
  if (!results) return;
  $('#files').value = '';
  for (const r of results) {
    const li = document.createElement('li');
    li.innerHTML = `
      <img src="${esc(r.ref)}" alt="">
      <div class="image-info">
        <div class="meta">${esc(r.name)}</div>
        <input type="text" readonly value="${esc(r.ref)}">
        <div class="row">
          <button class="btn small" data-c="url">주소 복사</button>
          <button class="btn small" data-c="tag">&lt;img&gt; 태그 복사</button>
        </div>
      </div>`;
    li.querySelector('[data-c=url]').onclick = () => copyText(r.ref);
    li.querySelector('[data-c=tag]').onclick = () => copyText(`<img src="${r.ref}" alt="">`);
    $('#results').prepend(li);
  }
});
