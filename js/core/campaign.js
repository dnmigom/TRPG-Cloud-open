// 룰 고르기: 이미 쓴 룰에서 고르거나, 새로 적기
import { esc } from '../parsers/common.js?v=2026.12.14-a';

const NEW = '__new__';

export function campaignFieldHtml(current, existing) {
  const list = [...new Set(existing.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  const isNew = current && !list.includes(current);
  return `
    <div class="campaign-field">
      <select class="cf-select">
        <option value="">룰 없음</option>
        ${list.length ? `<optgroup label="이미 쓴 룰">${list.map((c) => `<option value="${esc(c)}"${c === current ? ' selected' : ''}>${esc(c)}</option>`).join('')}</optgroup>` : ''}
        <option value="${NEW}"${isNew ? ' selected' : ''}>＋ 새 룰 직접 적기…</option>
      </select>
      <input type="text" class="cf-new" placeholder="새 룰 이름 (예: CoC, 인세인)" value="${isNew ? esc(current) : ''}"${isNew ? '' : ' hidden'}>
    </div>`;
}

// onChange(값)은 고르거나 새 이름을 다 적었을 때 불린다. get()으로 지금 값을 읽을 수 있다.
export function bindCampaignField(root, onChange = () => {}) {
  const sel = root.querySelector('.cf-select');
  const inp = root.querySelector('.cf-new');
  const get = () => (sel.value === NEW ? inp.value.trim() : sel.value);
  sel.addEventListener('change', () => {
    inp.hidden = sel.value !== NEW;
    if (sel.value === NEW) inp.focus();
    else onChange(get());
  });
  inp.addEventListener('change', () => onChange(get()));
  return { get };
}
