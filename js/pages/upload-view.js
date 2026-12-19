// 로그 올리기 화면 (목록 화면 위에 창으로 떠요): ① 파일 읽기 → ② 미리보기 + 이미지별 공개/비공개 선택 → ③ 보관
import { CONFIG } from '../../config.js?v=2026.12.19-a';
import { getToken } from '../core/github.js?v=2026.12.19-a';
import { parseLogFile, SOURCES } from '../parsers/detect.js?v=2026.12.19-a';
import { collectImageRefs, refKind, migrateImages, EMBED_PREFIX } from '../core/images.js?v=2026.12.19-a';
import { loadIndex, saveLog, newLogId, loadSettings, designGroup, loadCharacters } from '../core/store.js?v=2026.12.19-a';
import { renderBlock, decorate, applyDesign, esc } from '../core/render.js?v=2026.12.19-a';
import { MISSING_SRC } from '../core/private-images.js?v=2026.12.19-a';
import { $, toast, busy, getTheme } from '../core/ui.js?v=2026.12.19-a';
import { STATUSES, tabSetting, readerTabs } from '../core/model.js?v=2026.12.19-a';
import { campaignFieldHtml, bindCampaignField } from '../core/campaign.js?v=2026.12.19-a';
import { shapeOfFile, shapeOfUrl } from '../core/cover.js?v=2026.12.19-a';
import { removeImage } from '../core/images.js?v=2026.12.19-a';
import { storeImages } from '../core/images.js?v=2026.12.19-a';

// app: 화면을 그릴 상자
export function mountUpload(app) {

  app.innerHTML = `
    <section class="card">
      <h2>로그 업로드</h2>
      <p class="hint">코코포리아는 HTML·JSON 모두, Roll20은 HTML을 올릴 수 있어요. 코코포리아는 아이콘과 시간까지 들어 있는 <b>JSON</b>을 추천해요.</p>
      <div class="seg-btns" id="src-mode">
        <button type="button" data-m="file" class="on"><i class="fa-solid fa-file-arrow-up" aria-hidden="true"></i> 파일 올리기</button>
        <button type="button" data-m="paste"><i class="fa-solid fa-paste" aria-hidden="true"></i> 코드 붙여 넣기</button>
      </div>
      <div class="form">
        <label class="src-file">로그 파일 <input type="file" id="file" accept=".html,.htm,.json"></label>
        <label class="src-paste" hidden>로그 코드 <small>티스토리 HTML을 포함한 전체 HTML 로그 또는 코코포리아 JSON</small>
          <textarea id="paste" rows="8" spellcheck="false" placeholder="여기에 복사한 코드를 붙여 넣어 주세요 (Ctrl+V)"></textarea>
          <span class="meta" id="paste-size"></span>
        </label>
        <label>제목 <input type="text" id="title" placeholder="공백 시 '제목 없음'으로 저장"></label>
        <label>부제목 <input type="text" id="subtitle" placeholder="공백 시 표시 안 함"></label>
        <label>룰</label>
        <div id="campaign-wrap">${campaignFieldHtml('', [])}</div>
      </div>
      <div class="pre-info">
        <h3>로그 기본 정보 <small>추후 편집기 '기본' 탭에서 변경 가능</small></h3>
        <div class="form">
          <label>상태 <select id="status"><option value="">표시 안 함</option>
            ${Object.entries(STATUSES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
          <label>GM <input type="text" id="gm" placeholder="GM 이름"></label>
          <label>PL <input type="text" id="pl" placeholder="여러 명이면 쉼표로 구분"></label>
          <div class="date-pair">
            <label>시작 날짜 <input type="date" id="start"></label>
            <label>종료 날짜 <input type="date" id="end"></label>
          </div>
          <label>대표 이미지 파일 <input type="file" id="cover" accept="image/*"></label>
          <div class="row">
            <select id="cover-priv"><option value="public">공개로 올리기</option><option value="private">비공개로 올리기</option></select>
            <input type="text" id="cover-url" placeholder="또는 이미지 주소">
            <button type="button" class="btn small danger" id="cover-clear" title="고른 대표 이미지 지우기"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>
          </div>
          <label>대표 이미지 출처 <input type="text" id="cover-credit" placeholder="공백 시 표시 안 함 · 예: 그린 사람 이름, 사이트 이름"></label>
          <label>포스터 모양 <select id="cover-shape">
            <option value="">자동 (이미지 비율로)</option><option value="portrait">세로형</option><option value="landscape">가로형</option></select></label>
        </div>
      </div>
      <div class="row end"><button id="btn-parse" class="btn primary">읽어 오기</button></div>
    </section>
    <section id="step2" class="card" hidden></section>`;

  if (!getToken()) toast('보관하려면 먼저 연결하기에서 토큰을 넣어 주세요.', true);
  let campaignField = bindCampaignField($('#campaign-wrap'));
  $('#cover-clear').addEventListener('click', () => { $('#cover').value = ''; $('#cover-url').value = ''; });
  loadIndex().then((list) => {
    $('#campaign-wrap').innerHTML = campaignFieldHtml('', list.map((e) => e.campaign));
    campaignField = bindCampaignField($('#campaign-wrap'));
  }).catch(() => {});

  let state = null; // { log, embedded, bytes, file, choices, replacements }
  let settings = {};
  loadSettings().then((s) => { settings = s || {}; }).catch(() => {});

  // 파일 올리기 / 코드 붙여 넣기
  let srcMode = 'file';
  $('#src-mode').addEventListener('click', (e) => {
    const m = e.target.closest('[data-m]')?.dataset.m;
    if (!m) return;
    srcMode = m;
    $('#src-mode').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
    app.querySelector('.src-file').hidden = m !== 'file';
    app.querySelector('.src-paste').hidden = m !== 'paste';
if (m === 'paste') $('#paste').focus();
  });
  $('#paste').addEventListener('input', () => {
    const n = $('#paste').value.length;
    $('#paste-size').textContent = n ? `${n.toLocaleString()}자` : '';
  });
  // 붙여 넣은 코드는 파일처럼 다룬다 (원본도 이 내용 그대로 보관)
  const pastedFile = () => {
    const text = $('#paste').value.trim();
    if (!text) return null;
    const isJson = /^[{[]/.test(text);
    // 조각만 붙여 넣었으면 문서 틀을 씌워 둔다 (원본으로 다시 열 때도 읽히도록)
    const body = isJson || /<html[\s>]/i.test(text) ? text
      : `<!DOCTYPE html>\n<html><head><meta charset="UTF-8"><title>붙여 넣은 로그</title></head><body>\n${text}\n</body></html>`;
    return new File([body], isJson ? 'pasted-log.json' : 'pasted-log.html', { type: isJson ? 'application/json' : 'text/html' });
  };

  $('#btn-parse').addEventListener('click', async () => {
    const file = srcMode === 'paste' ? pastedFile() : $('#file').files[0];
    if (!file) return toast(srcMode === 'paste' ? '로그 코드를 붙여 넣어 주세요.' : '로그 파일을 골라 주세요.', true);
    try {
      const bytes = await file.arrayBuffer();
      const { log, embedded } = parseLogFile(bytes, file.name);
      // "새 로그 기본값으로 기억하기"로 저장한 디자인이 있으면 적용
      const g = designGroup(log.source);
      const def = settings.defaults?.[g];
      if (def) {
        Object.assign(log.design, def.design || {});
        for (const k of ['showNameOn', 'showName', 'mergeSpeaker', 'mergeTab']) {
          if (def.tabOptions?.[k] !== undefined) log.tabOptions[k] = typeof def.tabOptions[k] === 'object' ? { ...log.tabOptions[k], ...def.tabOptions[k] } : def.tabOptions[k];
        }
        for (const t of log.tabs) if (def.tabSettings?.[t]) log.tabSettings[t] = { ...def.tabSettings[t] };
      } else {
        Object.assign(log.design, settings.designDefaults?.[g] || {});   // 예전 버전에서 저장한 기본값
      }
      const applied = [];
      const choices = {};
      for (const ref of collectImageRefs(log).keys()) {
        if (['external', 'embedded'].includes(refKind(ref))) choices[ref] = CONFIG.DEFAULT_IMAGE_PRIVACY;
      }
      state = { log, embedded, bytes, file, choices, replacements: {}, removed: new Set(), applied, rf: { tabs: new Set(), people: new Set() } };
      showStep2();
    } catch (e) {
      toast(e.message, true);
    }
  });

  const previewUrls = {};
  function thumbSrc(ref) {
    if (state.replacements[ref]) return (previewUrls[ref] ||= URL.createObjectURL(state.replacements[ref]));
    if (ref.startsWith(EMBED_PREFIX)) return state.embedded[ref.slice(EMBED_PREFIX.length)] || MISSING_SRC;
    return ref;
  }

  function sourceText(ref) {
    if (ref.startsWith(EMBED_PREFIX)) return 'JSON 파일 안에 든 이미지';
    if (/ccfolia|firebasestorage|googleapis/i.test(ref)) return `코코포리아 서버: ${ref}`;
    return ref;
  }
  function usedBy(ref) {
    const names = new Set();
    for (const m of state.log.messages) {
      if (m.avatar === ref && m.name) names.add(`${m.name} 아이콘`);
      else if (m.text?.includes(ref)) names.add('본문 이미지');
    }
    return [...names].slice(0, 3).join(', ') || '';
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
        ${state.applied.length ? `<div class="meta"><i class="fa-solid fa-box" aria-hidden="true"></i> 캐릭터 보관함 적용: ${state.applied.map(esc).join(', ')}</div>` : ''}
      </div>

      <h3>이미지 ${refs.length}개 <small>— 공개 여부를 정하고, 필요하면 새 이미지로 바꿔 주세요</small></h3>
      ${refs.length ? `
        ${Object.keys(state.embedded || {}).length ? `<div class="notice">
          <b>코코포리아 파일의 이미지를 새 이미지로 바꿀까요?</b><br>
          파일 안에 들어 있는 이미지는 보관할 때 보관함으로 복사돼서, 코코포리아 서버에서 지워져도 계속 보여요.
          코코포리아 서버 주소로만 연결된 이미지는 서버에서 지워지면 불러올 수 없으니, 원본 그림 파일이 있다면 여기서 바꿔 두는 게 안전해요.
          화질이 더 좋은 원본으로 바꾸고 싶을 때도 쓰세요. 바꾸지 않은 이미지는 원래 이미지를 그대로 보관해요.
        </div>` : ''}
        <p class="hint"><i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개로 고른 이미지는 비공개 저장소에만 들어가고, 공유 링크에서도 보이지 않아요.
        <b>한 번 공개로 올린 이미지는 완전히 되돌릴 수 없으니</b>, 절대 공개하면 안 되는 이미지는 여기서 꼭 비공개로 골라 주세요.</p>
        <div class="row">
          <button class="btn small" id="all-public">모두 공개</button>
          <button class="btn small" id="all-private">모두 <i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개</button>
        </div>
        <ul class="image-choices">
          ${refs.map((ref, i) => `
            <li data-i="${i}"${state.removed.has(ref) ? ' class="removed"' : ''}>
              <img src="${esc(thumbSrc(ref))}" alt="" loading="lazy">
              <div class="image-info">
                ${state.removed.has(ref) ? `<div class="row"><span class="badge danger"><i class="fa-solid fa-trash-can" aria-hidden="true"></i> 지울 이미지</span><span class="meta">보관할 때 이 로그에서 빠져요</span>
                  <button class="btn small" data-keep="${i}">되돌리기</button></div>` : ''}
                <div class="meta">${esc(sourceText(ref))} · ${counts.get(ref)}번 사용 · ${esc(usedBy(ref))}</div>
                <div class="seg">
                  <label><input type="radio" name="p${i}" value="public" data-ref="${i}"${choices[ref] === 'public' ? ' checked' : ''}> 공개</label>
                  <label><input type="radio" name="p${i}" value="private" data-ref="${i}"${choices[ref] === 'private' ? ' checked' : ''}> <i class="fa-solid fa-lock" aria-hidden="true"></i> 비공개</label>
                </div>
                <div class="row">
                  ${state.replacements[ref]
                    ? `<span class="badge share">교체: ${esc(state.replacements[ref].name)}</span><button class="btn small ghost" data-undo="${i}">원래 이미지로</button>`
                    : `<label class="btn small">새 이미지로 교체<input type="file" accept="image/*" data-rep="${i}" hidden></label><span class="meta">바꾸지 않으면 원래 이미지를 보관해요</span>`}
                  ${state.removed.has(ref) ? '' : `<button class="btn small danger" data-remove="${i}" title="이 이미지를 로그에서 빼요 (스탠딩·본문 그림·삽화 모두)"><i class="fa-solid fa-trash-can" aria-hidden="true"></i> 지우기</button>`}
                </div>
              </div>
            </li>`).join('')}
        </ul>` : '<p class="hint">이 로그에는 이미지가 없어요.</p>'}

      <h3><i class="fa-solid fa-book-open" aria-hidden="true"></i> 읽기 화면 필터 <small>— 체크한 탭·인물만 읽기 화면에 필터 버튼으로 나와요 (선택)</small></h3>
      <div class="rf-group" data-rf="tabs"><b class="meta">탭</b>
        <div class="rf-list">${readerTabs(log).map((t) => `<label class="chip-check"><input type="checkbox" value="${esc(t)}"${state.rf.tabs.has(t) ? ' checked' : ''}><span>${esc(tabSetting(log, t).label)}</span></label>`).join('')}</div></div>
      <div class="rf-group" data-rf="people"><b class="meta">인물</b>
        <div class="rf-list">${names.map((n) => `<label class="chip-check"><input type="checkbox" value="${esc(n)}"${state.rf.people.has(n) ? ' checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div></div>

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
    step.querySelectorAll('[data-rep]').forEach((inp) => inp.addEventListener('change', () => {
      const f = inp.files[0];
      if (!f) return;
      state.replacements[refs[Number(inp.dataset.rep)]] = f;
      showStep2();
    }));
    step.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
      state.removed.add(refs[Number(b.dataset.remove)]);
      showStep2();
    }));
    step.querySelectorAll('[data-keep]').forEach((b) => b.addEventListener('click', () => {
      state.removed.delete(refs[Number(b.dataset.keep)]);
      showStep2();
    }));
    step.querySelectorAll('[data-undo]').forEach((b) => b.addEventListener('click', () => {
      const ref = refs[Number(b.dataset.undo)];
      delete state.replacements[ref];
      if (previewUrls[ref]) { URL.revokeObjectURL(previewUrls[ref]); delete previewUrls[ref]; }
      showStep2();
    }));
    step.querySelectorAll('.rf-group').forEach((g) => g.addEventListener('change', (e) => {
      const set = state.rf[g.dataset.rf];
      if (e.target.checked) set.add(e.target.value); else set.delete(e.target.value);
    }));
    $('#all-public')?.addEventListener('click', () => setAll('public'));
    $('#all-private')?.addEventListener('click', () => setAll('private'));
    $('#btn-save').addEventListener('click', save);
    if (!step.dataset.shown) { step.dataset.shown = '1'; step.scrollIntoView({ behavior: 'smooth' }); }
  }

  async function save() {
    if (!getToken()) return toast('먼저 연결하기에서 토큰을 넣어 주세요.', true);
    const { log, embedded, bytes, file, choices, replacements } = state;
    const result = await busy(async (progress) => {
      const id = newLogId();
      const now = new Date().toISOString();
      Object.assign(log, {
        id,
        title: $('#title').value.trim() || '제목 없음',
        subtitle: $('#subtitle').value.trim(),
        campaign: campaignField.get(),
        status: $('#status').value,
        gm: $('#gm').value.trim(),
        pl: $('#pl').value.trim(),
        startDate: $('#start').value,
        endDate: $('#end').value,
        cover: $('#cover-url').value.trim(),
        coverCredit: $('#cover-credit').value.trim(),
        readerFilters: {
          tabs: readerTabs(log).filter((t) => state.rf.tabs.has(t)),
          people: [...new Set(log.messages.map((m) => m.name).filter(Boolean))].filter((n) => state.rf.people.has(n)),
        },
        originalName: file.name,
        originalPath: `logs/${id}/original.${SOURCES[log.source].ext}`,
        createdAt: now,
      });
      const coverFile = $('#cover').files[0];
      log.coverShape = $('#cover-shape').value;
      if (coverFile) {
        if (!log.coverShape) log.coverShape = (await shapeOfFile(coverFile)) || 'portrait';
        const res = await storeImages([{ key: 'c', blob: coverFile, privacy: $('#cover-priv').value, name: coverFile.name }], progress);
        log.cover = res.c;
      } else if (log.cover && !log.coverShape) {
        log.coverShape = (await shapeOfUrl(log.cover)) || 'portrait';
      }
      // 지우기로 고른 이미지는 올리지 않고 로그에서 뺀다
      for (const ref of state.removed) { removeImage(log, ref); delete choices[ref]; delete replacements[ref]; }
      const r = await migrateImages(log, { embedded, choices, overrides: replacements, onProgress: progress });
      progress('로그를 보관하는 중…');
      await saveLog(log, '로그 추가', [{ path: log.originalPath, content: bytes }]);
      return { id, failed: r.failed };
    });
    if (!result) return;
    // 보관이 끝나면 바로 편집 화면으로
    if (result.failed) toast(`이미지 ${result.failed}개는 가져오지 못했어요. 편집 화면의 [이미지] 메뉴에서 파일로 채울 수 있어요.`, true);
    setTimeout(() => {
      location.href = `edit.html?id=${encodeURIComponent(result.id)}${result.failed ? '#images' : ''}`;
    }, result.failed ? 1500 : 0);
  }
}
