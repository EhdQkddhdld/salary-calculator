# 월급 계산기 — 하이브리드 (PWA 웹앱 + Android 4×2 위젯 브리지)

아이폰 · PC · 안드로이드 어디서나 쓰는 **공개 GitHub Pages PWA 웹앱**을 본체로 하고, 안드로이드에서는 **경량 WebView + 4×2 홈 화면 원터치 출퇴근 위젯 브리지 APK**로 양방향 동기화하는 하이브리드 월급 계산기입니다.

- **웹앱 (PWA)**: `https://ehdqkddhdld.github.io/salary-calculator/`
- **기반 버전**: v1.3.0 검증 급여 계산 엔진 및 위젯 스펙 100% 계승

---

## 개인정보 보호 원칙

- 저장소의 코드·문서·테스트에는 **실제 개인 월급 수치가 일절 포함되지 않습니다**.
- 최초 실행 시 모든 금액은 **0원**(`isConfigured: false`)으로 시작합니다.
- 모든 급여 설정·근무 기록·상여 내역은 **사용자 기기 로컬**에만 저장되며, `schemaVersion: 2` JSON 파일로 백업/복원할 수 있습니다.

---

## 핵심 기능 (v1.3.0 로직 100% 유지)

1. **근로계약서 + 직전 명세서 5블록 교차 산출 마법사**
   - 근로계약서 연봉(`÷12 / ÷13 / ÷14 / ÷16 / 직접`)과 직전 명세서 5개 블록(합계 · 지급내역 · 4종 연장시간 · 세금 · 4대보험/회비)을 교차 검증합니다.
   - 연장(1.5배)·야간(+0.5배)·휴일(1.5배)·휴일연장(2.0배) **4종 가중시간 기반 통상시급(1.0배) 원 단위 역산**.
   - **2026 국세청 근로소득 간이세액표**(`80% / 100% / 120%` 자동 판정 + 명세서 미세 보정 계수 `taxCalibrationFactor` + 8~20세 자녀 공제).
   - 직전 달 0원 오차 재현 검산 & 잔업 0시간 / 명절 0.5개월 상여 시뮬레이션.
2. **근무 계산 규칙 & 실시간 초당 급여 티커**
   - 정규 `08:30~17:30`, 조출 자동 스냅(`06:30 / 07:00 / 07:30 / 08:30`), 단시간 휴게 예외(`<4h: 0분 / 4~8h: 30분 / ≥8h: 60분`), 석식 미제외, 야간 `+0.5배` 중첩(평일연장+야간 `2.0배`, 휴일연장+야간 `2.5배`).
   - 근무 중 1초마다 적립액·초당 단가·정규 8시간 진행률·근무 구간 배지 갱신.
   - **A안(`round(통상시급 × 8h)`) 일/주 급여 통일** 및 정산 기간별 상여(`+0.5개월` / `+1.0개월`)·기타 과세/비과세 수당·공제.
3. **안드로이드 4×2 2단 가로 홈 위젯 + 양방향 동기화**
   - 왼쪽 급여 요약(예상 월 실수령액 · 일/주 급여 · 근무 상태 배지) / 오른쪽 `출근하기`·`퇴근하기` 원터치 토글.
   - 백그라운드·Doze 상태에서도 위젯이 단독으로 출퇴근 기록 및 급여를 계산하고, 앱 진입 시 WebView PWA와 자동 양방향 동기화합니다.
   - **권한 0개(인터넷 권한 없음)**: APK 내부에 내장된 정적 웹 번들(`WebViewAssetLoader`)만 로컬로 실행하고 외부 네트워크를 차단해 보안을 극대화합니다.

---

## 디렉터리 구조

```text
salary-calculator/
├── .github/workflows/
│   ├── deploy-pages.yml      # 웹앱 테스트·빌드 → GitHub Pages 자동 배포
│   └── build-android.yml     # 안드로이드 테스트 + APK 빌드
├── shared/
│   └── parity-vectors.json   # 웹(TS) ↔ 안드로이드(Kotlin) 0원 오차 공통 검증 벡터
├── web/                      # React + TypeScript + Vite + PWA 본체
└── android/                  # 경량 Android WebView + 4×2 위젯 브리지 APK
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
