// 코코포리아 HTML 로그 (ログ出力 → 전체 로그)
// <p style="color:#e0e0e0;">
//   <span> [main]</span>
//   <span>캐릭터 이름</span> :
//   <span>
//     2D100 (2D100) ＞ 66[19,47] ＞ 66
//   </span>
// </p>
// 본문의 줄바꿈은 <br>이 아니라 실제 줄바꿈 문자로 들어 있다.
import { textToHtml, styleColor, classifyRoll } from './common.js';

export function isCcfoliaHtml(doc) {
  if (/ccfolia/i.test(doc.title || '')) return true;
  return [...doc.querySelectorAll('p')].slice(0, 30).some((p) => {
    const spans = [...p.children].filter((c) => c.tagName === 'SPAN');
    return spans.length >= 3 && /^\s*\[[^\]]*\]\s*$/.test(spans[0].textContent);
  });
}

// "명령 (정규화된 식) ＞ … ＞ 결과" 를 명령과 결과로 나눈다.
const MULTI_RE = /^([^\n]*?\S) +(#1\n[\s\S]*＞[\s\S]*)$/;   // 반복 굴림 (x2 등)
const ROLL_RE = /^([^\n]*?\S) +(\([^\n]*?\) *＞[\s\S]*)$/;   // 일반 굴림
export function splitRoll(text) {
  const m = text.match(MULTI_RE) || text.match(ROLL_RE);
  if (!m) return { body: text, roll: null };
  return { body: m[1].trim(), roll: { result: m[2].trim(), secret: false, ...classifyRoll(m[2]) } };
}

export function parseCcfoliaHtml(doc) {
  const messages = [];
  doc.querySelectorAll('p').forEach((p) => {
    const spans = [...p.children].filter((c) => c.tagName === 'SPAN');
    if (spans.length < 3) return;
    const tab = spans[0].textContent.trim().replace(/^\[|\]$/g, '').trim();
    const name = spans[1].textContent.trim();
    const raw = spans.slice(2).map((s) => s.textContent).join('\n')
      .replace(/^\s*\n/, '').replace(/^[ \t]+/, '').replace(/\s+$/, '');
    if (!raw && !name) return;
    const { body, roll } = splitRoll(raw);
    messages.push({
      tab: tab || 'main',
      name,
      color: styleColor(p),
      avatar: '',
      text: textToHtml(body),
      roll,
      type: roll ? 'roll' : /^(system|システム|시스템)$/i.test(name) ? 'system' : 'talk',
      time: '',
      timestamp: null,
    });
  });
  return { messages, embedded: {} };
}
