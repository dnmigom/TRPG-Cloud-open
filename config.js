// ===== 사이트 설정 =====
// 저장소 3개를 만든 뒤 아래 값만 바꿔 주세요. (README.md 참고)
export const CONFIG = {
  SITE_TITLE: 'TRPG 로그 보관함',

  OWNER: 'your-github-id',              // GitHub 아이디

  SITE_REPO: 'trpg-log-site',           // 공개: 이 사이트 코드 + 암호화된 공유본
  IMAGE_REPO: 'trpg-log-images',        // 공개: 공개 이미지 (빠른 CDN)
  DATA_REPO: 'trpg-log-data',           // 비공개: 원본 파일, 정리본, 비공개 이미지

  // 이미지 저장소가 가득 차서 새로 만들었다면, 예전 저장소 이름을 여기에 남겨 두세요.
  // 예: OLD_IMAGE_REPOS: ['trpg-log-images'], IMAGE_REPO: 'trpg-log-images-2'
  OLD_IMAGE_REPOS: [],

  BRANCH: 'main',

  // 이미지 자동 최적화 (WebP 변환, 긴 변 최대 크기)
  IMAGE_MAX_SIZE: 2048,
  IMAGE_QUALITY: 0.9,

  // 업로드할 때 이미지 공개 여부 기본값: 'public' 또는 'private'
  DEFAULT_IMAGE_PRIVACY: 'public',

  // 한 번에 그리는 메시지 수 (긴 로그도 가볍게)
  RENDER_CHUNK: 300,

  // 기본 테마: 'dark' 또는 'light'
  DEFAULT_THEME: 'dark',
};
