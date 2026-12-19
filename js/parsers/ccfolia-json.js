// 코코포리아 JSON 로그
// { messages: [{ name, color, text, type, extend: { roll: {...} }, channel, channelName,
//                createdAt, iconImage }], images: { 해시: "data:image/png;base64,..." } }
// 아이콘은 iconImage(해시) → images[해시] 로 연결된다.
import { textToHtml, decodeEntities, brToNewline } from './common.js?v=2026.12.19-b';

export const EMBED_PREFIX = 'ccfolia-img:';

export function isCcfoliaJson(data) {
  return !!data && Array.isArray(data.messages)
    && data.messages.some((m) => m && ('channel' in m || 'extend' in m || 'iconImage' in m));
}

export function parseCcfoliaJson(data) {
  const embedded = {};
  for (const [key, value] of Object.entries(data.images || {})) {
    if (typeof value === 'string') embedded[key] = value;
  }

  const iconRef = (icon) => {
    if (!icon) return '';
    if (/^https?:/i.test(icon)) return icon;
    const v = embedded[icon];
    if (v && /^https?:/i.test(v)) return v;       // 이미지 주소가 직접 들어 있는 경우
    return EMBED_PREFIX + icon;                    // 파일 안에 들어 있는 이미지
  };

  const messages = data.messages.filter(Boolean).map((m) => {
    const r = m.extend?.roll;
    const roll = r ? {
      result: brToNewline(String(r.result ?? '')).trim(),
      secret: !!r.secret,
      success: !!r.success,
      failure: !!r.failure,
      critical: !!r.critical,
      fumble: !!r.fumble,
    } : null;
    return {
      tab: m.channelName || m.channel || 'main',
      name: decodeEntities(m.name || ''),
      color: m.color || '',
      avatar: iconRef(m.iconImage),
      text: textToHtml(String(m.text ?? '').replace(/\s+$/, '')),
      roll,
      type: roll ? 'roll' : m.type === 'system' ? 'system' : 'talk',
      time: '',
      timestamp: typeof m.createdAt === 'number' ? m.createdAt : null,
    };
  });

  return { messages, embedded };
}
