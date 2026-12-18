# ARCHITECTURE — VOTE SYSTEM V2

## 1. 기존 시스템 분석 (변경하지 않음)

| 항목 | 기존(운영) | 문제 |
|---|---|---|
| 소스 | 저장소 루트 `index.html`, `index2.html` 단일 HTML | 후보 6개 고정, 단일 선택, 반 구분 없음 |
| DB | Firebase Realtime Database `vote-8c235`, 경로 `votes` 하나 | 참여자가 `votes` 전체를 읽음(실시간 득표 노출) |
| 관리자 | 소스 안의 비밀번호(공개 저장소에 노출) | 누구나 관리자 기능 사용 가능 |
| 초기화 | 클라이언트에서 `remove()` | 규칙이 사실상 공개여서 누구나 삭제 가능 |
| 배포 | GitHub Pages(`main`) | — |

V2는 위 자원을 **읽지도 쓰지도 않습니다**. 기존 비밀번호도 쓰지 않습니다(비밀번호 정책에서 명시적으로 거부).
기존 RTDB 규칙과 인증 상태는 확인하지 않았고 바꾸지도 않았습니다(PRD §5).

## 2. 전체 구조

```
[참여자 휴대폰]  vote.html ──(Firestore Lite REST, 인증 없음)──┐
[관리자 PC]     admin.html ─(Firebase Auth + Firestore 실시간)─┤──▶ Cloud Firestore (+ Security Rules = 서버 검증)
[발표 PC/TV]    display.html ─(Firebase Auth + Firestore 실시간)┘
          ▲ 정적 파일: Firebase Hosting(별도 테스트 프로젝트, 무료) — HTTPS, CSP 등 보안 헤더
```

* **서버 검증은 Firestore Security Rules에서 합니다.** GitHub Pages나 Firebase Hosting은 정적 호스팅이므로 브라우저 코드로 서버 검증을 대신하지 않습니다(PRD §5).
  규칙(`firestore.rules`)은 다음을 서버에서 강제합니다: 투표, 회차, 상태, 서버 시간(예약 시작·종료), 후보, 반·팀 관계, 참여 범위, 본인 팀 제한, 선택 수, 중복 후보, 중복 제출, 서버 타임스탬프.
* 무료 Spark 요금제에서는 Cloud Functions를 쓸 수 없습니다. 그래서 서버 함수 없이 **규칙 + 회차별 규칙 스냅샷**으로 검증합니다.
  회차 시작 시 관리자 화면이 후보·범위·배점·팀-반 매핑을 `rounds/{id}.rules`에 스냅샷으로 저장하고, 규칙은 이 스냅샷이 시작 후에 바뀌지 않도록 막습니다.

### 기술 결정과 이유

| 결정 | 이유(비용·보안·운영) |
|---|---|
| RTDB 대신 **Cloud Firestore** | RTDB 무료 요금제는 **동시 연결 100개 제한**이 있어, 참여자 100명에 관리자·발표 화면까지 더하면 초과합니다. Firestore는 이런 연결 제한이 없고, 문서 단위 규칙과 `get()`으로 회차·스냅샷 검증이 가능합니다. |
| 참여자 = **Firestore Lite(REST)** | 실시간 연결을 열지 않습니다. 오프라인 큐가 없어서 "저장 실패인데 완료 표시"가 생기지 않습니다. 번들도 작습니다(약 60KB gzip). |
| 참여자 = **로그인 없음** | PRD 요구(회원가입·로그인 불필요)입니다. Firebase 익명 로그인은 **IP당 시간당 가입 100건 제한** 때문에 행사장 공용 Wi-Fi에서 막힐 수 있어서 쓰지 않았습니다. |
| 브라우저 식별자 | `localStorage`에 무작위 256비트 비밀값을 둡니다. 문서 ID는 `SHA-256(비밀값 \| 투표ID \| 회차ID)`의 64자 16진수입니다. 규칙은 **생성만 허용**(수정·덮어쓰기 불가)하므로 투표+회차+브라우저 단위로 원자적 단일 제출이 됩니다. 원래 비밀값은 서버로 보내지 않습니다. |
| 멱등 재시도 | 제출마다 `requestId`를 넣습니다. 응답이 유실되면 자기 문서를 단건 조회(`get`만 허용, 목록 조회 불가)해서 `requestId`가 같으면 "성공"으로 판정합니다. |
| 관리자 = **Firebase Auth 이메일/비밀번호 + `admins/{uid}` 문서** | 비밀번호는 소스에 없습니다. 규칙에서 `sign_in_provider == 'password'`, admins 문서 존재 여부, `auth_time` 기준 12시간 세션 만료, 중요 작업은 10분 이내 재인증을 강제합니다. |
| 호스팅 = **새 무료 Firebase 프로젝트의 Hosting** | GitHub Pages는 `main` 브랜치에서 배포되는데 `main` 변경은 금지입니다. 별도 프로젝트로 운영과 완전히 격리하고, CSP 등 보안 헤더를 설정할 수 있습니다. |
| Preact + Vite + TypeScript | 작은 번들(모바일·LTE), 타입 안전성, 멀티 페이지 정적 빌드. |

## 3. 데이터 모델 / DB 스키마

Firestore 경로(`firestore.rules`가 스키마 검증과 권한을 정의합니다. 마이그레이션은 신규 DB라 없습니다):

```
admins/{uid}                       관리자 등록(클라이언트 쓰기 불가 — scripts/create-admin.mjs)
settings/app                       { idleMinutes } 자동 로그아웃 시간
auditLogs/{logId}                  { action, targetId, projectId, administratorId, administratorEmail, timestamp, changeSummary } — 생성만
projects/{projectId}               Project
  classes/{classId}                { projectId, name, expectedParticipants, order }
  teams/{teamId}                   { projectId, classId|null, name, description, order }
ballots/{ballotId}                 Ballot (+ candidates[] 포함, 현재 회차 미러 필드)
  rounds/{roundId}                 { ballotId, projectId, roundNumber, status, startsAt, endsAt, rules(스냅샷), parentRoundId, note, closedAt, finalizedAt }
    submissions/{sha256}           { ballotId, roundId, projectId, voterClassId, voterTeamId, selections[], submittedAt(server), requestId }
    results/final                  { rows[], winners[], tieDecisions[], participants, selectionsCount, denominatorNote, finalizedAt, finalizedBy, version }
```

PRD 논리 모델과의 대응:

| PRD 엔티티 | 구현 |
|---|---|
| Projects | `projects` (title, year, courseName, eventName, cohort, session, date, description, expectedParticipants, useClasses, theme, accentColor, status, createdAt, updatedAt) |
| Classes / Teams | `projects/{id}/classes`, `projects/{id}/teams` — 이름이 같아도 고유 ID(A반 1조 ≠ B반 1조) |
| Ballots | `ballots` (targetType, scope→eligibleClassIds, votingMode, selectionRule, maxSelections, rankWeights, excludeOwnTeam, expectedParticipants, winnerCount, ceremony, board) |
| Candidates | `ballots.candidates[]` (id, teamId, classId, name, description, type, order). 회차 시작 시 `rules.candidates`에 스냅샷 |
| Rounds | `ballots/{id}/rounds` (rulesSnapshot = `rules`) |
| Submissions | `.../submissions/{browserIdentifierHash}` (selections는 순위 투표일 때 순서 = 순위) |
| AwardResults | `.../results/final` (rows: candidateId, rank, finalRank, awardName, score, votes, rate + winners, 확정 일시, 버전) |
| AuditLogs | `auditLogs` |

* **득표율 분모 = 제출 인원(참여자 수)**입니다. 복수·순위 투표는 합계가 100%를 넘을 수 있고, UI와 XLSX에 분모를 명시합니다.
* 순위 점수는 제출 시점의 회차 스냅샷 배점(`rules.rankWeights`)으로 계산합니다.
* 확정 결과는 `results/final`에 보존하고, 수정하려면 재인증이 필요하며 버전이 올라갑니다. 기록은 관리자가 삭제하기 전까지 보존됩니다.

## 4. 무료 요금제 용량 산정 (Firebase Spark)

| 한도(일) | 무료 | 100명 1회 투표(10분) 예상 사용량 |
|---|---|---|
| Firestore 읽기 | 50,000 | 참여자 1명당 초기 로딩 약 8~15건(투표, 회차, 프로젝트, 반·팀, 본인 제출 확인) + 20초 상태 확인(회차 1건) × 30회 → **약 4,500** / 관리자·발표 화면 리스너 3개 × 제출 100건 → **약 300** / 규칙 `get()` 제출당 1건 → 100. **합계 약 5,000** |
| Firestore 쓰기 | 20,000 | 제출 100 + 관리자 작업 수십 건 → **약 150** |
| 저장 용량 | 1 GiB | 제출 1건 약 0.5KB → 무시할 수준 |
| 동시 연결 | 제한 없음(웹 SDK 기준 100만) | 참여자는 REST, 실시간 연결은 관리자·발표 화면만 |
| Hosting 전송 | 360 MB/일 | 참여자 1명 약 0.2MB(첫 접속, 이후 캐시) × 100 → **약 20MB**. 관리자·발표 화면 약 0.8MB |
| Auth(이메일/비밀번호) | 무료 | 관리자 1명 |

→ **100명 규모 투표를 하루 약 8~9회까지 무료 범위에서 운영할 수 있다고 추정합니다**(읽기 한도 기준).
한도를 넘으면 해당 일에 Firestore 요청이 거부됩니다(과금되지 않음). 더 큰 규모가 필요하면 Blaze(종량제) 전환을 검토해야 하는데, 이는 **유료이므로 별도 승인 사항**입니다.
실제 서비스에서의 부하 측정 결과는 [TEST_REPORT.md](TEST_REPORT.md) T32를 보세요.

## 5. 화면별 모듈

| 경로 | 주요 모듈 |
|---|---|
| `src/lib` | `domain.ts`(규칙 스냅샷·검증·집계·동점·수상 배정 — 순수 함수, 단위 테스트), `export.ts`(QR, XLSX 작성기, PNG), `ui.tsx`(모달, 확인, 토스트, 접근성) |
| `src/admin` | `auth.ts`(로그인 실패 제한, 재인증, 비밀번호 정책), `data.ts`(CRUD, 회차, 확정, 감사 로그), `pages/*`(대시보드, 프로젝트, 반·팀, 투표 설정, 운영·QR, 결과·확정, 시상식 설정, 이력, 설정) |
| `src/vote` | `api.ts`(Lite REST, 재시도, 멱등, 식별자), `main.tsx`(공통/개별 QR, 소속 선택, 후보 선택, 확인, 제출, 완료) |
| `src/display` | `main.tsx`(QR 현황판, 시상식 A/B/C, 키보드·프레젠터, 전체 화면), `fx.ts`(WebAudio 효과음, 콘페티, 모션 감소 대응) |
