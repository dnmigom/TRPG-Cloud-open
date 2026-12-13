// 캐릭터 보관함 (데이터 저장소의 characters.json)
//
// { 캐릭터 이름: {
//     color:  '#rrggbb'                 이름 색 ('' = 원래 로그 값)
//     avatar: ref                        모든 대사에 같은 스탠딩 ('' = 대사별 스탠딩)
//     images: { 원래 이미지: 바꾼 이미지 } 대사별 스탠딩 교체 기록
// } }
//
// 편집 화면에서 이름 색·스탠딩을 바꾸면 여기에 기록되고(로그를 저장할 때 함께 저장),
// 같은 이름의 캐릭터가 나오는 로그를 올리거나 열면 자동으로 적용된다.

// 지금 이미지(ref)의 "원래 이미지" 찾기: 보관할 때 바뀐 주소라면 원래 주소로 되돌려 찾는다.
export function originalKey(log, ref) {
  if (!ref) return '';
  for (const [orig, cur] of Object.entries(log.imageMap || {})) if (cur === ref) return orig;
  return ref;
}

export function entryOf(store, name) {
  const e = (store[name] ||= {});
  e.color ??= '';
  e.avatar ??= '';
  e.images ||= {};
  return e;
}

// 보관함 설정을 같은 이름의 캐릭터에 적용. 반환: 적용된 캐릭터 이름 목록
// onlyMissing: 이미 이 로그에서 직접 바꾼 값은 건드리지 않음
export function applyStoredCharacters(log, store, { onlyMissing = true } = {}) {
  const applied = new Set();
  const names = new Set(log.messages.filter((m) => m.kind === 'message' && m.name).map((m) => m.name));
  for (const name of names) {
    const e = store?.[name];
    if (!e) continue;
    const sp = log.speakers[name] || {};
    let hit = false;
    if (e.color && (!onlyMissing || !sp.color) && sp.color !== e.color) { sp.color = e.color; hit = true; }
    if (e.avatar && (!onlyMissing || !sp.avatar) && sp.avatar !== e.avatar) { sp.avatar = e.avatar; hit = true; }
    if (e.noAvatar && !sp.noAvatar) { sp.noAvatar = true; hit = true; }
    const imgs = e.images || {};
    if (Object.keys(imgs).length) {
      for (const m of log.messages) {
        if (m.kind !== 'message' || m.name !== name || !m.avatar) continue;
        const next = imgs[originalKey(log, m.avatar)] || imgs[m.avatar];
        if (next && next !== m.avatar) { m.avatar = next; hit = true; }
      }
    }
    if (hit) { log.speakers[name] = sp; applied.add(name); }
  }
  return [...applied];
}
