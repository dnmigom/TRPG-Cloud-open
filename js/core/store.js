// 데이터 저장소(비공개) 안의 로그 목록·로그 파일 관리
//   index.json               로그 목록
//   logs/<id>/original.*     원본 파일 (절대 수정하지 않음)
//   logs/<id>/log.json       정리본 (편집·되돌리기 대상)
//   images/                  비공개 이미지
import { REPO, readJSON, readBytes, commitFiles } from './github.js?v=2026.12.19-b';
import { normalizeLog, INFO_FIELDS } from './model.js?v=2026.12.19-b';

const INDEX = 'index.json';
export const logPath = (id) => `logs/${id}/log.json`;

export const loadIndex = () => readJSON(REPO.data, INDEX, []);
export const loadLog = async (id) => normalizeLog(await readJSON(REPO.data, logPath(id)));
export const loadOriginal = (log) => readBytes(REPO.data, log.originalPath);

function entryOf(log) {
  return {
    id: log.id,
    title: log.title,
    campaign: log.campaign || '',
    source: log.source,
    sourceLabel: log.sourceLabel,
    messageCount: log.messages.filter((m) => m.kind === 'message' && !m.hidden).length,
    createdAt: log.createdAt,
    updatedAt: log.updatedAt,
    shared: !!log.share,
    ...Object.fromEntries(INFO_FIELDS.map((f) => [f, log[f] || ''])),
  };
}

export function newLogId() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${Math.random().toString(36).slice(2, 6)}`;
}

// 로그 저장 (+ 목록 갱신). extraFiles: 같은 커밋에 넣을 파일 (예: 원본)
export async function saveLog(log, message, extraFiles = []) {
  log.updatedAt = new Date().toISOString();
  const index = (await loadIndex()).filter((e) => e.id !== log.id);
  index.push(entryOf(log));
  index.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  await commitFiles(REPO.data, [
    ...extraFiles,
    { path: logPath(log.id), content: JSON.stringify(log) },
    { path: INDEX, content: JSON.stringify(index, null, 2) },
  ], `${message}: ${log.title}`);
}

// 여러 로그를 한 번에 저장 (+ 목록 갱신). 필터에서 룰·GM·PL 이름을 바꿀 때처럼 여러 로그를 같이 고칠 때
export async function saveLogs(logs, message) {
  if (!logs.length) return;
  const ids = new Set(logs.map((l) => l.id));
  const index = (await loadIndex()).filter((e) => !ids.has(e.id));
  index.push(...logs.map(entryOf));
  index.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  await commitFiles(REPO.data, [
    ...logs.map((l) => ({ path: logPath(l.id), content: JSON.stringify(l) })),
    { path: INDEX, content: JSON.stringify(index, null, 2) },
  ], message);
}

export async function deleteLog(log) {
  const index = (await loadIndex()).filter((e) => e.id !== log.id);
  await commitFiles(REPO.data, [
    { path: log.originalPath, delete: true },
    { path: logPath(log.id), delete: true },
    { path: INDEX, content: JSON.stringify(index, null, 2) },
  ], `로그 삭제: ${log.title}`);
}

// ---------- 보관함 전체 설정 (settings.json) ----------
// { designDefaults: { 'ccfolia': {...}, 'roll20': {...} } }
export const loadSettings = () => readJSON(REPO.data, 'settings.json', {});
export async function saveSettings(settings) {
  await commitFiles(REPO.data, [{ path: 'settings.json', content: JSON.stringify(settings, null, 2) }], '설정 저장');
}
export const designGroup = (source = '') => (source.startsWith('roll20') ? 'roll20' : 'ccfolia');

// ---------- 캐릭터 보관함 (characters.json) ----------
// { 이름: { color, avatar } } — 여러 로그에서 같은 캐릭터 설정을 다시 쓰기
export const loadCharacters = () => readJSON(REPO.data, 'characters.json', {});
export async function saveCharacters(chars) {
  await commitFiles(REPO.data, [{ path: 'characters.json', content: JSON.stringify(chars, null, 2) }], '캐릭터 보관함 저장');
}
