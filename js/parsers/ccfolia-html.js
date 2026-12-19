// 코코포리아 HTML 로그 (ログ出力 → 전체 로그)
// <p style="color:#e0e0e0;">
//   <span> [main]</span>
//   <span>캐릭터 이름</span> :
//   <span>
//     2D100 (2D100) ＞ 66[19,47] ＞ 66
//   </span>
// </p>
// 본문의 줄바꿈은 <br>이 아니라 실제 줄바꿈 문자로 들어 있다.
import { textToHtml, styleColor, classifyRoll, decodeEntities, brToNewline, textWithBreaks } from './common.js?v=2026.12.19-b';
import { EMBED_PREFIX } from './ccfolia-json.js?v=2026.12.19-b';

export function isCcfoliaHtml(doc) {
  if (isCcfoliaHtmlV2(doc)) return true;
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
  return { body: m[1].trim(), roll: { result: brToNewline(m[2]).trim(), secret: false, ...classifyRoll(decodeEntities(m[2])) } };
}

export function parseCcfoliaHtml(doc) {
  if (isCcfoliaHtmlV2(doc)) return parseCcfoliaHtmlV2(doc);
  const messages = [];
  doc.querySelectorAll('p').forEach((p) => {
    const spans = [...p.children].filter((c) => c.tagName === 'SPAN');
    if (spans.length < 3) return;
    const tab = spans[0].textContent.trim().replace(/^\[|\]$/g, '').trim();
    const name = decodeEntities(spans[1].textContent).trim();
    const raw = spans.slice(2).map((s) => textWithBreaks(s)).join('\n')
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

// ---------- 새 형식 (2026년 무렵부터의 HTML 내보내기) ----------
// <main class="message-list">
//   <article class="message [system]" data-channel="main|info|other|…">
//     <span class="avatar avatar-image-0"></span> 또는 <span class="avatar-spacer"></span>
//     <div class="message-content">
//       <div class="message-header">
//         <span class="speaker" style="--speaker-color:#e0e0e0">이름</span>
//         <time class="timestamp" datetime="2026-…Z">…</time>
//         <span class="channel-name">[메인]</span> <span class="edited">[편집 완료]</span>
//       </div>
//       <div class="message-text">본문 (줄바꿈은 실제 줄바꿈 문자)</div>
//       <span class="roll-result success|failure|critical|fumble">(1D100) ＞ 10</span>
//     </div>
//   </article>
// 아바타 그림은 <style> 안의 .avatar-image-N { background-image: url("data:…") } 에 들어 있다.
export function isCcfoliaHtmlV2(doc) {
  return !!doc.querySelector('article.message .message-text');
}

const KNOWN_CHANNELS = ['main', 'info', 'other'];

export function parseCcfoliaHtmlV2(doc) {
  // 아바타: 클래스 이름 → 파일 안에 든 그림
  const embedded = {};
  const avatarOf = {};
  const css = [...doc.querySelectorAll('style')].map((st) => st.textContent).join('\n');
  const re = /\.(avatar-image-[\w-]+)\s*\{[^}]*?background-image\s*:\s*url\(\s*(["']?)([^"')]+)\2\s*\)/g;
  for (let m; (m = re.exec(css));) {
    const [, cls, , url] = m;
    if (/^https?:/i.test(url)) { avatarOf[cls] = url; continue; }
    const key = `html-${cls}`;
    embedded[key] = url;
    avatarOf[cls] = EMBED_PREFIX + key;
  }

  const messages = [];
  doc.querySelectorAll('article.message').forEach((art) => {
    const textEl = art.querySelector('.message-text');
    const raw = textWithBreaks(textEl).replace(/\s+$/, '');
    const label = (art.querySelector('.channel-name')?.textContent || '').trim().replace(/^\[|\]$/g, '').trim();
    const ch = art.dataset.channel || '';
    // 기본 탭(main·info·other)은 코코포리아 JSON과 같은 이름으로, 직접 만든 탭은 화면에 보이던 이름으로
    const tab = KNOWN_CHANNELS.includes(ch) ? ch : (label || ch || 'main');
    const timeEl = art.querySelector('time.timestamp');
    const ts = timeEl?.getAttribute('datetime') ? Date.parse(timeEl.getAttribute('datetime')) : NaN;

    if (art.classList.contains('system')) {
      if (!raw) return;
      messages.push({ tab, name: 'system', color: '', avatar: '', text: textToHtml(raw), roll: null, type: 'system', time: timeEl?.textContent.trim() || '', timestamp: Number.isFinite(ts) ? ts : null });
      return;
    }

    const speaker = art.querySelector('.speaker');
    const name = decodeEntities(speaker?.textContent || '').trim();
    const color = ((speaker?.getAttribute('style') || '').match(/--speaker-color\s*:\s*([^;]+)/i) || [])[1]?.trim() || '';
    const avEl = art.querySelector('.avatar');
    const avCls = avEl ? [...avEl.classList].find((c) => c.startsWith('avatar-image-')) : null;
    const rollEl = art.querySelector('.roll-result');
    let roll = null;
    if (rollEl) {
      const result = brToNewline(textWithBreaks(rollEl)).trim();
      const c = rollEl.classList;
      const guess = classifyRoll(result);
      roll = {
        result,
        secret: false,
        critical: c.contains('critical') || guess.critical,
        fumble: c.contains('fumble') || guess.fumble,
        success: c.contains('success') || c.contains('critical') || guess.success,
        failure: c.contains('failure') || c.contains('fumble') || guess.failure,
      };
    }
    if (!raw && !roll && !name) return;
    messages.push({
      tab,
      name,
      color,
      avatar: avCls ? avatarOf[avCls] || '' : '',
      text: textToHtml(raw),
      roll,
      type: roll ? 'roll' : /^(system|システム|시스템)$/i.test(name) ? 'system' : 'talk',
      time: timeEl?.textContent.trim() || '',
      timestamp: Number.isFinite(ts) ? ts : null,
    });
  });
  return { messages, embedded };
}
