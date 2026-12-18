# VOTE SYSTEM V2

**사이트**: https://vote-system-v2.web.app (관리자: `/admin.html`) — 이전 주소 https://vote-v2-test-5daeb1.web.app 도 같은 사이트로 계속 열림. 무료 Firebase 프로젝트 `vote-v2-test-5daeb1`

교육·경진대회·워크숍·행사에서 반복해서 쓸 수 있는 투표 및 시상 시스템입니다. 교육담당자가 코드를 고치지 않고 운영합니다.
요구사항은 [PRD.md](PRD.md)(PRD v2.1)를 기준으로 했습니다.

> **기존 운영 사이트와 분리되어 있습니다.** 이 폴더(`v2/`)는 기존 운영 사이트(저장소 루트의 `index.html`, `index2.html`), 기존 Firebase RTDB(`vote-8c235`), 기존 QR을 **읽거나 바꾸지 않습니다**.
> 개발 브랜치 `claude/bold-mccarthy-h0ec1f`에서만 작업했고, `main`과 GitHub Pages 배포 경로는 건드리지 않았습니다.

## 구성

| 화면 | 파일 | 대상 |
|---|---|---|
| 시작 페이지 | `index.html` | 관리자 진입 링크 |
| 관리자 대시보드 | `admin.html` | 관리자(공용 계정 1개), PC 중심 반응형 |
| 참여자 투표 | `vote.html?p=<프로젝트ID>` (공통 QR) / `vote.html?b=<투표ID>` (개별 QR) | 참여자(로그인·설치 불필요), iOS/Android 최적화 |
| 발표 화면 | `display.html?mode=board&b=…` (QR 현황판) / `display.html?mode=ceremony&b=…` (시상식) | 16:9 전체 화면, 관리자 로그인 필요 |

기술 스택: Vite + Preact + TypeScript(정적 빌드), Firebase Authentication(이메일/비밀번호), Cloud Firestore와 Security Rules, Firebase Hosting(무료 Spark 요금제).
선택 이유와 용량 산정은 [ARCHITECTURE.md](ARCHITECTURE.md)에 있습니다.

## 문서

| 문서 | 내용 |
|---|---|
| [PRD.md](PRD.md) | 요구사항 원문 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 구조, 데이터 모델·스키마, 기술 결정, 무료 요금제 용량 산정 |
| [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) | 단계별 구현 계획과 진행 결과, FR 매핑 |
| [TEST_REPORT.md](TEST_REPORT.md) | T01~T36 결과와 근거(PASS / 부분 / 미수행 구분) |
| [SECURITY_CHECKLIST.md](SECURITY_CHECKLIST.md) | 보안 점검표 |
| [CHANGELOG.md](CHANGELOG.md) | 변경 이력 |
| [docs/ADMIN_MANUAL.md](docs/ADMIN_MANUAL.md) | 관리자 매뉴얼(행사 당일 운영 순서 포함) |
| [docs/DEPLOY_RECOVERY.md](docs/DEPLOY_RECOVERY.md) | 테스트 배포·복구 가이드 |
| `firestore.rules` | DB 보안 규칙(서버 측 검증) |
| `scripts/seed-demo.mjs` | 가상 데이터 생성 |
| `.env.example` | 환경변수 예시(비밀 없음) |

## 로컬 실행(에뮬레이터, 비용 없음)

```bash
cd v2
npm ci
npx firebase emulators:start --project demo-vote-v2          # 터미널 1 (Java 21+ 필요)
# 터미널 2: 관리자 계정·가상 데이터
export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-vote-v2
ADMIN_EMAIL=admin@test.local ADMIN_PASSWORD='<10자 이상 영문+숫자>' node scripts/create-admin.mjs
node scripts/seed-demo.mjs
VITE_USE_EMULATOR=1 npm run dev                               # http://localhost:5173/admin.html
```

## 테스트

```bash
npm run test:unit                 # 집계·검증 로직 단위 테스트 (13)
npm run test:rules                # Firestore 보안 규칙 테스트 (31, 에뮬레이터 자동 실행)
# E2E(Playwright, 32개 시나리오): 에뮬레이터와 `vite preview`(dist-emu)를 띄운 뒤
VITE_USE_EMULATOR=1 npx vite build --outDir dist-emu && npx vite preview --outDir dist-emu --port 4173 --host 127.0.0.1 &
node tests/e2e/e2e.cjs
# 부하(참여자 100명 동시 접속·제출 + 관리자/발표 화면 리스너 3개)
node tests/load/load.mjs
```

## 배포

[docs/DEPLOY_RECOVERY.md](docs/DEPLOY_RECOVERY.md)를 보세요. 별도의 **새 무료 Firebase 프로젝트**에 배포하므로 기존 GitHub Pages와 기존 Firebase(`vote-8c235`)에는 영향이 없습니다.
