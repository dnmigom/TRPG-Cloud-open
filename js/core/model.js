// 로그 데이터 모양과 기본값
//
// log.messages 의 블록 종류 (kind)
//   message  일반 메시지          { id, kind, tab, name, color, avatar, text, roll, type, time, timestamp, hidden, mine }
//   section  분할(섹션 제목)      { id, kind, title }
//   image    삽화                 { id, kind, src, width, unit }
//   bgm      유튜브 BGM           { id, kind, url, title }
//
// log.speakers[이름]     { color, avatar, visible }  등장인물 설정 (비어 있으면 원래 값, visible:false면 출력에서 빠짐)
// log.narrators          [{ name, style, split }]  나레이션 캐릭터 (여러 명, 캐릭터마다 출력 방식, 메인·비밀 탭에서 적용)
// log.tabSettings[탭]    { label, type, color, textColor, bold, italic, visible }
// log.tabOptions         { showNameOn, 탭 종류별 showName, mergeSpeaker, mergeTab }
// log.design             보기 설정
// log.readerFilters      { tabs: [...], people: [...] }  읽기 화면에 필터 버튼으로 보여 줄 탭·인물 (편집기에서 고름)

export const TAB_TYPES = { main: '메인', chat: '잡담', info: '정보', secret: '비밀' };

// 로그 상태
export const STATUSES = { planned: '예정', ongoing: '진행 중', ended: '엔딩', replay: '다회차', dropped: '파기' };

// 로그 정보 (목록 카드·읽기 화면 머리말에 쓰임)
//   subtitle  부제목 (선택)      cover  대표 이미지 ref      coverShape  'portrait'(세로형) | 'landscape'(가로형)
//   gm        GM 이름              pl     PL 이름들 (쉼표로 구분)
//   startDate / endDate  'YYYY-MM-DD'      status  STATUSES의 키 ('' = 표시 안 함)
export const INFO_FIELDS = ['subtitle', 'cover', 'coverShape', 'coverCredit', 'gm', 'pl', 'startDate', 'endDate', 'status'];

export function guessTabType(name = '') {
  if (/잡담|chat|other|雑談|余談/i.test(name)) return 'chat';
  if (/정보|info|情報/i.test(name)) return 'info';
  if (/비밀|secret|秘密|ひみつ|whisper|귓속말/i.test(name)) return 'secret';
  return 'main';
}

export const DEFAULT_TAB_OPTIONS = {
  showName: { main: false, chat: false, info: false, secret: true },
  mergeSpeaker: { main: true, chat: false, info: false, secret: true },
  mergeTab: { main: false, chat: false, info: true, secret: true },
};

export function defaultDesign(source = '') {
  const roll20 = source.startsWith('roll20');
  return {
    theme: roll20 ? 'light' : '',  // '' = 보는 사람 설정을 따름
    dividers: true,                // 메시지 사이 구분선
    grayChat: true,                // 잡담 탭 글자 회색 통일
    hideAvatar: false,             // 스탠딩(아바타) 숨김
    faceCrop: false,               // 얼굴 위주 크롭 (위쪽 1:1)
    avatarNoBg: false,             // 스탠딩 배경 숨김
    font: '',                      // '' = 기본 글꼴
    fontSize: 15,
    mineGray: false,               // (Roll20) 내 메시지 색 통일
    tableFit: false,               // (Roll20) 표 너비 최적화
    r20Theme: '',                  // (Roll20) '' = 기본 모양, 'tistory' = 티스토리 테마(티알 스타일 커스텀)와 같은 모양
    r20Vars: { ...R20_THEME_VARS },  // (Roll20) 티스토리 테마의 색 변수
  };
}

// 티스토리 테마(티알 스타일 커스텀)에서 쓰는 CSS 변수와 처음 값.
// 실제 값은 편집기 디자인 메뉴에서 테마의 변수를 붙여 넣거나 색을 골라 바꿀 수 있어요.
export const R20_THEME_VARS = {
  'general1-bg': '#ffffff', 'general1-txt': '#333333',   // 일반 메시지
  'general2-bg': '#f4f4f4', 'general2-txt': '#333333',   // 내 메시지 (.you)
  'em-bg': '#f5e4d3', 'em-txt': '#653e10',               // 감정 표현 (emote · emas)
  'desc-bg': '#ffffff', 'desc-txt': '#333333',           // 묘사 (desc)
  'divider-bg': '#dddddd',                               // 구분선·아바타 바탕
};
export const R20_VAR_LABELS = {
  'general1-bg': '일반 메시지 배경', 'general1-txt': '일반 메시지 글자',
  'general2-bg': '내 메시지 배경', 'general2-txt': '내 메시지 글자',
  'em-bg': '감정 표현(emote) 배경', 'em-txt': '감정 표현 글자',
  'desc-bg': '묘사(desc) 배경', 'desc-txt': '묘사 글자',
  'divider-bg': '구분선',
};

export const FONTS = [
  { value: '', label: '기본 글꼴' },
  { value: 'Noto Sans KR', label: 'Noto Sans KR (본고딕)' },
  { value: 'Noto Serif KR', label: 'Noto Serif KR (본명조)' },
  { value: 'Nanum Gothic', label: '나눔고딕' },
  { value: 'Nanum Myeongjo', label: '나눔명조' },
  { value: 'Gowun Dodum', label: '고운돋움' },
  { value: 'Gowun Batang', label: '고운바탕' },
  { value: 'IBM Plex Sans KR', label: 'IBM Plex Sans KR' },
  // 사이트 저장소의 fonts 폴더에 파일을 넣어 쓰는 글꼴 (fonts/README.txt 참고)
  { value: 'ChosunilboNM', label: '조선일보명조', local: true },
];

// 예전 버전으로 저장된 로그도 새 기능을 쓸 수 있게 빈 칸을 채운다.
export function normalizeLog(log) {
  const seen = new Set();
  let next = 0;
  for (const m of log.messages) if (Number.isInteger(m.id)) next = Math.max(next, m.id + 1);
  for (const m of log.messages) {
    if (!Number.isInteger(m.id) || seen.has(m.id)) m.id = next++;
    seen.add(m.id);
    m.kind ||= 'message';
    if (m.kind === 'message') {
      m.text ??= '';
      m.hidden ??= false;
    }
  }
  // 예전 버전의 분할 블록(kind: 'section')은 없애고, 그 제목을 바로 다음 블록에 "여기서부터 새 섹션" 표시로 옮긴다
  if (log.messages.some((m) => m.kind === 'section')) {
    const out = [];
    let pending = null;
    for (const m of log.messages) {
      if (m.kind === 'section') { pending = m.title || '목차'; continue; }
      if (pending !== null) { if (!m.section) m.section = pending; pending = null; }
      out.push(m);
    }
    log.messages = out;
  }
  log.tabs ||= [];
  for (const m of log.messages) if (m.kind === 'message' && m.tab && !log.tabs.includes(m.tab)) log.tabs.push(m.tab);
  log.tabs = sortTabs(log.tabs);
  log.speakers ||= {};
  log.tabSettings ||= {};
  log.tabOptions = {
    showNameOn: log.tabOptions?.showNameOn ?? true,
    showName: { ...DEFAULT_TAB_OPTIONS.showName, ...log.tabOptions?.showName },
    mergeSpeaker: { ...DEFAULT_TAB_OPTIONS.mergeSpeaker, ...log.tabOptions?.mergeSpeaker },
    mergeTab: { ...DEFAULT_TAB_OPTIONS.mergeTab, ...log.tabOptions?.mergeTab },
  };
  // 편집기를 하나로 합치기 전의 Roll20 로그: "이름·아바타 반복 없애기"(design.mergeConsecutive)를 탭 메뉴의 통합 설정으로 옮긴다.
  if (log.source?.startsWith('roll20') && !log.editorV2) {
    const on = !!log.design?.mergeConsecutive;
    for (const t of Object.keys(log.tabOptions.mergeSpeaker)) log.tabOptions.mergeSpeaker[t] = on;
    for (const t of Object.keys(log.tabOptions.mergeTab)) log.tabOptions.mergeTab[t] = false;
  }
  log.editorV2 = true;
  // 예전 버전의 나레이션 설정(캐릭터별 체크 + 공통 출력 방식)을 나레이션 카드로 옮긴다.
  if (!Array.isArray(log.narrators)) {
    const old = log.design || {};
    log.narrators = Object.entries(log.speakers).filter(([, sp]) => sp.narrator).map(([name]) => ({
      name, style: old.narration || 'center', split: !!old.narrationSplit, inSecret: !!old.narrationInSecret,
    }));
  }
  for (const sp of Object.values(log.speakers)) delete sp.narrator;
  // Roll20의 /desc 문장: "desc"라는 한 캐릭터로 묶고, 처음에는 나레이션 캐릭터로 정해 둔다 (나중에 빼도 다시 넣지 않음)
  if (log.source?.startsWith('roll20') && !log.descV1) {
    let has = false;
    for (const m of log.messages) if (m.kind !== 'section' && m.kind !== 'image' && m.kind !== 'bgm' && m.type === 'desc') { if (!m.name) m.name = 'desc'; has = true; }
    if (has) {
      if (!log.narrators.some((n) => n.name === 'desc')) log.narrators.push(newNarrator('desc'));
    }
  }
  log.descV1 = true;
  // Roll20의 /emas 문장(이름 없는 감정 표현): "emas"라는 한 캐릭터로 묶고, 처음에는 이탤릭 나레이션으로
  if (log.source?.startsWith('roll20') && !log.emasV1) {
    let has = false;
    for (const m of log.messages) if (m.type === 'emote' && (!m.name || m.name === 'emas') && !m.avatar) { m.name = 'emas'; has = true; }
    if (has && !log.narrators.some((n) => n.name === 'emas')) log.narrators.push({ ...newNarrator('emas'), style: 'italic' });
  }
  log.emasV1 = true;
  // 코코포리아 로그에서 부등호 등이 "&gt;"처럼 두 번 바뀌어 저장된 것 되돌리기
  if (log.source?.startsWith('ccfolia') && !log.entityFixV1) {
    const twice = /&amp;(gt|lt|amp|quot|#39|#x27|apos|nbsp);/g;
    const fix = (s) => { let o = s; for (let i = 0; i < 3 && twice.test(o); i++) { twice.lastIndex = 0; o = o.replace(twice, '&$1;'); } return o; };
    const plain = (s) => s.replace(/&(gt|lt|amp|quot|#39|apos);/g, (a, n) => ({ gt: '>', lt: '<', amp: '&', quot: '"', '#39': "'", apos: "'" })[n]);
    for (const m of log.messages) {
      if (typeof m.text === 'string') m.text = fix(m.text);
      if (m.roll?.result) m.roll.result = plain(m.roll.result);
      if (m.name) m.name = plain(m.name);
    }
  }
  log.entityFixV1 = true;
  // 코코포리아: 대사를 지워서 빈 줄만 남은 메시지는 자동으로 숨김 (편집기의 "숨긴·끈 것만"에서 다시 볼 수 있어요)
  if (log.source?.startsWith('ccfolia') && !log.emptyHideV1) {
    for (const m of log.messages) if (isEmptyMessage(m)) m.hidden = true;
  }
  log.emptyHideV1 = true;
  // 화면에 "<br>" 글자가 그대로 보이던 문제: 글자로 저장된 줄바꿈 태그를 실제 줄바꿈으로
  if (!log.brFixV1) {
    const lit = /&(?:amp;)*lt;br\s*\/?&(?:amp;)*gt;/gi;
    for (const m of log.messages) {
      if (typeof m.text === 'string') m.text = m.text.replace(lit, '<br>');
      if (typeof m.roll?.result === 'string') m.roll.result = m.roll.result.replace(lit, '\n').replace(/<br\s*\/?>/gi, '\n');
    }
  }
  log.brFixV1 = true;
  log.design = { ...defaultDesign(log.source), ...log.design };
  log.design.r20Vars = { ...R20_THEME_VARS, ...(log.design.r20Vars || {}) };
  log.design.grayChat = true;   // 잡담 회색 통일은 항상 켜 둠 (끄는 버튼 없음)
  for (const k of ['narration', 'narrationSplit', 'narrationInSecret']) delete log.design[k];
  log.imageMap ||= {};
  log.imagePrivacy ||= {};
  log.failedImages ||= [];
  for (const f of INFO_FIELDS) log[f] ??= '';
  log.readerFilters = { tabs: [...(log.readerFilters?.tabs || [])], people: [...(log.readerFilters?.people || [])] };
  return log;
}

export const nextId = (log) => log.messages.reduce((a, m) => Math.max(a, m.id), -1) + 1;
export const indexOfId = (log, id) => log.messages.findIndex((m) => m.id === id);

export const newNarrator = (name = '') => ({ name, style: 'center', split: false, inSecret: false });
export const speakerVisible = (log, name) => log.speakers?.[name]?.visible !== false;

// 이 대사를 어떤 종류의 탭으로 다룰지: "잡담 캐릭터"로 정한 캐릭터의 대사는 어느 탭에 있어도 잡담
export const isChatSpeaker = (log, name) => !!name && !!log.speakers?.[name]?.chat;
export function msgTabType(log, m) {
  return isChatSpeaker(log, m.name) ? 'chat' : tabSetting(log, m.tab).type;
}
// 탭 순서: main → info → other → (직접 만든 탭) → whisper(Roll20 귓속말)
const TAB_ORDER = ['main', 'info', 'other'];
export function sortTabs(tabs) {
  const rank = (t) => (TAB_ORDER.includes(t) ? TAB_ORDER.indexOf(t) : t === 'whisper' ? 999 : 100);
  return [...tabs].map((t, i) => [t, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([t]) => t);
}

// 글자도 주사위도 그림도 없는 대사 (코코포리아에서 대사를 지운 자리)
export function isEmptyMessage(m) {
  if (m.kind && m.kind !== 'message') return false;
  if (m.roll || m.type === 'system') return false;
  const html = String(m.text || '');
  if (/<(img|iframe|video|audio|table)\b/i.test(html)) return false;
  return !html.replace(/<br\s*\/?>/gi, '').replace(/<[^>]+>/g, '').replace(/&nbsp;|\u00a0|\s/g, '').length;
}

// 잡담 캐릭터의 대사는 코코포리아처럼 "other" 탭으로 묶는다 (읽기 화면 탭 필터·탭 이름표·구분선)
export const CHAT_TAB = 'other';
export const effTab = (log, m) => (isChatSpeaker(log, m.name) ? CHAT_TAB : m.tab);
export const tabKey = effTab;
// 읽기 화면 필터에 고를 수 있는 탭: 로그의 탭 + (잡담 캐릭터가 있으면) other
export function readerTabs(log) {
  const tabs = [...log.tabs];
  if (!tabs.includes(CHAT_TAB) && Object.values(log.speakers || {}).some((s) => s.chat)) tabs.push(CHAT_TAB);
  return sortTabs(tabs);
}

export function tabSetting(log, tab) {
  return {
    label: tab, type: guessTabType(tab), color: '', textColor: '', bold: false, italic: false, visible: true,
    ...(log.tabSettings?.[tab] || {}),
  };
}

// 메시지 본문의 글자만 (검색·판별용)
export function plainText(html) {
  const div = document.createElement('div');
  div.innerHTML = html || '';
  return div.textContent || '';
}

// Roll20에서 숨김 처리된 메시지
export const isRoll20Hidden = (m) => m.kind === 'message' && /This message has been hidden\.?/.test(plainText(m.text));

// 캐릭터 이름 바꾸기: 모든 대사·설정·나레이션 카드에 함께 적용
export function renameSpeaker(log, from, to) {
  if (!to || from === to) return;
  for (const m of log.messages) if (m.kind === 'message' && m.name === from) m.name = to;
  if (log.speakers[from]) { log.speakers[to] = { ...log.speakers[from], ...(log.speakers[to] || {}) }; delete log.speakers[from]; }
  for (const n of log.narrators) if (n.name === from) n.name = to;
}
