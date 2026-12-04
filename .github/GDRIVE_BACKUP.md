# GitHub Actions → Google Drive 배포본 보관

## 1회 설정 (프로젝트마다 한 번)

1. [rclone 설치 안내](https://rclone.org/install/)에 따라 개인 컴퓨터에 설치한다. 기존 두 백업 하위 폴더에 파일을 만들 수 있는 Google 계정을 사용한다. 가능하면 그 폴더들에만 접근하는 전용 Google 계정을 사용한다. 폴더 공유는 임의로 바꾸지 않는다. Google OAuth 앱을 직접 만들고 외부 앱의 게시 상태가 Testing이면 Drive refresh token이 보통 7일에 만료되므로 장기 자동화로 간주하지 않는다.
2. 로컬에서 저장소마다 별도 설정 파일로 `rclone --config ./my-builder-backup.conf config`, `rclone --config ./salary-backup.conf config`를 각각 실행한다. 두 파일에 각각 **backup**이라는 Google Drive remote를 만든다. `drive` 범위를 고르고, 서비스 계정 파일은 비워 두고, Shared Drive는 선택하지 않는다. 고급 설정의 `root_folder_id`에는 배포본 보관 아래 **해당 프로젝트 하위 폴더** URL의 마지막 ID를 넣는다. rclone 버전에 따라 이 항목이 화면에서 안 보이면 로컬 설정의 `[backup]` 아래에 직접 추가한다. 루트나 상위 폴더 ID를 쓰면 백업이 실패한다. `rclone --config ./파일명.conf lsf backup: --max-depth 1`로 대상만 확인한다.
3. 명령줄이 가능하면 미리 로그인한 GitHub CLI에서 아래를 실행한다. 화면에 값이 출력되지 않고 Secret에 바로 저장된다.

   ```sh
   base64 < my-builder-backup.conf | tr -d '\r\n' | gh secret set RCLONE_CONF_BASE64 --repo EhdQkddhdld/my-builder
   base64 < salary-backup.conf | tr -d '\r\n' | gh secret set RCLONE_CONF_BASE64 --repo EhdQkddhdld/salary-calculator
   ```

   폰에서는 [My Builder Secrets](https://github.com/EhdQkddhdld/my-builder/settings/secrets/actions), [월급계산기 Secrets](https://github.com/EhdQkddhdld/salary-calculator/settings/secrets/actions)에서 **New repository secret → Name: RCLONE_CONF_BASE64**를 고른다. 각 폴더용 설정 파일을 로컬에서 한 줄 Base64로 인코딩하고 해당 저장소 Secret에만 붙여넣는다. Base64는 암호화가 아니다. 설정 파일·Base64 값·OAuth 토큰을 채팅, Drive, 커밋, 화면 캡처에 넣지 않는다.
4. 코드가 `main`에 반영된 뒤 각 저장소에서 **Actions → Google Drive backup → Run workflow**를 연다. Branch는 **main**. 처음에는 dry_run을 켜고 수집을 확인한다. 이후 dry_run을 끄고 실제 업로드한다. My Builder는 태그를 비우면 최신 웹, `apk-v1.3`을 넣으면 해당 APK의 릴리스와 웹 스냅샷을 백업한다. 월급계산기는 `v2.2.28` 또는 실제 보존할 태그를 넣는다. 비워 두면 GitHub의 최신 공개 릴리스다.
5. 실제 Drive 검수는 업로드 단계에 **Google Drive transfer and downloaded-byte comparison passed**가 나오고 해당 폴더에 ZIP/APK와 SHA-256 파일이 있는 상태다. 드라이런이나 로컬 복사 검수는 실제 Drive 검수를 대신하지 않는다.

## 동작·재실행

- My Builder: main 핵심 웹 파일 변경, 공개 릴리스, 공식 APK 빌드 성공. 월급계산기: 공개 릴리스 또는 공식 일반·고정 APK 배포 워크플로 성공. 모두 기존 배포 작업과 별도이며 과거 릴리스는 수동 태그로 백필한다.
- 실제 APK는 GitHub 릴리스 자산의 바이트를 보관한다. 소스 ZIP은 해당 태그의 공개 Git 추적 파일만 제한적으로 담는다. 키/인증 파일, 개인 백업·명세서 자료는 입력으로 받지 않는다. ZIP과 APK 이름에 UTC 날짜와 Git 커밋 또는 파일 지문을 넣는다.
- 백업은 기존 파일을 삭제하거나 다른 바이트로 덮어쓰지 않는다. 12월 4일 통백업은 유지한다. 고정판 앱 서명용 Secrets와 Drive OAuth Secret은 별개다.
