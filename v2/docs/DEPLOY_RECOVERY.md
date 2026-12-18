# 테스트 배포·복구 가이드

**현재 환경(정식 사용)**: 프로젝트 `vote-v2-test-5daeb1`, URL https://vote-system-v2.web.app (이전 주소 https://vote-v2-test-5daeb1.web.app 도 같은 버전을 배포 — `firebase.json`의 hosting 배열에 두 사이트), Firestore 리전 asia-northeast3(서울), 관리자 아이디 `juyoung7`(내부 계정 `juyoung7@vote-v2.test`, 비밀번호는 저장소에 없음). 로그인 화면에 `@`가 없는 아이디를 넣으면 `@vote-v2.test`가 자동으로 붙습니다.

**원칙**: 기존 운영(GitHub Pages `main`, Firebase RTDB `vote-8c235`)과 완전히 분리된 **새 무료(Spark) Firebase 프로젝트**에 배포합니다. 결제 계정을 연결하지 않으므로 비용이 발생하지 않습니다(한도를 넘으면 그날 요청이 거부될 뿐 과금되지 않음).

## A. 처음 배포 (한 번만)

1. Google 계정 인증(사용자): Claude Code 세션에서 `gcloud auth login --no-launch-browser`가 보여 주는 링크를 열고, 로그인한 뒤 확인 코드를 붙여 넣습니다. 또는 PC에서 `npx firebase login`.
2. 프로젝트 만들기(예: `vote-v2-test-xxxx`):
   ```bash
   gcloud projects create vote-v2-test-xxxx --name="Vote V2 Test"
   # Firebase 추가 (REST)
   curl -X POST -H "Authorization: Bearer $(gcloud auth print-access-token)" \
     https://firebase.googleapis.com/v1beta1/projects/vote-v2-test-xxxx:addFirebase
   gcloud services enable firestore.googleapis.com identitytoolkit.googleapis.com firebasehosting.googleapis.com --project vote-v2-test-xxxx
   gcloud firestore databases create --location=asia-northeast3 --project vote-v2-test-xxxx
   ```
3. 이메일/비밀번호 로그인 켜기: Firebase 콘솔 → Authentication → **[시작하기]** → 로그인 방법 → 이메일/비밀번호 사용 설정. (처음 초기화는 콘솔에서만 무료로 가능합니다. API `identityPlatform:initializeAuth`는 결제 계정을 요구함)
4. 웹 앱 등록 후 설정값을 `v2/.env.live`에 적습니다(`.env.example` 참고, git 제외). 로컬 에뮬레이터 빌드와 섞이지 않도록 `--mode live`로만 읽습니다.
5. 빌드와 배포:
   ```bash
   cd v2 && npm ci && npm run build:live
   npx firebase deploy --only firestore:rules,firestore:indexes,hosting --project vote-v2-test-xxxx
   ```
6. 관리자 계정(비밀번호는 채팅이나 저장소에 남기지 말 것):
   ```bash
   GCLOUD_PROJECT=vote-v2-test-xxxx ADMIN_EMAIL=<아이디>@vote-v2.test ADMIN_PASSWORD=<임시 비밀번호> node scripts/create-admin.mjs
   GCLOUD_PROJECT=vote-v2-test-xxxx node scripts/seed-demo.mjs   # 가상 데이터(선택)
   ```
   → 첫 로그인 직후 관리자 화면의 [설정]에서 비밀번호를 바꾸세요.
7. 확인: `https://vote-v2-test-xxxx.web.app/admin.html`, 휴대폰 LTE로 QR 접속, `node tests/load/load.mjs`(실서비스 대상 환경변수 지정)로 100명 부하 측정.

## B. 업데이트 재배포
```bash
cd v2 && git pull && npm ci && npm run build:live
npx firebase deploy --only hosting --project <id>          # 화면만
npx firebase deploy --only firestore:rules --project <id>  # 규칙 변경 시
```
* 데이터는 Firestore에 있으므로 재배포해도 지워지지 않습니다. QR 주소(`vote.html?b=<ID>`, `?p=<ID>`)는 빌드와 무관해 그대로 유지됩니다.
* 행사 중에는 배포하지 마세요(참여자 화면이 새 버전으로 바뀔 수 있음).

## C. 복구
| 상황 | 조치 |
|---|---|
| 배포 후 화면 오류 | Firebase 콘솔 → Hosting → 출시 기록 → 이전 버전 **롤백**(한 번 클릭). 또는 이전 커밋을 체크아웃해서 다시 배포 |
| 규칙 배포 오류 | 이전 커밋의 `firestore.rules`로 `firebase deploy --only firestore:rules` (콘솔 → Firestore → 규칙에도 이력이 남음) |
| 관리자 비밀번호 분실 | `create-admin.mjs`를 같은 이메일로 다시 실행(비밀번호 재설정, 권한 유지) |
| 로그인 잠금 | 5분 기다리기(브라우저 단위). Firebase 서버 측 제한은 일정 시간 뒤 풀림 |
| 데이터 백업 | 무료 요금제는 관리형 백업(Export)이 유료입니다. 대신 투표마다 **XLSX를 내려받아 보관**하세요. 확정 결과는 `results/final`에 보존됩니다 |
| 일일 한도 초과 | 다음 날(태평양 시간 자정) 자동으로 풀립니다. 행사가 많은 날에는 Blaze 전환을 검토(유료, 사전 승인 필요) |
| 테스트 환경 폐기 | `gcloud projects delete <id>` (운영과 무관) |

## D. 운영 반영(별도 승인 후에만)
기존 운영 URL을 V2로 바꾸는 작업은 **사용자의 별도 승인 사항**이라 하지 않았습니다. 승인 뒤의 방법(예: 기존 페이지에 V2 링크 추가, 또는 V2 전용 도메인 연결)은 그때 결정합니다.
