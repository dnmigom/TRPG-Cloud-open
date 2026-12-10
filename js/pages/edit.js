// 편집 화면: 기본 정보 · 공유 · 등장인물 · 이미지 · 메시지 · 원본/되돌리기/삭제
import { CONFIG } from '../../config.js';
import { getToken } from '../core/github.js';
import { loadLog, saveLog, deleteLog, loadOriginal } from '../core/store.js';
import { parseLogFile, decodeBytes } from '../parsers/detect.js';
import { sanitizeHTML } from '../parsers/common.js';
import {
  collectImageRefs, refKind, migrateImages, replaceWithFile, retryImage, changePrivacy,
  storeImages, PRIVATE_PREFIX, EMBED_PREFIX,
} from '../core/images.js';
import { LOCK_SRC, MISSING_SRC, resolvePrivateImages } from '../core/private-images.js';
import { publishShare, unpublishShare, shareUrl } from '../core/share.js';
import { renderMessage, renderList, messageTheme, storeText, toHex, esc } from '../core/render.js';
import { $, setupPage, toast, busy, copyText, downloadFile, getTheme, params } from '../core/ui.js';

setupPage('edit');
const app = $('#app');
const id = params.get('id');
let log = null;
let dirty = false;
let stop = () => {};

init();

async function init() {
  if (!getToken()) { app.innerHTML = '<section class="card"><p>편집하려면 ⚙ 연결하기에서 토큰을 넣어 주세요.</p></section>'; return; }
  try {
    log = await loadLog(id);
  } catch (e) {
    app.innerHTML = `<section class="card"><p>로그를 불러오지 못했어요: ${esc(e.message)}</p></section>`;
    return;
  }
  layout();
  drawAll();
  if (location.hash === '#images') $('#sec-images').scrollIntoView();
}

function setDirty(v = true) {
  dirty = v;
  $('#btn-save').disabled = !v;
  $('#btn-save').textContent = v ? '저장하기 •' : '저장됨';
}

// ---------------- 화면 틀 ----------------
function layout() {
  app.innerHTML = `
    <section class="card">
      <div class="row between">
        <h2>로그 편집</h2>
        <a class="btn small" href="read.html?id=${encodeURIComponent(id)}">📖 읽기 화면</a>
      </div>
      <div class="form two">
        <label>제목 <input type="text" id="f-title"></label>
        <label>분류 <input type="text" id="f-campaign"></label>
      </div>
      <div class="meta" id="f-meta"></div>
    </section>

    <section class="card" id="sec-share"></section>

    <section class="card">
      <h2>등장인물</h2>
      <p class="hint">바꾼 색과 아바타는 그 인물의 모든 메시지에 적용돼요. 비워 두면 원래 로그의 값을 써요.</p>
      <div class="row">
        <span class="meta">새로 올리는 아바타:</span>
        <select id="avatar-privacy"><option value="public">공개</option><option value="private">🔒 비공개</option></select>
      </div>
      <div id="speakers" class="speakers"></div>
    </section>

    <section class="card" id="sec-images"></section>

    <section class="card" id="sec-messages">
      <div class="row between">
        <h2>메시지</h2>
        <div class="row">
          <select id="m-tab"><option value="">모든 탭</option></select>
          <label class="check"><input type="checkbox" id="m-hidden"> 숨긴 것만</label>
        </div>
      </div>
      <p class="hint">본문을 눌러 바로 고칠 수 있어요. 숨긴 메시지는 읽기 화면과 공유본에서 빠져요.</p>
      <div id="messages" class="messages"></div>
    </section>

    <div class="action-bar">
      <button id="btn-save" class="btn primary" disabled>저장됨</button>
      <button id="btn-orig" class="btn">원본 보기</button>
      <button id="btn-dl" class="btn">원본 다운로드</button>
      <button id="btn-revert" class="btn warn">원본으로 되돌리기</button>
      <button id="btn-delete" class="btn danger">삭제</button>
    </div>

    <dialog id="dlg-orig" class="dialog full">
      <div class="row between"><h3 id="orig-title">원본</h3><form method="dialog"><button class="btn ghost">닫기</button></form></div>
      <div id="orig-body" class="orig-body"></div>
    </dialog>`;

  $('#f-title').value = log.title;
  $('#f-campaign').value = log.campaign || '';
  $('#f-title').addEventListener('input', (e) => { log.title = e.target.value.trim() || log.title; setDirty(); });
  $('#f-campaign').addEventListener('input', (e) => { log.campaign = e.target.value.trim(); setDirty(); });
  $('#m-tab').innerHTML += log.tabs.map((t) => `<option>${esc(t)}</option>`).join('');
  $('#m-tab').addEventListener('change', drawMessages);
  $('#m-hidden').addEventListener('change', drawMessages);
  window.addEventListener('themechange', drawMessages);

  // 메시지 편집 → 바로 log에 반영 (저장 버튼을 눌러야 보관함에 기록)
  $('#messages').addEventListener('input', (e) => {
    const el = e.target.closest('[data-edit="text"]');
    if (!el) return;
    log.messages[Number(el.closest('.msg').dataset.id)].text = storeText(el.innerHTML);
    setDirty();
  });
  $('#messages').addEventListener('change', (e) => {
    if (e.target.dataset.edit !== 'hidden') return;
    const art = e.target.closest('.msg');
    log.messages[Number(art.dataset.id)].hidden = e.target.checked;
    art.classList.toggle('is-hidden', e.target.checked);
    setDirty();
  });

  $('#btn-save').addEventListener('click', save);
  $('#btn-orig').addEventListener('click', showOriginal);
  $('#btn-dl').addEventListener('click', downloadOriginal);
  $('#btn-revert').addEventListener('click', revert);
  $('#btn-delete').addEventListener('click', remove);
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
}

function drawAll() {
  document.title = `${log.title} 편집 · ${CONFIG.SITE_TITLE}`;
  $('#f-meta').textContent = `${log.sourceLabel} · 메시지 ${log.messages.length}개 (숨김 ${log.messages.filter((m) => m.hidden).length}) · 원본: ${log.originalName} · 마지막 수정 ${new Date(log.updatedAt).toLocaleString('ko-KR')}`;
  drawShare();
  drawSpeakers();
  drawImages();
  drawMessages();
}

// ---------------- 저장 ----------------
async function save() {
  const ok = await busy(async (p) => {
    p('저장하는 중…');
    log.messages.forEach((m) => { m.text = sanitizeHTML(m.text); });
    await saveLog(log, '로그 편집');
    return true;
  });
  if (ok) { setDirty(false); toast(log.share ? '저장했어요. 공유본에도 반영하려면 "공유본 갱신"을 눌러 주세요.' : '저장했어요.'); drawAll(); }
}

// 이미지 작업처럼 파일이 이미 올라간 경우에는 로그도 바로 저장
async function runAndSave(label, fn) {
  const ok = await busy(async (p) => {
    await fn(p);
    p('로그에 반영하는 중…');
    await saveLog(log, label);
    return true;
  });
  if (ok) { setDirty(false); drawAll(); }
  return ok;
}

// ---------------- 공유 ----------------
function drawShare() {
  const sec = $('#sec-share');
  if (log.share) {
    const url = shareUrl(log.share);
    sec.innerHTML = `
      <h2>공유 <span class="badge share">공유 중</span></h2>
      <p class="hint">이 링크를 가진 사람만 볼 수 있어요. 숨긴 메시지와 🔒 비공개 이미지는 공유본에 들어가지 않아요.
      편집 후에는 <b>공유본 갱신</b>을 눌러야 반영돼요. 방금 공유했다면 링크가 열리기까지 1~2분 걸릴 수 있어요.</p>
      <div class="row"><input type="text" readonly value="${esc(url)}" id="share-url"><button class="btn" id="share-copy">복사</button></div>
      <div class="meta">마지막 갱신: ${new Date(log.share.updatedAt).toLocaleString('ko-KR')}</div>
      <div class="row">
        <button class="btn primary" id="share-update">공유본 갱신</button>
        <button class="btn danger" id="share-stop">공유 해제</button>
      </div>`;
    $('#share-copy').onclick = () => copyText(url);
    $('#share-update').onclick = doShare;
    $('#share-stop').onclick = async () => {
      if (!confirm('공유를 해제할까요? 지금 링크로는 더 이상 열리지 않아요.')) return;
      await runAndSave('공유 해제', async (p) => { p('공유 해제 중…'); await unpublishShare(log); });
    };
  } else {
    sec.innerHTML = `
      <h2>공유</h2>
      <p class="hint">공유하면 링크를 받은 사람이 토큰 없이 읽을 수 있어요. 공유본은 암호화되어 있어서 링크가 없으면 열 수 없어요.
      숨긴 메시지와 🔒 비공개 이미지는 빠져요.</p>
      <button class="btn primary" id="share-start">공유 링크 만들기</button>`;
    $('#share-start').onclick = doShare;
  }
}

async function doShare() {
  if (dirty && !confirm('저장하지 않은 편집 내용도 함께 저장하고 공유할까요?')) return;
  const ok = await runAndSave('공유본 갱신', async (p) => {
    p('공유본 만드는 중…');
    log.messages.forEach((m) => { m.text = sanitizeHTML(m.text); });
    await publishShare(log);
  });
  if (ok) toast('공유본을 올렸어요. 1~2분 뒤 링크가 열려요.');
}

// ---------------- 등장인물 ----------------
function speakerDefaults() {
  const map = {};
  for (const m of log.messages) {
    if (!m.name) continue;
    const d = (map[m.name] ||= { color: '', avatar: '', count: 0 });
    if (!d.color && m.color) d.color = m.color;
    if (!d.avatar && m.avatar) d.avatar = m.avatar;
    d.count++;
  }
  return map;
}

function thumb(ref) {
  const kind = refKind(ref);
  if (kind === 'private') return `src="${LOCK_SRC}" data-private="${esc(ref.slice(PRIVATE_PREFIX.length))}"`;
  if (kind === 'embedded' || !ref) return `src="${MISSING_SRC}"`;
  return `src="${esc(ref)}"`;
}

function drawSpeakers() {
  const defs = speakerDefaults();
  const box = $('#speakers');
  box.innerHTML = Object.entries(defs).map(([name, d]) => {
    const sp = log.speakers[name] || {};
    const avatar = sp.avatar || d.avatar;
    return `
      <div class="speaker" data-name="${esc(name)}">
        <img class="speaker-avatar" ${thumb(avatar)} alt="">
        <div class="speaker-main">
          <div><b>${esc(name)}</b> <span class="meta">${d.count}개</span></div>
          <div class="row">
            <input type="color" value="${toHex(sp.color || d.color)}" data-sp="color" title="이름 색">
            <input type="text" value="${esc(sp.avatar || '')}" placeholder="아바타 주소 (비우면 원래 아바타)" data-sp="avatar">
            <label class="btn small">파일<input type="file" accept="image/*" data-sp="file" hidden></label>
            <button class="btn small ghost" data-sp="reset">기본값</button>
          </div>
        </div>
      </div>`;
  }).join('');
  resolvePrivateImages(box);

  box.onchange = async (e) => {
    const row = e.target.closest('.speaker');
    if (!row) return;
    const name = row.dataset.name;
    const sp = (log.speakers[name] ||= { color: '', avatar: '' });
    const kind = e.target.dataset.sp;
    if (kind === 'color') sp.color = e.target.value;
    if (kind === 'avatar') sp.avatar = e.target.value.trim();
    if (kind === 'file' && e.target.files[0]) {
      const file = e.target.files[0];
      const privacy = $('#avatar-privacy').value;
      await runAndSave('아바타 변경', async (p) => {
        const res = await storeImages([{ key: 'a', blob: file, privacy, name: file.name }], p);
        sp.avatar = res.a;
      });
      return;
    }
    setDirty();
    drawSpeakers();
    drawMessages();
  };
  box.onclick = (e) => {
    if (e.target.dataset.sp !== 'reset') return;
    delete log.speakers[e.target.closest('.speaker').dataset.name];
    setDirty();
    drawSpeakers();
    drawMessages();
  };
}

// ---------------- 이미지 ----------------
const KIND_LABEL = { public: '공개', private: '🔒 비공개', external: '⚠ 보관 안 됨', embedded: '⚠ 보관 안 됨' };

function drawImages() {
  const counts = collectImageRefs(log);
  const refs = [...counts.keys()];
  const sec = $('#sec-images');
  sec.innerHTML = `
    <h2>이미지 <small>${refs.length}개</small></h2>
    <p class="hint">🔒 비공개 이미지는 이 보관함에서만 보이고 공유본에서는 빠져요.
    공개 이미지를 비공개로 바꾸면 이 로그와 공유본에서는 비공개 사본을 쓰지만, <b>이미 공개 저장소에 올라간 기록은 남아요.</b></p>
    <ul class="image-list">
      ${refs.map((ref, i) => {
        const kind = refKind(ref);
        const bad = kind === 'external' || kind === 'embedded';
        const pref = log.imagePrivacy?.[ref] || CONFIG.DEFAULT_IMAGE_PRIVACY;
        return `
        <li data-i="${i}">
          <img ${thumb(ref)} alt="" loading="lazy">
          <div class="image-info">
            <div><span class="badge kind-${kind}">${KIND_LABEL[kind]}</span> <span class="meta">${counts.get(ref)}번 사용</span></div>
            <div class="meta ellipsis">${esc(ref.startsWith(EMBED_PREFIX) ? '파일 안에 든 아이콘' : ref)}</div>
            <div class="row">
              ${kind === 'public' ? '<button class="btn small" data-act="to-private">🔒 비공개로</button>' : ''}
              ${kind === 'private' ? '<button class="btn small" data-act="to-public">공개로</button>' : ''}
              ${kind === 'external' ? '<button class="btn small" data-act="retry">다시 가져오기</button>' : ''}
              <select data-act="privacy">
                <option value="public"${pref === 'public' && kind !== 'private' ? ' selected' : ''}>공개</option>
                <option value="private"${pref === 'private' || kind === 'private' ? ' selected' : ''}>🔒 비공개</option>
              </select>
              <label class="btn small">${bad ? '파일로 채우기' : '파일로 교체'}<input type="file" accept="image/*" data-act="file" hidden></label>
            </div>
          </div>
        </li>`;
      }).join('')}
    </ul>`;
  resolvePrivateImages(sec);

  sec.onclick = async (e) => {
    const act = e.target.dataset.act;
    if (!['to-private', 'to-public', 'retry'].includes(act)) return;
    const ref = refs[Number(e.target.closest('li').dataset.i)];
    if (act === 'to-private') {
      if (!confirm('이 이미지를 비공개 사본으로 바꿀까요?\n이 로그와 공유본에서는 더 이상 공개 이미지를 쓰지 않지만, 이미 공개 저장소에 올라간 기록은 남아요.')) return;
      await runAndSave('이미지 비공개 전환', (p) => { p('비공개로 옮기는 중…'); return changePrivacy(log, ref, 'private'); });
    }
    if (act === 'to-public') {
      if (!confirm('이 이미지를 공개할까요? 공개한 뒤에는 완전히 되돌릴 수 없어요.')) return;
      await runAndSave('이미지 공개 전환', (p) => { p('공개 저장소로 옮기는 중…'); return changePrivacy(log, ref, 'public'); });
    }
    if (act === 'retry') {
      let got = false;
      await runAndSave('이미지 다시 가져오기', async (p) => { p('가져오는 중…'); got = await retryImage(log, ref); });
      if (!got) toast('이번에도 가져오지 못했어요. 이미지를 직접 저장해서 "파일로 채우기"를 써 주세요.', true);
    }
  };
  sec.onchange = async (e) => {
    const li = e.target.closest('li');
    if (!li) return;
    const ref = refs[Number(li.dataset.i)];
    if (e.target.dataset.act === 'privacy') {
      log.imagePrivacy[ref] = e.target.value;
      return;
    }
    if (e.target.dataset.act === 'file' && e.target.files[0]) {
      const privacy = li.querySelector('[data-act="privacy"]').value;
      await runAndSave('이미지 교체', (p) => { p('이미지 올리는 중…'); return replaceWithFile(log, ref, e.target.files[0], privacy); });
    }
  };
}

// ---------------- 메시지 ----------------
function drawMessages() {
  stop();
  const tab = $('#m-tab').value;
  const onlyHidden = $('#m-hidden').checked;
  const items = log.messages.filter((m) => (!tab || m.tab === tab) && (!onlyHidden || m.hidden));
  const theme = messageTheme(log, getTheme());
  $('#sec-messages').dataset.theme = theme;
  stop = renderList($('#messages'), items, (m) => renderMessage(log, m, { edit: true, theme }), { chunk: CONFIG.RENDER_CHUNK });
}

// ---------------- 원본 ----------------
let originalCache = null;
async function getOriginal() {
  if (!originalCache) originalCache = await loadOriginal(log);
  return originalCache;
}

async function showOriginal() {
  const bytes = await busy(async (p) => { p('원본 불러오는 중…'); return getOriginal(); });
  if (!bytes) return;
  const text = decodeBytes(bytes);
  $('#orig-title').textContent = `원본: ${log.originalName}`;
  const body = $('#orig-body');
  if (log.originalPath.endsWith('.json')) {
    let pretty = text;
    try {
      pretty = JSON.stringify(JSON.parse(text), (k, v) => (typeof v === 'string' && v.startsWith('data:') ? `${v.slice(0, 40)}… (이미지)` : v), 2);
    } catch { /* 그대로 표시 */ }
    body.innerHTML = `<pre class="orig-pre"></pre>`;
    body.firstChild.textContent = pretty;
  } else {
    body.innerHTML = '<iframe sandbox="" title="원본 로그"></iframe>';
    body.firstChild.srcdoc = text;
  }
  $('#dlg-orig').showModal();
}

async function downloadOriginal() {
  const bytes = await busy(async (p) => { p('원본 불러오는 중…'); return getOriginal(); });
  if (bytes) downloadFile(log.originalName, bytes);
}

// 원본에서 다시 변환 (편집 내용은 버림, 이미 보관한 이미지와 공개 여부 선택은 그대로)
async function revert() {
  if (!confirm('편집한 내용을 모두 버리고 원본 파일에서 다시 만들까요?\n(이전 상태는 GitHub 기록에 남아 있어요. 이미지 보관 상태는 유지돼요.)')) return;
  const ok = await runAndSave('원본으로 되돌리기', async (p) => {
    p('원본 불러오는 중…');
    const { log: fresh, embedded } = parseLogFile(await getOriginal(), log.originalName);
    for (const k of ['id', 'title', 'campaign', 'originalName', 'originalPath', 'createdAt', 'imageMap', 'imagePrivacy', 'share']) {
      if (log[k] !== undefined) fresh[k] = log[k];
    }
    await migrateImages(fresh, { embedded, defaultPrivacy: 'private', onProgress: p });
    log = fresh;
  });
  if (ok) {
    $('#f-title').value = log.title;
    $('#f-campaign').value = log.campaign || '';
    toast(log.share ? '원본 상태로 되돌렸어요. 공유본에 반영하려면 "공유본 갱신"을 눌러 주세요.' : '원본 상태로 되돌렸어요.');
  }
}

async function remove() {
  if (!confirm(`"${log.title}" 로그를 삭제할까요?\n원본과 정리본이 모두 지워지고, 공유 중이면 공유도 해제돼요.`)) return;
  const ok = await busy(async (p) => {
    if (log.share) { p('공유 해제 중…'); await unpublishShare(log); }
    p('삭제하는 중…');
    await deleteLog(log);
    return true;
  });
  if (ok) { dirty = false; location.href = 'index.html'; }
}
