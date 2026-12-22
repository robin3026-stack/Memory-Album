# Memory-Album 프로젝트 인수인계 문서 (새 컴퓨터용)

> **안티그래비티(Antigravity)에게:**  
> 사용자가 새 컴퓨터에서 이 문서를 업로드하거나 열어서 작업을 이어가려고 합니다.  
> 아래 **1단계부터 순서대로** 현재 컴퓨터 환경을 확인하고, 필요한 사항이 있으면 사용자에게 직접 요청한 뒤 작업을 이어가세요.

---

## 1. 프로젝트 핵심 정보

- **GitHub 저장소:** `https://github.com/robin3026-stack/Memory-Album.git`
- **작업 브랜치:** `cloudflare-r2` (반드시 이 브랜치에서만 작업)
- **주의 (`main` 브랜치):** `main` 브랜치는 기존에 배포된 NFC 키링(GitHub Pages) 리다이렉트용이므로 **절대 수정하거나 덮어쓰지 마세요.**
- **배포 환경:** Cloudflare Workers + R2
  - **라이브 URL:** `https://memory-album.giyufe.workers.dev`
  - **관리자 페이지:** `https://memory-album.giyufe.workers.dev/admin.html`
  - **감상 페이지:** `https://memory-album.giyufe.workers.dev/index.html`
  - **R2 버킷:** `memory-album-data` (바인딩명: `ALBUMS_R2`)
  - **인증 방식:** 관리자 비밀번호 로그인 (Cloudflare Worker Secrets: `ADMIN_PASSWORD_SHA256`, `SESSION_SECRET`)
- **자동 배포 방식:**
  - `cloudflare-r2` 브랜치에 `git push origin cloudflare-r2`를 실행하면 Cloudflare가 자동으로 빌드 및 배포합니다.
  - 빌드 명령: `MEMORY_ALBUM_MODE=cloudflare node prepare-pages.mjs`
  - 배포 명령: `npx wrangler deploy`
- **주요 기능 구조:**
  - 공용 15곡 카탈로그 (`music-catalog.js`) + 앨범별 개별 음원 업로드 (`audio/<albumId>/<trackId>`)
  - 앨범별 상단 문구(`brandTitle`, 기본값 `진안 치유음로(音路)`), 부제목(`department`), 플레이리스트 옆 문구(`playlistCredit`), 하단 바 문구(`footerNote`), 곡 순서/제목 커스텀 지원

---

## 2. 새 컴퓨터에서 안티그래비티가 수행할 1단계~3단계

### 1단계: 로컬 환경 및 저장소 확인
1. 현재 활성 작업공간(Workspace)에 `Memory-Album` 저장소가 있는지 확인합니다.
2. **저장소가 아직 없다면:**
   - Git 설치 여부를 확인합니다. (Windows의 경우 GitHub Desktop 내장 git 또는 일반 git 확인)
   - 사용자에게 저장소를 내려받을 폴더 경로를 확인하거나 기본 프로젝트 폴더에 아래 명령으로 `cloudflare-r2` 브랜치를 클론합니다:
     ```bash
     git clone -b cloudflare-r2 https://github.com/robin3026-stack/Memory-Album.git
     ```
   - 클론 후 사용자에게 해당 폴더를 활성 작업공간으로 열도록 안내합니다.

### 2단계: 브랜치 및 최신 상태 확인
1. 현재 브랜치가 `cloudflare-r2`인지 확인합니다 (`git branch --show-current`).
2. `git pull origin cloudflare-r2`로 최신 코드를 반영하고 최근 커밋 내역(`git log -n 5 --oneline`)을 확인합니다.

### 3단계: 사용자에게 다음 작업 요청
준비가 완료되면 사용자에게 아래 내용을 간단히 보고하고 다음 지시를 요청합니다:
- `cloudflare-r2` 브랜치 준비 완료 및 최신 커밋 확인 결과
- *"이제 어떤 수정이나 기능을 이어서 작업할까요?"*
