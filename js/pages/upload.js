// 로그 올리기: ① 파일 읽기 → ② 미리보기 + 이미지별 공개/비공개 선택 → ③ 보관
import { CONFIG } from '../../config.js';
import { getToken } from '../core/github.js';
import { parseLogFile, SOURCES } from '../parsers/detect.js';
import { collectImageRefs, refKind, migrateImages, EMBED_PREFIX } from '../core/images.js';
import { loadIndex, saveLog, newLogId, loadSettings, designGroup } from '../core/store.js';
import { renderBlock, decorate, applyDesign, esc } from '../core/render.js';
import { MISSING_SRC } from '../core/private-images.js';
import { $, setupPage, toast, busy, getTheme } from '../core/ui.js';

setupPage('upload');
document.title = `로그 올리기 · ${CONFIG.SITE_TITLE}`;
const app = $('#app');

app.innerHTML = `
  <section class="card">
    <h2>① 로그 파일 고르기</h2>
    <p class="hint">코코포리아는 HTML·JSON 모두, Roll20은 HTML을 올릴 수 있어요. 코코포리아는 아이콘과 시간까지 들어 있는 <b>JSON</b>을 추천해요.</p>
    <div class="form">
      <label>로그 파일 <input type="file" id="file" accept=".html,.htm,.json"></label>
      <label>제목 <input type="text" id="title" placeholder="비워 두면 파일 이름을 써요"></label>
      <label>분류 (캠페인·시나리오 등) <input type="text" id="campaign" list="campaign-list" placeholder="예: 비정상적 사랑 재활용 가이드"></label>
      <datalist id="campaign-list"></datalist>
      <button id="btn-parse" class="btn primary">읽어 오기</button>
    </div>
  </section>
  <section id="step2" class="card" hidden></section>`;

if (!getToken()) toast('보관하려면 먼저 ⚙ 연결하기에서 토큰을 넣어 주세요.', true);
loadIndex().then((list) => {
  const cs = [...new Set(list.map((e) => e.campaign).filter(Boolean))];
  $('#campaign-list').innerHTML = cs.map((c) => `<option value="${esc(c)}">`).join('');
}).catch(() => {});

let state = null; // { log, embedded, bytes, file, choices }
let settings = {};
loadSettings().then((s) => { settings = s || {}; }).catch(() => {});

$('#btn-parse').addEventListener('click', async () => {
  const file = $('#file').files[0];
  if (!file) return toast('로그 파일을 골라 주세요.', true);
  try {
    const bytes = await file.arrayBuffer();
    const { log, embedded } = parseLogFile(bytes, file.name);
    // "새 로그 기본값으로 기억하기"로 저장한 디자인이 있으면 적용
    Object.assign(log.design, settings.designDefaults?.[designGroup(log.source)] || {});
    const choices = {};
    for (const ref of collectImageRefs(log).keys()) {
      if (['external', 'embedded'].includes(refKind(ref))) choices[ref] = CONFIG.DEFAULT_IMAGE_PRIVACY;
    }
    state = { log, embedded, bytes, file, choices };
    showStep2();
  } catch (e) {
    toast(e.message, true);
  }
});

function thumbSrc(ref) {
  if (ref.startsWith(EMBED_PREFIX)) return state.embedded[ref.slice(EMBED_PREFIX.length)] || MISSING_SRC;
  return ref;
}

function showStep2() {
  const { log, choices } = state;
  const names = [...new Set(log.messages.map((m) => m.name).filter(Boolean))];
  const refs = Object.keys(choices);
  const counts = collectImageRefs(log);
  const step = $('#step2');
  step.hidden = false;
  step.innerHTML = `
    <h2>② 확인하고 보관하기</h2>
    <div class="summary">
      <div><b>${esc(SOURCES[log.source].label)}</b> · 메시지 ${log.messages.length}개 · 탭 ${log.tabs.map(esc).join(', ')}</div>
      <div class="meta">등장: ${names.map(esc).join(', ')}</div>
    </div>

    <h3>이미지 ${refs.length}개 <small>— 올리기 전에 공개 여부를 정해 주세요</small></h3>
    ${refs.length ? `
      <p class="hint">🔒 비공개로 고른 이미지는 비공개 저장소에만 들어가고, 공유 링크에서도 보이지 않아요.
      <b>한 번 공개로 올린 이미지는 완전히 되돌릴 수 없으니</b>, 절대 공개하면 안 되는 이미지는 여기서 꼭 비공개로 골라 주세요.</p>
      <div class="row">
        <button class="btn small" id="all-public">모두 공개</button>
        <button class="btn small" id="all-private">모두 🔒 비공개</button>
      </div>
      <ul class="image-choices">
        ${refs.map((ref, i) => `
          <li>
            <img src="${esc(thumbSrc(ref))}" alt="" loading="lazy">
            <div class="image-info">
              <div class="meta">${esc(ref.startsWith(EMBED_PREFIX) ? '파일 안에 든 아이콘' : ref)} · ${counts.get(ref)}번 사용</div>
              <div class="seg">
                <label><input type="radio" name="p${i}" value="public" data-ref="${i}"${choices[ref] === 'public' ? ' checked' : ''}> 공개</label>
                <label><input type="radio" name="p${i}" value="private" data-ref="${i}"${choices[ref] === 'private' ? ' checked' : ''}> 🔒 비공개</label>
              </div>
            </div>
          </li>`).join('')}
      </ul>` : '<p class="hint">이 로그에는 이미지가 없어요.</p>'}

    <h3>미리보기 <small>(앞부분 30개)</small></h3>
    <div class="messages preview card" id="preview"></div>

    <div class="row end"><button id="btn-save" class="btn primary">보관하기</button></div>`;

  const pv = $('#preview');
  const theme = applyDesign(pv, log, getTheme());
  pv.innerHTML = decorate(log, log.messages.slice(0, 30)).map((d) => renderBlock(log, d, { theme, embedded: state.embedded })).join('');

  step.querySelectorAll('input[type=radio]').forEach((r) => r.addEventListener('change', () => {
    choices[refs[Number(r.dataset.ref)]] = r.value;
  }));
  const setAll = (v) => {
    refs.forEach((ref) => { choices[ref] = v; });
    step.querySelectorAll(`input[type=radio][value=${v}]`).forEach((r) => { r.checked = true; });
  };
  $('#all-public')?.addEventListener('click', () => setAll('public'));
  $('#all-private')?.addEventListener('click', () => setAll('private'));
  $('#btn-save').addEventListener('click', save);
  step.scrollIntoView({ behavior: 'smooth' });
}

async function save() {
  if (!getToken()) return toast('먼저 ⚙ 연결하기에서 토큰을 넣어 주세요.', true);
  const { log, embedded, bytes, file, choices } = state;
  const result = await busy(async (progress) => {
    const id = newLogId();
    const now = new Date().toISOString();
    Object.assign(log, {
      id,
      title: $('#title').value.trim() || file.name.replace(/\.(html?|json)$/i, ''),
      campaign: $('#campaign').value.trim(),
      originalName: file.name,
      originalPath: `logs/${id}/original.${SOURCES[log.source].ext}`,
      createdAt: now,
    });
    const r = await migrateImages(log, { embedded, choices, onProgress: progress });
    progress('로그를 보관하는 중…');
    await saveLog(log, '로그 추가', [{ path: log.originalPath, content: bytes }]);
    return { id, failed: r.failed };
  });
  if (!result) return;
  if (result.failed) {
    toast(`이미지 ${result.failed}개는 가져오지 못했어요. 편집 화면에서 파일로 바꿀 수 있어요.`, true);
    setTimeout(() => { location.href = `edit.html?id=${encodeURIComponent(result.id)}#images`; }, 1500);
  } else {
    location.href = `read.html?id=${encodeURIComponent(result.id)}`;
  }
}
