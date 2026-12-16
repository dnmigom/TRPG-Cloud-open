// 올린 파일이 어떤 로그인지 판별해서 공통 형식으로 바꾼다.
// 새 형식을 지원하려면 파서 파일을 만들고 parseLogFile 안에 한 줄 추가하면 된다.
import { isCcfoliaHtml, parseCcfoliaHtml } from './ccfolia-html.js?v=2026.12.16-e';
import { isCcfoliaJson, parseCcfoliaJson } from './ccfolia-json.js?v=2026.12.16-e';
import { isRoll20, parseRoll20 } from './roll20.js?v=2026.12.16-e';
import { normalizeLog } from '../core/model.js?v=2026.12.16-e';

export const SOURCES = {
  'ccfolia-json': { label: '코코포리아 · JSON', ext: 'json' },
  'ccfolia-html': { label: '코코포리아 · HTML', ext: 'html' },
  'roll20-html': { label: 'Roll20 · HTML', ext: 'html' },
};

export function decodeBytes(input) {
  if (typeof input === 'string') return input;
  let text = new TextDecoder('utf-8').decode(input);
  const m = text.slice(0, 3000).match(/<meta[^>]+charset=["']?([\w-]+)/i);
  if (m && !/^utf-?8$/i.test(m[1])) {
    try { text = new TextDecoder(m[1]).decode(input); } catch { /* UTF-8 유지 */ }
  }
  return text.replace(/^﻿/, '');
}

// 반환: { log, embedded }  (embedded: 코코포리아 JSON 안에 든 이미지. log.json에는 저장하지 않음)
export function parseLogFile(input, fileName = '') {
  const text = decodeBytes(input);
  let source = null;
  let parsed = null;

  if (/\.json$/i.test(fileName) || /^\s*[{[]/.test(text)) {
    let data = null;
    try { data = JSON.parse(text); } catch { /* JSON이 아님 */ }
    if (data && isCcfoliaJson(data)) { source = 'ccfolia-json'; parsed = parseCcfoliaJson(data); }
    else if (data) throw new Error('코코포리아 로그 JSON 형식이 아니에요.');
  }
  if (!source) {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    if (isRoll20(doc)) { source = 'roll20-html'; parsed = parseRoll20(doc); }
    else if (isCcfoliaHtml(doc)) { source = 'ccfolia-html'; parsed = parseCcfoliaHtml(doc); }
  }
  if (!source) throw new Error('코코포리아(HTML·JSON) 또는 Roll20(HTML) 로그를 찾지 못했어요.');
  if (!parsed.messages.length) throw new Error('메시지를 하나도 찾지 못했어요.');

  const messages = parsed.messages.map((m, i) => ({ id: i, kind: 'message', hidden: false, ...m }));
  const tabs = [...new Set(messages.map((m) => m.tab).filter(Boolean))];   // 순서는 normalizeLog에서 main·info·other 순으로

  return {
    embedded: parsed.embedded,
    log: normalizeLog({
      version: 3,
      source,
      sourceLabel: SOURCES[source].label,
      messages,
      tabs,
      speakers: {},       // 등장인물별 덮어쓰기 설정 { 이름: { color, avatar } }
      imageMap: {},       // 원래 이미지 → 보관된 이미지
      imagePrivacy: {},   // 원래 이미지 → 'public' | 'private'
      failedImages: [],   // 자동 보관에 실패한 원래 이미지
    }),
  };
}
