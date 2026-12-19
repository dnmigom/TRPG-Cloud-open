// Roll20 채팅 HTML
// 채팅 아카이브를 저장한 페이지, 또는 채팅을 복사해서 붙여 넣은 HTML 조각 모두 지원.
// 각 메시지는 <div class="message general|rollresult|emote|desc|private ...">이고,
// 같은 사람이 연달아 말하면 이름(.by)과 아바타가 생략된다.
import { sanitizeHTML, collapseWhitespace, absUrl } from './common.js?v=2026.12.18-f';

const ROLL20_BASE = 'https://app.roll20.net/';
const JUNK = ':scope > .spacer, :scope > .avatar, :scope > .tstamp, :scope > .by, .flyout, .backing, .clear';

export function isRoll20(doc) {
  return !!doc.querySelector('div.message.general, div.message.rollresult, div.message.desc, div.message.emote, div.message .by, #textchat');
}

// /desc 로 쓴 문장을 모아 둘 캐릭터 이름
export const DESC_NAME = 'desc';
// 말한 사람 없이 쓴 감정 표현(/emas 등)을 모아 둘 캐릭터 이름
export const EMAS_NAME = 'emas';

export function parseRoll20(doc) {
  const messages = [];
  const avatarByName = {};
  let lastName = '';

  doc.querySelectorAll('div.message').forEach((m) => {
    const cls = m.classList;
    const type = cls.contains('emote') ? 'emote'
      : cls.contains('desc') ? 'desc'
      : cls.contains('rollresult') ? 'roll'
      : cls.contains('private') ? 'whisper'
      : 'talk';

    const by = m.querySelector(':scope > .by');
    let name = by ? by.textContent.trim().replace(/:\s*$/, '').trim() : '';
    const img = m.querySelector(':scope > .avatar img');
    let avatar = img ? absUrl(img.getAttribute('src'), ROLL20_BASE) : '';
    const time = m.querySelector(':scope > .tstamp')?.textContent.trim() || '';

    if (!name && type !== 'desc' && type !== 'emote') name = lastName;
    if (name && avatar) avatarByName[name] = avatar;
    if (name && !avatar && type !== 'desc') avatar = avatarByName[name] || '';

    const clone = m.cloneNode(true);
    clone.querySelectorAll(JUNK).forEach((n) => n.remove());
    const text = collapseWhitespace(sanitizeHTML(clone.innerHTML, { baseUrl: ROLL20_BASE, stripClassStyles: true }));
    if (!text) return;

    if (name && type !== 'desc' && type !== 'emote') lastName = name;

    // /emas: 말한 사람·아바타 없는 감정 표현 → desc처럼 "emas" 한 캐릭터로 (아바타가 있는 /em은 그대로)
    const emas = type === 'emote' && !name && !img;
    messages.push({
      tab: type === 'whisper' ? 'whisper' : 'main',
      name: type === 'desc' ? DESC_NAME : emas ? EMAS_NAME : name,   // /desc 문장은 코코포리아 system처럼 하나의 캐릭터로
      color: '',
      avatar: type === 'desc' ? '' : avatar,
      text,
      roll: null,
      type,
      time,
      timestamp: null,
      mine: cls.contains('you'),   // 로그를 내보낸 사람(나)의 메시지
    });
  });
  // 아바타가 뒤에서야 처음 나온 사람도 앞쪽 메시지에 아바타를 채워 준다.
  for (const m of messages) {
    if (!m.avatar && m.name && m.type !== 'emote') m.avatar = avatarByName[m.name] || '';
  }
  return { messages, embedded: {} };
}
