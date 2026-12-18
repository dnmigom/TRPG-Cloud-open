// GitHub API 연결 담당 (저장소 3개)
import { CONFIG } from '../../config.js?v=2026.12.18-b';

const API = 'https://api.github.com';
const TOKEN_KEY = 'trpg-log:token';

export const REPO = {
  site: CONFIG.SITE_REPO,     // 공개
  images: CONFIG.IMAGE_REPO,  // 공개
  data: CONFIG.DATA_REPO,     // 비공개
};

// ---------- 토큰 (이 브라우저에만 저장) ----------
export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}
export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token.trim());
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* 저장 불가 환경이면 무시 */ }
}

const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');
const base = (repo) => `/repos/${CONFIG.OWNER}/${repo}`;

function fail(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function api(path, opts = {}) {
  const headers = { Accept: 'application/vnd.github+json', ...(opts.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let body = opts.body;
  if (body && typeof body !== 'string') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const res = await fetch(API + path, { ...opts, headers, body, cache: 'no-store' });
  if (!res.ok) {
    const msg = await res.text().catch(() => '');
    if (res.status === 401) throw fail('토큰이 올바르지 않거나 만료됐어요. 설정에서 다시 입력해 주세요.', 401);
    throw fail(`GitHub 오류 ${res.status}: ${msg.slice(0, 200)}`, res.status);
  }
  return res;
}

// ---------- 읽기 ----------
async function readRaw(repo, path) {
  if (getToken()) {
    return api(`${base(repo)}/contents/${encodePath(path)}?ref=${CONFIG.BRANCH}`, {
      headers: { Accept: 'application/vnd.github.raw+json' },
    });
  }
  if (repo === REPO.data) throw fail('비공개 보관함을 열려면 설정에서 GitHub 토큰을 입력해 주세요.', 401);
  const res = await fetch(
    `https://raw.githubusercontent.com/${CONFIG.OWNER}/${repo}/${CONFIG.BRANCH}/${encodePath(path)}`,
    { cache: 'no-store' },
  );
  if (!res.ok) throw fail(`파일을 읽지 못했어요 (${res.status}): ${path}`, res.status);
  return res;
}

export async function readText(repo, path) { return (await readRaw(repo, path)).text(); }
export async function readBytes(repo, path) { return (await readRaw(repo, path)).arrayBuffer(); }
export async function readJSON(repo, path, fallback) {
  try {
    return JSON.parse(await readText(repo, path));
  } catch (e) {
    if (e.status === 404 && fallback !== undefined) return fallback;
    throw e;
  }
}

// ---------- 쓰기: 여러 파일을 커밋 하나로 ----------
// files: [{ path, content: string | ArrayBuffer | Uint8Array }] 또는 [{ path, delete: true }]
// 반환: 새 커밋 SHA
// 같은 저장소에 쓰는 일은 한 번에 하나씩 (동시에 쓰면 서로 엇갈려 422 오류가 나요)
const commitQueue = {};
// 이 화면에서 마지막으로 만든 커밋: GitHub가 방금 쓴 직후 잠깐 예전 값을 돌려줄 때를 알아채려고
const lastCommit = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function commitFiles(repo, files, message) {
  if (!files.length) return Promise.resolve(null);
  const run = (commitQueue[repo] || Promise.resolve()).catch(() => {}).then(() => commitNow(repo, files, message));
  commitQueue[repo] = run;
  return run;
}

async function commitNow(repo, files, message) {
  if (!getToken()) throw fail('저장하려면 먼저 설정에서 GitHub 토큰을 입력해 주세요.', 401);

  // 파일 내용(blob)은 한 번만 올리고, 커밋이 엇갈리면 그 위에서 다시 시도한다
  const tree = [];
  for (const f of files) {
    if (f.delete) {
      tree.push({ path: f.path, mode: '100644', type: 'blob', sha: null });
      continue;
    }
    const blob = await (await api(`${base(repo)}/git/blobs`, {
      method: 'POST',
      body: { content: toBase64(f.content), encoding: 'base64' },
    })).json();
    tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
  }

  const TRIES = 5;
  for (let attempt = 1; ; attempt++) {
    const ref = await (await api(`${base(repo)}/git/ref/heads/${CONFIG.BRANCH}?t=${Date.now()}`)).json();
    let parentSha = ref.object.sha;
    // 방금 이 화면에서 만든 커밋의 "부모"가 돌아왔다면 GitHub가 아직 예전 값을 보여 주는 것 → 방금 만든 커밋을 부모로
    if (lastCommit[repo] && lastCommit[repo].parent === parentSha) parentSha = lastCommit[repo].sha;
    try {
      const parent = await (await api(`${base(repo)}/git/commits/${parentSha}`)).json();
      const newTree = await (await api(`${base(repo)}/git/trees`, {
        method: 'POST',
        body: { base_tree: parent.tree.sha, tree },
      })).json();
      const commit = await (await api(`${base(repo)}/git/commits`, {
        method: 'POST',
        body: { message, tree: newTree.sha, parents: [parentSha] },
      })).json();
      await api(`${base(repo)}/git/refs/heads/${CONFIG.BRANCH}`, {
        method: 'PATCH',
        body: { sha: commit.sha },
      });
      lastCommit[repo] = { sha: commit.sha, parent: parentSha };
      return commit.sha;
    } catch (e) {
      // 다른 곳(다른 탭·기기, 또는 막 끝난 저장)이 먼저 커밋했을 때: 최신 상태 위에서 다시
      const raced = e.status === 422 && /fast.?forward|not found|reference/i.test(e.message);
      if (!raced || attempt >= TRIES) {
        if (raced) throw fail('다른 저장과 겹쳐서 저장하지 못했어요. 잠시 뒤에 다시 시도해 주세요.', 422);
        throw e;
      }
      lastCommit[repo] = null;   // 짐작이 틀렸을 수 있으니 다음에는 GitHub가 알려 준 값을 그대로
      await sleep(400 * attempt + Math.random() * 300);
    }
  }
}

// ---------- 저장소 안 파일 목록 ----------
// 반환: { commitSha, paths: [...] }  (prefix로 시작하는 파일만)
export async function listFiles(repo, prefix = '') {
  const ref = await (await api(`${base(repo)}/git/ref/heads/${CONFIG.BRANCH}`)).json();
  const commitSha = ref.object.sha;
  const tree = await (await api(`${base(repo)}/git/trees/${commitSha}?recursive=1`)).json();
  const entries = (tree.tree || []).filter((e) => e.type === 'blob' && e.path.startsWith(prefix)).map((e) => ({ path: e.path, size: e.size || 0 }));
  return { commitSha, paths: entries.map((e) => e.path), entries };
}

// ---------- 공개 이미지 주소 ----------
// 커밋에 고정된 jsDelivr 주소: 한 번 만들어지면 바뀌지 않아 빠르고 안정적
export function cdnUrl(repo, path, commitSha) {
  return `https://cdn.jsdelivr.net/gh/${CONFIG.OWNER}/${repo}@${commitSha}/${encodePath(path)}`;
}
export function isPublicImageUrl(url) {
  return [CONFIG.IMAGE_REPO, ...CONFIG.OLD_IMAGE_REPOS].some((r) =>
    url.startsWith(`https://cdn.jsdelivr.net/gh/${CONFIG.OWNER}/${r}@`));
}

// ---------- 설정 확인 ----------
export async function checkRepos() {
  const checks = [
    { label: '사이트', repo: REPO.site, wantPrivate: false },
    { label: '이미지', repo: REPO.images, wantPrivate: false },
    { label: '데이터', repo: REPO.data, wantPrivate: true },
  ];
  const out = [];
  for (const c of checks) {
    try {
      const r = await (await api(base(c.repo))).json();
      const notes = [];
      let ok = true;
      if (!r.permissions?.push) { ok = false; notes.push('쓰기 권한 없음 (토큰의 Contents 권한 확인)'); }
      if (c.wantPrivate && !r.private) { ok = false; notes.push('⚠ 공개 저장소예요! 반드시 비공개로 바꿔 주세요.'); }
      if (!c.wantPrivate && r.private) { ok = false; notes.push('비공개로 되어 있어요. 공개로 바꿔야 해요.'); }
      out.push({ ...c, ok, note: ok ? '정상' : notes.join(' · ') });
    } catch (e) {
      out.push({ ...c, ok: false, note: e.status === 404 ? '찾을 수 없음 (저장소 이름이나 토큰의 저장소 선택 확인)' : e.message });
    }
  }
  return out;
}

function toBase64(content) {
  let bytes;
  if (typeof content === 'string') bytes = new TextEncoder().encode(content);
  else if (content instanceof ArrayBuffer) bytes = new Uint8Array(content);
  else bytes = content;
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}
