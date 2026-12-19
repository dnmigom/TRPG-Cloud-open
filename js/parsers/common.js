// 파서 공통 도구

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 로그 파일 안에서 이미 한 번 바뀌어 들어온 기호(&gt; &lt; &amp; 등)를 원래 글자로 되돌린다.
// (코코포리아 파일에 따라 부등호가 &gt; 상태로 들어 있어서, 그대로 두면 화면에 "&gt;"가 보여요)
const ENTITY = /&(?:(gt|lt|amp|quot|apos|nbsp)|#(\d+)|#x([0-9a-f]+));/gi;
const NAMED = { gt: '>', lt: '<', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0' };
export function decodeEntities(s) {
  let out = String(s ?? '');
  for (let i = 0; i < 3 && ENTITY.test(out); i++) {
    ENTITY.lastIndex = 0;
    out = out.replace(ENTITY, (all, name, dec, hex) => (name ? NAMED[name.toLowerCase()]
      : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16))));
  }
  return out;
}

// 글자로 들어 있는 줄바꿈 태그(<br>, <br/>, &lt;br&gt; 등)를 실제 줄바꿈 문자로
export const BR_TEXT = /<br\s*\/?>/gi;
export const brToNewline = (s) => decodeEntities(s).replace(BR_TEXT, '\n');

// 일반 텍스트 → HTML (줄바꿈 유지)
export const textToHtml = (s) => esc(brToNewline(s)).replace(/\r?\n/g, '<br>');

// 요소의 글자를 꺼내되 <br> 태그 자리는 줄바꿈으로 (textContent만 쓰면 줄이 붙어 버려요)
export function textWithBreaks(el) {
  if (!el) return '';
  const c = el.cloneNode(true);
  c.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return c.textContent;
}

const REMOVE_TAGS = 'script,style,link,meta,iframe,object,embed,form,input,button,textarea,select,noscript,base';

// 로그 안의 HTML에서 위험하거나 불필요한 것을 걷어낸다.
// stripClassStyles: class가 붙은 요소(플랫폼이 만든 부분)의 인라인 스타일은 지우고,
//                   class 없는 요소(사용자가 꾸민 글씨)의 스타일은 남긴다.
export function sanitizeHTML(html, { baseUrl = '', stripClassStyles = false } = {}) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.replace(/<!--[\s\S]*?-->/g, '');
  tpl.content.querySelectorAll(REMOVE_TAGS).forEach((n) => n.remove());
  tpl.content.querySelectorAll('*').forEach((el) => {
    if (stripClassStyles && el.hasAttribute('class')) el.removeAttribute('style');
    el.removeAttribute('id');
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) { el.removeAttribute(attr.name); continue; }
      if (name === 'href' || name === 'src') {
        const v = attr.value.trim();
        if (/^javascript:/i.test(v)) { el.removeAttribute(attr.name); continue; }
        if (baseUrl && v && !/^(https?:|data:|#|mailto:|private:|ccfolia-img:)/i.test(v)) {
          try { el.setAttribute(attr.name, new URL(v, baseUrl).href); } catch { /* 무시 */ }
        }
      }
    }
  });
  return tpl.innerHTML;
}

// HTML 들여쓰기용 줄바꿈·공백 정리 (Roll20용: 실제 줄바꿈은 <br>로 들어 있음)
export function collapseWhitespace(html) {
  return html
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s*<br\s*\/?>\s*/gi, '<br>')
    .replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, '')
    .trim();
}

export function absUrl(url, baseUrl) {
  if (!url) return '';
  if (/^(https?:|data:)/i.test(url)) return url;
  try { return new URL(url, baseUrl).href; } catch { return url; }
}

export function styleColor(el) {
  const m = (el.getAttribute('style') || '').match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
  return m ? m[1].trim() : '';
}

// 코코포리아 주사위 결과에서 성공/실패 판정 읽기
const CRIT = /(決定的成功|クリティカル|スペシャル|大成功|크리티컬|대성공|결정적 성공|스페셜)/;
const FUMBLE = /(致命的失敗|ファンブル|大失敗|펌블|대실패|치명적 실패)/;
export function classifyRoll(result) {
  const lastLine = result.trim().split('\n').pop();
  const last = lastLine.split('＞').pop();
  const critical = CRIT.test(last);
  const fumble = FUMBLE.test(last);
  return {
    critical,
    fumble,
    success: !fumble && (critical || /(成功|성공)/.test(last)),
    failure: !critical && (fumble || /(失敗|실패)/.test(last)),
  };
}
