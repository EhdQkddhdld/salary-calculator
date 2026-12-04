# 월급 계산기 — 하이브리드 (PWA 웹앱 + Android 위젯·위치 브리지)

아이폰 · PC · 안드로이드 어디서나 쓰는 **PWA 웹앱**을 본체로 하고, 안드로이드에서는 **경량 WebView + 한 줄 홈 화면 원터치 위젯 + 선택형 위치 연동(Geofencing) 브리지 APK**로 양방향 동기화하는 하이브리드 월급 계산기입니다.

- **웹앱 (PWA)**: `https://ehdqkddhdld.github.io/salary-calculator/`
- **최신 버전**: `v2.1.1` (v1.3.0 검증 급여 계산 엔진 및 `schemaVersion: 2` 백업 100% 호환)

---

## 개인정보 보호 원칙

- 저장소의 코드·문서·테스트에는 **실제 개인 월급 수치·회사명·GPS 좌표가 일절 포함되지 않습니다**.
- 최초 실행 시 모든 금액은 **0원**(`isConfigured: false`), 위치 연동은 **OFF**로 시작합니다.
- 모든 급여 설정·근무 기록·상여 내역·회사 좌표는 **사용자 기기 로컬**에만 저장되며, `schemaVersion: 2` JSON 파일로 백업/복원할 수 있습니다.

---

## 핵심 기능

1. **근로계약서 + 직전 명세서 5블록 교차 산출 마법사**
   - 근로계약서 연봉(`12분할 / 13분할 / 14분할 / 16분할 / 직접`)과 직전 명세서 5개 블록(합계 · 지급내역 · 4종 연장시간 · 세금 · 4대보험/회비)을 교차 검증합니다.
   - 연장(1.5배)·야간(+0.5배)·휴일(1.5배)·휴일연장(2.0배) **4종 가중시간 기반 통상시급(1.0배) 원 단위 역산**.
   - **2026 국세청 근로소득 간이세액표**(`80% / 100% / 120%` 자동 판정 + 명세서 미세 보정 계수 `taxCalibrationFactor` + 8~20세 자녀 공제).
   - 입력 중 자동 임시저장 및 직전 달 0원 오차 재현 검산.
2. **실시간 초당 급여 티커 & 16~15 정산 누적 실수령**
   - 정규 `08:30~17:30`, 조출 빠른 지정(`06:30 / 07:00 / 07:30 / 08:30`) + **새벽·야간 교대(오늘/어제) 직접 지정** 지원.
   - 단시간 휴게 예외(`<4h: 0분 / 4~8h: 30분 / ≥8h: 60분`), 석식 미제외, 야간 `+0.5배` 중첩(평일연장+야간 `2.0배`, 휴일연장+야간 `2.5배`).
   - 월급날 고정 예상액 대신 **16~15 정산 기간 실제 일 누적 급여 + 누적액 비례 세금/4대보험 공제** 표시 및 마감 D-day / 다음 달 자동 이월.
3. **수동 퇴근 질문 창 + 범위 확장 (전 플랫폼 공통)**
   - 퇴근 버튼 탭 시 사용자가 설정한 단위(`10/15/30분`)와 범위(`30/45/60/90분`)만큼 1차 퇴근 후보(실근무·수당 미리보기 포함)를 제시합니다.
   - 필요 시 탭 확장으로 더 이전 시간대, 현재 시각 그대로, 직접 시각 지정까지 바로 선택할 수 있습니다.
4. **안드로이드 한 줄 홈 위젯 & 선택형 위치 연동 (Android 앱 전용)**
   - **한 줄 홈 위젯**: 세로 1칸, 가로 4칸 고정. 새로고침·타이머, 오늘 세후 급여와 초당 금액, 공제 게이지·누적액, 출퇴근 버튼을 한 줄에서 확인합니다. 이전에 작은 크기로 배치했다면 새로 추가해야 할 수 있으며 급여·근무 기록은 유지됩니다.
   - **위치 연동 자동 출퇴근(기본 OFF, iOS/웹 자동 비활성화)**:
     - 모드 1: 회사 도착 시 설정 단위(`10/15/30/60분`) 자동 출근 + 이탈 시 설정 단위 **2선택 퇴근 알림**(+ `직접 선택` 확장)
     - 모드 2: 도착 · 이탈 모두 알림 버튼 확인
     - 감지 반경(`50~1000m`), 점심시간(`11:30~13:30`) 이탈 무시, 알림 테스트 버튼 지원.

---

## 디렉터리 구조

```text
salary-calculator/
├── LICENSE                   # 비영리 전용 라이선스 (상업적 이용 금지)
├── .github/workflows/
│   ├── deploy-pages.yml      # 웹앱 테스트·빌드 → GitHub Pages 자동 배포
│   └── build-android.yml     # 안드로이드 테스트 + APK 빌드
├── shared/
│   └── parity-vectors.json   # 웹(TS) ↔ 안드로이드(Kotlin) 0원 오차 공통 검증 벡터
├── web/                      # React + TypeScript + Vite + PWA 본체
└── android/                  # 경량 Android WebView + 한 줄 위젯 + 위치 연동 브리지 APK
```

---

## 개발 및 빌드

### 웹앱 (PWA)
```bash
cd web
npm ci
npm test          # Vitest 단위 테스트 + shared/parity-vectors.json 교차 검증
npm run build     # 프로덕션 빌드 (web/dist)
npm run dev       # 로컬 개발 서버
```

### Android 고정판 배포

일반판 배포와 검수를 마친 뒤 GitHub Actions의 **Build Android Bridge APK**를 `main`에서 실행하고 `approved_commit`에 일반판 릴리스 태그의 전체 커밋 SHA를 입력합니다. 고정판 다운로드는 `SalaryCalculator_vX.Y.Z_fixed_upgrade.apk`입니다.

고정판은 기존 `com.salarycalc.app.fixed`의 서명 키를 계속 사용합니다. 저장소 Actions Secrets에 기존 고정판 PKCS#12 키의 Base64 값 `FIXED_KEYSTORE_BASE64`와 비밀번호 `FIXED_KEYSTORE_PASSWORD`를 등록합니다. 워크플로가 앱 ID와 두 판의 서명 인증서를 각각 검증한 뒤 업로드합니다.

### 안드로이드 브리지 APK
```bash
# 1) 웹앱 오프라인 fallback 번들 동기화
cd web && npm run build && cd ..
rm -rf android/app/src/main/assets/web && mkdir -p android/app/src/main/assets/web
cp -r web/dist/* android/app/src/main/assets/web/

# 2) 단위 테스트 및 APK 빌드
cd android
./gradlew testDebugUnitTest
./gradlew assembleDebug
```

---

## 라이선스 (비영리 전용)

Copyright (c) 2026 EhdQkddhdld.

이 프로젝트는 **개인 사용 · 학습 · 비영리 목적**에 한해 코드를 열람·복제·수정할 수 있습니다.  
광고 수익화, 유료 앱/서비스 배포, 회사·상업적 용도 등 **모든 영리적 목적의 사용 및 재배포는 금지**됩니다. 자세한 조건은 [LICENSE](./LICENSE) 파일을 참고하세요.
