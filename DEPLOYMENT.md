# Memory-Album 저장소·인증·배포

## 저장소와 작업 폴더

- GitHub 저장소: `https://github.com/robin3026-stack/Memory-Album.git`
- 로컬 `origin`은 위 저장소의 HTTPS 주소다. Pages 안정 버전은 `main`, 후속 개발은 `develop`에서 관리한다.
- 이 PC의 작업 폴더: `C:\Users\robin\OneDrive\문서\ChatGPT\Memory-Album`. 다른 PC에서는 같은 원격 저장소를 독립 Clone하고 `develop`을 체크아웃한다.

새 PC는 `git clone https://github.com/robin3026-stack/Memory-Album.git` 후 `git switch develop`으로 시작한다. 이미 Clone한 PC는 작업 전 `git fetch origin`과 `git pull --ff-only origin develop`, 완료 후 커밋과 `git push origin develop`으로 이어간다.

## 실제 서비스 연결

- GitHub Pages는 감상 화면, 운영자 화면, 정적 JavaScript/CSS 및 `assets/`의 공통 음원을 제공한다. 운영자 게시물의 사진과 앨범 JSON은 Google Drive에 저장되며 Drive 앨범 ID 기반 감상 주소를 유지한다.
- 방문자는 로그인 없이 해당 감상 주소에 접근한다. 공개된 앨범과 사진은 Google Drive에서 읽는다. 운영자는 관리자 화면에서 Google OAuth로 연결한 뒤 Drive에 앨범을 관리·게시한다.
- 관리자 인증은 Google Identity Services의 브라우저 OAuth와 `drive.file` 범위, Drive 계정 이메일의 SHA-256 허용값 확인을 사용한다. OAuth access token은 브라우저 메모리에서만 유지한다.
- 감상용 Google 브라우저 API 키는 Pages 빌드 시 `deployment.js`에 포함되므로 웹 클라이언트에서 공개적으로 보인다. GitHub Actions 시크릿으로 관리하며 Google API 제한과 Memory-Album 웹사이트 리퍼러 제한을 유지한다. 이 키를 문서나 소스에 직접 쓰지 않는다.

## 빌드와 배포 흐름

- `.github/workflows/pages.yml`의 `GitHub Pages` 워크플로는 `main` Push 또는 수동 실행으로 동작한다. `develop` Push는 배포를 시작하지 않는다.
- Node.js 22에서 `node prepare-pages.mjs`를 실행해 정적 파일, 음악 목록/음원과 빌드용 `deployment.js`를 `_site/`에 구성한다. 앱 번들러나 패키지 설치 단계는 없다. `_site/`는 생성 산출물이며 저장소에 커밋하지 않는다.
- 빌드 입력은 저장소 Actions 변수 `MEMORY_ALBUM_OAUTH_CLIENT_ID`, `MEMORY_ALBUM_OPERATOR_SHA256`과 Actions 시크릿 `MEMORY_ALBUM_BROWSER_KEY`다. 값 자체는 이 문서나 Git에 기록하지 않는다. 토큰 및 OAuth client secret은 정적 배포 파일에 포함하지 않는다.
- Actions가 `_site/`를 Pages artifact로 업로드한 뒤 `actions/deploy-pages`로 GitHub Pages에 배포한다. 배포 URL은 `https://robin3026-stack.github.io/Memory-Album/`이다.
- 일반적인 작업 흐름은 `develop`에서 변경·검증·커밋·Push 후 미배포 상태를 보존하는 것이다. 사용자가 배포를 요청한 경우 검증된 변경만 `main`에 반영해 Push한다. 배포 완료는 GitHub Actions 성공과 공개 페이지 응답으로 확인한다. 코드 배포만으로 Drive 앨범 콘텐츠는 수정되지 않는다.

## 로컬 실행

- 저장소 루트에서 Node.js가 설치된 상태로 `node serve.mjs 8765`를 실행하고 `http://127.0.0.1:8765/`에서 로컬 데모를 확인한다. 로컬 설정은 샘플 사진·음원과 브라우저 로컬 저장을 사용하며 실제 Drive에 게시하지 않는다.
