// 목록·이미지 화면 공통 도구: 검색, 노션식 필터 줄, 정렬, 카드 배치(한 줄 개수·크기)
//
// 필터 버튼을 누르면 필터 줄이 열리고, "+ 필터"로 속성(룰·상태…)을 더한다.
// 속성 칩을 누르면 체크박스 목록이 뜨고, 고른 값과 같은(또는 다른) 것만 남긴다.
import { esc } from '../parsers/common.js?v=2026.12.19-b';

const TAG_COLORS = 9;
const COLOR_NAMES = ['회색', '갈색', '주황', '노랑', '초록', '파랑', '보라', '분홍', '빨강'];
export function tagColor(v) {
  let h = 0;
  for (const ch of String(v)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h % TAG_COLORS;
}
export const tagHtml = (label, color) => `<span class="lt-tag t${color}">${esc(label)}</span>`;

// ---------- 떠 있는 작은 창 ----------
function popover(anchor, html, cls = '') {
  document.querySelector('.lt-pop')?.dispatchEvent(new Event('lt-close'));
  const pop = document.createElement('div');
  pop.className = `lt-pop ${cls}`;
  pop.innerHTML = html;
  document.body.appendChild(pop);
  const place = () => {
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left))}px`;
    pop.style.top = `${r.bottom + h + 8 < window.innerHeight ? r.bottom + 6 : Math.max(8, r.top - h - 6)}px`;
  };
  place();
  const close = () => {
    pop.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', key, true);
  };
  const outside = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  pop.addEventListener('lt-close', close);
  setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', key, true); }, 0);
  return { pop, close, place };
}

// cfg = {
//   key: 저장 이름, fields: [{ key, label, icon, values(item)→[값], name?(값)→보일 이름, color?(값)→0..8, order?: [값 순서] }],
//   sorts: [{ value, label, fn(a,b) }], search(item)→문자열, searchPlaceholder,
//   layout: { min: 1, max: 8, label }, extra: 도구줄 왼쪽에 넣을 html, onChange(),
//   meta: { [field]: { order: [값], colors: { 값: 0..8 } } }  ← 필터 안에서 고친 옵션 순서·색 (보관함에 저장)
//   onMetaChange(meta): 순서·색을 고쳤을 때
//   field.rename?: async (옛 값, 새 값) → 그 값을 쓰는 모든 데이터를 고친다 (있으면 옵션 편집에서 이름 바꾸기 가능)
// }
export function createListTools(root, cfg) {
  const KEY = `trpg-log:tools:${cfg.key}`;
  let st = { q: '', filters: [], sort: cfg.sorts[0].value, open: false, layout: {} };
  try { st = { ...st, ...JSON.parse(localStorage.getItem(KEY) || '{}'), q: '' }; } catch { /* 무시 */ }
  st.filters = (st.filters || []).filter((f) => cfg.fields.some((x) => x.key === f.key));
  if (!cfg.sorts.some((s) => s.value === st.sort)) st.sort = cfg.sorts[0].value;
  let items = [];
  let layoutKey = 'default';
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ ...st, q: undefined })); } catch { /* 무시 */ } };
  const field = (k) => cfg.fields.find((f) => f.key === k);
  const nameOf = (f, v) => (v === '' ? '(비어 있음)' : f.name ? f.name(v) : v);
  const meta = cfg.meta || {};
  const metaOf = (k) => (meta[k] ||= { order: [], colors: {} });
  const colorOf = (f, v) => {
    if (v === '') return 'x';
    const c = meta[f.key]?.colors?.[v];
    if (Number.isInteger(c)) return c;
    return f.color ? f.color(v) : tagColor(v);
  };
  const metaChanged = () => cfg.onMetaChange?.(meta);
  const valuesOf = (f, it) => { const v = f.values(it).filter((x) => x !== undefined && x !== null && x !== ''); return v.length ? v : ['']; };

  root.innerHTML = `
    <div class="lt-bar">
      <div class="lt-left">${cfg.extra || ''}</div>
      <div class="lt-tools">
        <input type="search" class="lt-q" placeholder="${esc(cfg.searchPlaceholder || '검색')}">
        <button type="button" class="lt-btn" data-lt="filter" title="필터"><i class="fa-solid fa-filter" aria-hidden="true"></i> 필터<span class="lt-count"></span></button>
        <button type="button" class="lt-btn" data-lt="sort" title="정렬"><i class="fa-solid fa-arrow-down-wide-short" aria-hidden="true"></i> 정렬</button>
        <button type="button" class="lt-btn" data-lt="layout" title="한 줄에 놓을 카드 수·카드 크기"><i class="fa-solid fa-table-cells-large" aria-hidden="true"></i> 배치</button>
      </div>
    </div>
    <div class="lt-filters" hidden></div>`;
  const q = root.querySelector('.lt-q');
  const row = root.querySelector('.lt-filters');

  function options(f) {
    const count = new Map();
    for (const it of items) for (const v of new Set(valuesOf(f, it))) count.set(v, (count.get(v) || 0) + 1);
    // 지금은 없는 값이라도 이미 골라 둔 것은 보여 준다
    for (const fl of st.filters) if (fl.key === f.key) for (const v of fl.values) if (!count.has(v)) count.set(v, 0);
    const list = [...count.keys()];
    // 필터 안에서 직접 정한 순서 → 기본 순서 → 가나다
    const ord = [...(meta[f.key]?.order || []), ...(f.order || []).filter((x) => !(meta[f.key]?.order || []).includes(x))];
    list.sort((a, b) => {
      if ((a === '') !== (b === '')) return a === '' ? 1 : -1;
      const ia = ord.indexOf(a); const ib = ord.indexOf(b);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      return String(nameOf(f, a)).localeCompare(String(nameOf(f, b)), 'ko', { numeric: true });
    });
    return list.map((v) => ({ v, n: count.get(v) }));
  }

  function chipText(fl) {
    const f = field(fl.key);
    if (!fl.values.length) return `${f.icon || ''} ${esc(f.label)}`;
    const names = fl.values.map((v) => nameOf(f, v));
    const shown = names.length > 2 ? `${names.slice(0, 2).join(', ')} 외 ${names.length - 2}` : names.join(', ');
    return `${f.icon || ''} ${esc(f.label)}${fl.not ? ' ≠' : ':'} <b>${esc(shown)}</b>`;
  }

  function drawRow() {
    const active = st.filters.filter((f) => f.values.length).length;
    root.querySelector('.lt-count').textContent = active ? ` ${active}` : '';
    root.querySelector('[data-lt=filter]').classList.toggle('on', st.open || active > 0);
    root.querySelector('[data-lt=sort]').classList.toggle('on', st.sort !== cfg.sorts[0].value);
    root.querySelector('[data-lt=sort]').innerHTML = `<i class="fa-solid fa-arrow-down-wide-short" aria-hidden="true"></i> ${st.sort !== cfg.sorts[0].value ? esc(cfg.sorts.find((s) => s.value === st.sort).label) : '정렬'}`;
    row.hidden = !st.open;
    row.innerHTML = `
      ${st.filters.map((fl, i) => `<button type="button" class="lt-chip${fl.values.length ? ' on' : ''}" data-i="${i}">${chipText(fl)} <span class="lt-caret"><i class="fa-solid fa-caret-down" aria-hidden="true"></i></span></button>`).join('')}
      ${st.filters.length < cfg.fields.length ? '<button type="button" class="lt-add" data-lt="add"><i class="fa-solid fa-plus" aria-hidden="true"></i> 필터</button>' : ''}
      ${st.filters.length ? '<button type="button" class="lt-reset" data-lt="reset">초기화</button>' : ''}`;
  }

  function changed() { save(); drawRow(); cfg.onChange?.(); }

  function openAdd(anchor) {
    const left = cfg.fields.filter((f) => !st.filters.some((x) => x.key === f.key));
    const { pop, close } = popover(anchor, `
      <input type="search" class="lt-pop-q" placeholder="필터 기준 찾기">
      <div class="lt-menu">${left.map((f) => `<button type="button" data-k="${f.key}">${f.icon || ''} ${esc(f.label)}</button>`).join('')}</div>`, 'lt-add-pop');
    const pq = pop.querySelector('.lt-pop-q');
    pq.focus();
    pq.addEventListener('input', () => pop.querySelectorAll('[data-k]').forEach((b) => { b.hidden = !b.textContent.includes(pq.value.trim()); }));
    pop.addEventListener('click', (e) => {
      const k = e.target.closest('[data-k]')?.dataset.k;
      if (!k) return;
      close();
      st.filters.push({ key: k, not: false, values: [] });
      st.open = true;
      changed();
      openChip(st.filters.length - 1);
    });
  }

  function openChip(i, startEditing = false) {
    const fl = st.filters[i];
    const f = field(fl.key);
    const anchor = row.querySelector(`.lt-chip[data-i="${i}"]`);
    const opts = options(f);
    const { pop, close } = popover(anchor, `
      <div class="lt-pop-head">
        <select class="lt-mode" title="고른 값과 같은 것만 / 다른 것만">
          <option value="is"${fl.not ? '' : ' selected'}>${esc(f.label)} 값과 동일한 데이터</option>
          <option value="not"${fl.not ? ' selected' : ''}>${esc(f.label)} 값과 다른 데이터</option>
        </select>
        <button type="button" class="lt-edit" title="옵션 순서·색 편집"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>
        <button type="button" class="lt-del" title="이 필터 지우기"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>
      </div>
      <input type="search" class="lt-pop-q" placeholder="옵션 찾기">
      <div class="lt-opts">${opts.length ? opts.map(({ v, n }) => `
        <label class="lt-opt" data-v="${esc(v)}"${v === '' ? '' : ' draggable="false"'}>
          <span class="lt-grip" title="끌어서 순서 바꾸기"><i class="fa-solid fa-grip-vertical" aria-hidden="true"></i></span>
          <input type="checkbox" value="${esc(v)}"${fl.values.includes(v) ? ' checked' : ''}>
          ${tagHtml(nameOf(f, v), colorOf(f, v))}<span class="lt-n">${n}</span>
          ${v === '' ? '' : `<span class="lt-edit-btns">
            ${f.rename ? '<button type="button" data-ren title="이름 바꾸기"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>' : ''}
            <button type="button" class="lt-dot t${colorOf(f, v)}" data-pal title="색 바꾸기"></button></span>`}
        </label>`).join('') : '<p class="hint">고를 값이 없어요.</p>'}</div>
      <p class="hint lt-edit-hint"><i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>를 끌어서 순서를, <i class="fa-solid fa-circle" aria-hidden="true"></i> 를 눌러 색을 바꿔요.${f.rename ? ' <i class="fa-solid fa-pen" aria-hidden="true"></i>을 누르면 이름을 바꿀 수 있고, 그 이름을 쓰는 모든 로그에 반영돼요.' : ''} 바꾼 순서·색은 필터와 카드(엔딩 도장 등)에 쓰이고 보관함에 저장돼요.</p>
      <div class="lt-pop-foot"><button type="button" class="btn small ghost" data-a="all">모두 선택</button><button type="button" class="btn small ghost" data-a="none">모두 해제</button></div>`, 'lt-chip-pop');
    const pq = pop.querySelector('.lt-pop-q');
    pq.focus();
    pq.addEventListener('input', () => pop.querySelectorAll('.lt-opt').forEach((l) => { l.hidden = !l.textContent.toLowerCase().includes(pq.value.trim().toLowerCase()); }));
    const sync = () => {
      fl.values = [...pop.querySelectorAll('.lt-opt input:checked')].map((x) => x.value);
      changed();
    };
    pop.addEventListener('change', (e) => {
      if (e.target.classList.contains('lt-mode')) { fl.not = e.target.value === 'not'; changed(); return; }
      if (e.target.type === 'checkbox') sync();
    });
    // ----- 옵션 순서·색 편집 -----
    const optsBox = pop.querySelector('.lt-opts');
    const currentOrder = () => [...optsBox.querySelectorAll('.lt-opt')].map((l) => l.dataset.v).filter((v) => v !== '');
    const saveOrder = () => { metaOf(f.key).order = currentOrder(); metaChanged(); cfg.onChange?.(); };
    const setEditing = (on) => {
      pop.classList.toggle('editing', on);
      optsBox.querySelectorAll('.lt-opt').forEach((l) => { if (l.dataset.v !== '') l.draggable = on; });
    };
    pop.querySelector('.lt-edit').addEventListener('click', () => setEditing(!pop.classList.contains('editing')));
    if (startEditing) setEditing(true);
    // ----- 옵션 이름 바꾸기: 그 값을 쓰는 모든 데이터에 반영 -----
    const startRename = (row) => {
      if (row.querySelector('.lt-ren-in')) return;
      const old = row.dataset.v;
      const tag = row.querySelector('.lt-tag');
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'lt-ren-in';
      input.value = old;
      tag.replaceWith(input);
      row.draggable = false;
      input.focus();
      input.select();
      let done = false;
      const restore = () => { input.replaceWith(tag); row.draggable = pop.classList.contains('editing'); };
      const commit = async () => {
        if (done) return;
        done = true;
        const nv = input.value.trim();
        if (!nv || nv === old) { restore(); return; }
        const exists = items.some((it) => valuesOf(f, it).includes(nv));
        if (exists && !confirm(`'${nv}'은(는) 이미 있어요. '${old}'을(를) '${nv}'(으)로 합칠까요?`)) { restore(); return; }
        input.disabled = true;
        try {
          await f.rename(old, nv);
        } catch (err) {
          restore();
          return;
        }
        // 순서·색 기억도 새 이름으로 옮기기
        const m = metaOf(f.key);
        m.order = [...new Set((m.order || []).map((x) => (x === old ? nv : x)))];
        if (Number.isInteger(m.colors[old]) && !Number.isInteger(m.colors[nv])) m.colors[nv] = m.colors[old];
        delete m.colors[old];
        for (const x of st.filters) if (x.key === f.key) x.values = [...new Set(x.values.map((y) => (y === old ? nv : y)))];
        metaChanged();
        close();
        changed();
        openChip(st.filters.indexOf(fl), true);
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done = true; restore(); }
      });
      input.addEventListener('blur', () => commit());
      input.addEventListener('click', (e) => e.preventDefault());
    };
    let dragEl = null;
    optsBox.addEventListener('dragstart', (e) => { dragEl = e.target.closest('.lt-opt'); dragEl?.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
    optsBox.addEventListener('dragover', (e) => {
      if (!dragEl) return;
      e.preventDefault();
      const over = e.target.closest('.lt-opt');
      if (!over || over === dragEl || over.dataset.v === '') return;
      const r = over.getBoundingClientRect();
      over.parentNode.insertBefore(dragEl, e.clientY < r.top + r.height / 2 ? over : over.nextSibling);
    });
    optsBox.addEventListener('dragend', () => { dragEl?.classList.remove('dragging'); dragEl = null; saveOrder(); });
    pop.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a) { pop.querySelectorAll('.lt-opt:not([hidden]) input').forEach((x) => { x.checked = a === 'all'; }); sync(); }
      if (e.target.closest('.lt-del')) { close(); st.filters.splice(i, 1); changed(); }
      const ren = e.target.closest('[data-ren]');
      if (ren) { e.preventDefault(); startRename(ren.closest('.lt-opt')); }
      const pal = e.target.closest('[data-pal]');
      if (pal) {
        e.preventDefault();
        const row = pal.closest('.lt-opt');
        const open = row.nextElementSibling?.classList.contains('lt-palette');
        optsBox.querySelectorAll('.lt-palette').forEach((x) => x.remove());
        if (!open) {
          const cur = colorOf(f, row.dataset.v);
          row.insertAdjacentHTML('afterend', `<div class="lt-palette">${Array.from({ length: 9 }, (_, k) => `<button type="button" class="lt-dot t${k}${k === cur ? ' on' : ''}" data-c="${k}" title="${COLOR_NAMES[k]}"></button>`).join('')}</div>`);
        }
      }
      const c = e.target.closest('.lt-palette [data-c]');
      if (c) {
        const row = c.closest('.lt-palette').previousElementSibling;
        const v = row.dataset.v;
        const k = Number(c.dataset.c);
        metaOf(f.key).colors[v] = k;
        row.querySelector('.lt-tag').className = `lt-tag t${k}`;
        row.querySelector('.lt-dot').className = `lt-dot t${k}`;
        c.closest('.lt-palette').remove();
        metaChanged();
        cfg.onChange?.();
      }
    });
  }

  function openSort(anchor) {
    const { pop, close } = popover(anchor, `
      <div class="lt-pop-title">정렬 기준</div>
      <div class="lt-menu">${cfg.sorts.map((s) => `<button type="button" data-s="${s.value}" class="${s.value === st.sort ? 'on' : ''}">${s.value === st.sort ? '<i class="fa-solid fa-check" aria-hidden="true"></i>' : '　'} ${esc(s.label)}</button>`).join('')}</div>`);
    pop.addEventListener('click', (e) => {
      const s = e.target.closest('[data-s]')?.dataset.s;
      if (!s) return;
      st.sort = s; close(); changed();
    });
  }

  // 배치: 한 줄에 놓을 카드 수(0 = 화면 너비에 맞춰 자동)와 카드 크기(%)
  const lay = () => ({ cols: 0, size: 100, ...(st.layout?.[layoutKey] || {}) });
  function openLayout(anchor) {
    const L = cfg.layout || {};
    const max = L.max || 8;
    const { pop } = popover(anchor, `
      <div class="lt-pop-title">한 줄에 놓을 카드 ${L.label ? `<small>(${esc(L.label)})</small>` : ''}</div>
      <div class="lt-cols">${[0, ...Array.from({ length: max - (L.min || 1) + 1 }, (_, k) => k + (L.min || 1))].map((n) => `<button type="button" data-c="${n}">${n || '자동'}</button>`).join('')}</div>
      <div class="lt-pop-title">카드 크기 <b class="lt-size-v"></b></div>
      <input type="range" class="lt-size" min="60" max="180" step="5">
      <p class="hint lt-note"></p>
      <div class="lt-pop-foot"><button type="button" class="btn small ghost" data-a="reset">처음대로</button></div>`, 'lt-layout-pop');
    const draw = () => {
      const l = lay();
      pop.querySelectorAll('[data-c]').forEach((b) => b.classList.toggle('on', Number(b.dataset.c) === l.cols));
      pop.querySelector('.lt-size').value = l.size;
      pop.querySelector('.lt-size-v').textContent = `${l.size}%`;
      pop.querySelector('.lt-note').textContent = l.cols
        ? `한 줄에 ${l.cols}개씩 놓아요. 화면이 좁으면 카드가 작아져요.`
        : '화면 너비에 들어가는 만큼 놓아요.';
    };
    const set = (patch) => { st.layout = { ...(st.layout || {}), [layoutKey]: { ...lay(), ...patch } }; draw(); save(); cfg.onChange?.(); };
    draw();
    pop.addEventListener('click', (e) => {
      const c = e.target.closest('[data-c]')?.dataset.c;
      if (c !== undefined) set({ cols: Number(c) });
      if (e.target.dataset.a === 'reset') set({ cols: 0, size: 100 });
    });
    pop.addEventListener('input', (e) => { if (e.target.classList.contains('lt-size')) set({ size: Number(e.target.value) }); });
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lt], .lt-chip');
    if (!b) return;
    if (b.classList.contains('lt-chip')) return openChip(Number(b.dataset.i));
    const a = b.dataset.lt;
    if (a === 'filter') {
      st.open = !st.open;
      changed();
      if (st.open && !st.filters.length) openAdd(row.querySelector('.lt-add'));
    }
    if (a === 'add') openAdd(b);
    if (a === 'reset') { st.filters = []; changed(); }
    if (a === 'sort') openSort(b);
    if (a === 'layout') openLayout(b);
  });
  q.addEventListener('input', () => { st.q = q.value; cfg.onChange?.(); });
  drawRow();

  return {
    setItems(list) { items = list; drawRow(); },
    // 여러 보기(포스터형/티켓형)마다 배치를 따로 기억한다
    setLayoutKey(k) { layoutKey = k; },
    apply(list = items) {
      const term = st.q.trim().toLowerCase();
      let out = list.filter((it) => {
        if (term && !(cfg.search(it) || '').toLowerCase().includes(term)) return false;
        for (const fl of st.filters) {
          if (!fl.values.length) continue;
          const hit = valuesOf(field(fl.key), it).some((v) => fl.values.includes(v));
          if (hit === fl.not) return false;
        }
        return true;
      });
      const s = cfg.sorts.find((x) => x.value === st.sort);
      if (s?.fn) out = [...out].sort(s.fn);
      return out;
    },
    // 옵션의 색 번호 (0~8) — 카드에서 같은 색을 쓸 때 (예: 엔딩 도장)
    optionColor(fieldKey, v) { const f = field(fieldKey); return f ? colorOf(f, v) : tagColor(v); },
    // 카드 상자에 배치 적용
    applyLayout(box) {
      const l = lay();
      box.style.setProperty('--s', l.size / 100);
      box.style.setProperty('--cols', l.cols || 1);
      box.classList.toggle('fixed-cols', !!l.cols);
    },
  };
}
