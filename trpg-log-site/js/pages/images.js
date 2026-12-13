// 이미지: 올린 이미지 전부 보기 + "이미지 올리기" 창 (imgBB 대신 쓰는 곳)
//   공개 이미지 = 공개 이미지 저장소의 images/ (CDN 주소로 어디든 붙여 넣기)
//   비공개 이미지 = 비공개 데이터 저장소의 images/ (로그 안에서만 보임)
import { CONFIG } from '../../config.js';
import { getToken, listFiles, cdnUrl, REPO } from '../core/github.js';
import { uploadFiles, PRIVATE_PREFIX } from '../core/images.js';
import { esc, imgSrcAttrs } from '../core/render.js';
import { resolvePrivateImages } from '../core/private-images.js';
import { createListTools } from '../core/listtools.js';
import { $, setupPage, toast, busy, copyText, openSheet } from '../core/ui.js';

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

if (!getToken()) {
  app.innerHTML = `
    <section class="card">
      <h2>보관함에 연결해 주세요</h2>
      <p>오른쪽 위 <b>⚙ 연결하기</b>에 GitHub 토큰을 넣으면 올린 이미지가 보여요.</p>
    </section>`;
} else {
  app.innerHTML = `
    <section class="card list-head">
      <div class="row between">
        <h2>이미지 <small class="meta" id="count"></small></h2>
        <button class="btn primary" id="btn-upload">+ 이미지 올리기</button>
      </div>
      <p class="hint">🔓 공개 이미지는 주소를 복사해 티스토리 등 어디에나 붙여 넣을 수 있어요. 🔒 비공개 이미지는 이 보관함의 로그 안에서만 보여요.</p>
      <div id="tools"></div>
    </section>
    <div id="cards" class="cards view-images"><p class="hint">불러오는 중…</p></div>`;
  tools = createListTools($('#tools'), {
    key: 'images',
    searchPlaceholder: '파일 이름 검색',
    search: (im) => im.path,
    fields: [
      { key: 'privacy', label: '공개 범위', icon: '🔒', values: (im) => [im.privacy], name: (v) => (v === 'public' ? '공개' : '비공개'), color: (v) => (v === 'public' ? 4 : 0), order: ['public', 'private'] },
      { key: 'ext', label: '형식', icon: '🖼', values: (im) => [im.ext], name: (v) => v.toUpperCase() },
      { key: 'size', label: '파일 크기', icon: '📦', values: (im) => [sizeBand(im.size)], name: (v) => SIZE_NAMES[v], color: (v) => ({ s: 4, m: 3, l: 8 })[v], order: ['s', 'm', 'l'] },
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
  load();
}

async function load() {
  try {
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
  return `
    <article class="img-card" data-i="${i}">
      <button type="button" class="img-thumb" data-a="view" title="크게 보기">
        <img ${imgSrcAttrs(im.ref)} alt="" loading="lazy">
        <span class="img-badge ${im.privacy}">${im.privacy === 'public' ? '🔓 공개' : '🔒 비공개'}</span>
      </button>
      <div class="img-body">
        <div class="img-name" title="${esc(im.path)}">${esc(name)}</div>
        <div class="meta">${esc(im.ext.toUpperCase())} · ${fmtSize(im.size)}</div>
        <div class="img-actions">
          ${im.privacy === 'public'
            ? '<button type="button" class="btn small" data-a="url">주소 복사</button><button type="button" class="btn small ghost" data-a="tag" title="&lt;img&gt; 태그 복사">&lt;img&gt;</button>'
            : '<button type="button" class="btn small" data-a="view">크게 보기</button>'}
        </div>
      </div>
    </article>`;
}

let shown = [];
function draw() {
  tools.setLayoutKey('images');
  shown = tools.apply(images);
  $('#count').textContent = shown.length === images.length ? `${images.length}개` : `${shown.length} / ${images.length}개`;
  const box = $('#cards');
  tools.applyLayout(box);
  box.innerHTML = shown.length ? shown.map(cardHtml).join('')
    : `<p class="hint">${images.length ? '조건에 맞는 이미지가 없어요.' : '아직 올린 이미지가 없어요. <b>+ 이미지 올리기</b>로 시작해 보세요.'}</p>`;
  resolvePrivateImages(box);
}

$('#cards')?.addEventListener('click', (e) => {
  const a = e.target.closest('[data-a]')?.dataset.a;
  if (!a) return;
  const im = shown[Number(e.target.closest('.img-card').dataset.i)];
  if (a === 'url') copyText(im.url);
  if (a === 'tag') copyText(`<img src="${im.url}" alt="">`);
  if (a === 'view') openViewer(im);
});

function openViewer(im) {
  const { body } = openSheet(im.path.split('/').pop());
  body.innerHTML = `
    <div class="img-viewer">
      <img ${imgSrcAttrs(im.ref)} alt="">
      <div class="img-viewer-info">
        <div class="meta">${im.privacy === 'public' ? '🔓 공개' : '🔒 비공개'} · ${esc(im.ext.toUpperCase())} · ${fmtSize(im.size)} · ${esc(im.path)}</div>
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
      <label>공개 범위 <select id="up-privacy"><option value="public">🔓 공개</option><option value="private">🔒 비공개</option></select></label>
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
    body.querySelector('#up-files').value = '';
    toast(`${results.length}장 올렸어요. 창을 닫으면 목록에 보여요.`);
    for (const r of results) {
      const pub = !r.ref.startsWith(PRIVATE_PREFIX);
      const li = document.createElement('li');
      li.innerHTML = `
        <img ${imgSrcAttrs(r.ref)} alt="">
        <div class="image-info">
          <div class="meta">${esc(r.name)} · ${pub ? '🔓 공개' : '🔒 비공개'}</div>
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
