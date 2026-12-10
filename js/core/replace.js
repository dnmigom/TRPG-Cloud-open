// 찾아 바꾸기: 대사 HTML 안의 "글자"만 바꾸고 태그·꾸밈은 건드리지 않는다.

function textNodes(root) {
  const out = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) out.push(w.currentNode);
  return out;
}

function countStr(s, term) {
  if (!term) return 0;
  let n = 0;
  let i = s.indexOf(term);
  while (i !== -1) { n++; i = s.indexOf(term, i + term.length); }
  return n;
}

export const countInText = (s, term) => countStr(s || '', term);
export function replaceInText(s, term, rep, nth = null) {
  let seen = 0;
  return (s || '').split(term).reduce((acc, part, i, arr) => {
    if (i === arr.length - 1) return acc + part;
    const r = nth === null || seen === nth ? rep : term;
    seen++;
    return acc + part + r;
  }, '');
}

export function countInHtml(html, term) {
  if (!term || !html || !html.includes(term.slice(0, 1))) return 0;
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  return textNodes(tpl.content).reduce((a, t) => a + countStr(t.nodeValue, term), 0);
}

// n번째(0부터) 하나만 바꾸기. nth가 없으면 전부.
export function replaceInHtml(html, term, rep, nth = null) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  let seen = 0;
  let changed = 0;
  for (const t of textNodes(tpl.content)) {
    const v = t.nodeValue;
    if (!v.includes(term)) continue;
    let out = '';
    let pos = 0;
    let i = v.indexOf(term);
    while (i !== -1) {
      out += v.slice(pos, i);
      if (nth === null || seen === nth) { out += rep; changed++; } else out += term;
      seen++;
      pos = i + term.length;
      i = v.indexOf(term, pos);
    }
    t.nodeValue = out + v.slice(pos);
    if (nth !== null && changed) break;
  }
  return { html: tpl.innerHTML, changed };
}

// 화면에 그려진 대사에서 찾은 곳을 <mark>로 표시
export function highlight(root, term) {
  if (!term) return;
  root.querySelectorAll('.msg-text, .roll-result, .blk-section span').forEach((el) => {
    for (const t of textNodes(el)) {
      const v = t.nodeValue;
      if (!v.includes(term)) continue;
      const frag = document.createDocumentFragment();
      let pos = 0;
      let i = v.indexOf(term);
      while (i !== -1) {
        frag.append(v.slice(pos, i));
        const mk = document.createElement('mark');
        mk.className = 'fr-hit';
        mk.textContent = term;
        frag.append(mk);
        pos = i + term.length;
        i = v.indexOf(term, pos);
      }
      frag.append(v.slice(pos));
      t.replaceWith(frag);
    }
  });
}
