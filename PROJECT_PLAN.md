# Memory-Album 개발 및 운영 기록

## 현재 상태 · 2026년 12월 2일

- GitHub Pages와 Google Drive를 연결했다. 운영자 계정은 지정된 Google 계정이며 Drive 접근에는 `drive.file`을 사용한다.
- 실제 Drive 전용 폴더에서 합성 사진 게시, 비로그인 사진 조회, 동일 주소 재게시와 제외 사진의 공유 해제를 확인했다.
- [운영자 페이지](https://robin3026-stack.github.io/Memory-Album/admin.html)
- [행사 감상 주소](https://robin3026-stack.github.io/Memory-Album/index.html?album=1DfvQob2cVMyhjvJeT2gw5zKDSYhOQAYt)
- V0.2의 세 디자인, 슬라이드쇼와 재생 모드는 로컬 브라우저에서 확인했다. 실제 음원 목록은 비어 있다.

## 남은 작업

- 공개가 허용된 행사 사진과 공통 음원 15곡을 등록하고 실제 길이와 용량으로 재생을 검증한다.
- iOS Safari와 Android 브라우저, 잠금 화면, 이동통신 환경 및 실물 NFC 키링에서 같은 감상 주소를 검증한다.
- 다수 동시 접속과 행사장 사진 업로드 시간을 측정한다.

## 공통 작업 규칙 · 2026년 12월 2일

- 여러 PC에서 원격 상태와 로컬 변경을 확인해 안전하게 동기화하고, 검증된 변경을 커밋과 Push로 공유한다. 세부 규칙은 `AGENTS.md`에 정리했다.