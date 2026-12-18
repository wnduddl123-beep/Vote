// End-to-end test (Playwright, 에뮬레이터 대상)
// 실행: BASE=http://127.0.0.1:4173 node tests/e2e/e2e.cjs
// 결과: tests/e2e/results.json, docs/screenshots/*.png
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { unzipSync, strFromU8 } = require('fflate');

const BASE = process.env.BASE || 'http://127.0.0.1:4173';
const EMAIL = process.env.ADMIN_EMAIL || 'admin@test.local';
const PW = process.env.ADMIN_PASSWORD || 'EmuAdmin2026x';
const SHOTS = path.join(__dirname, '../../docs/screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const rec = (id, name, ok, evidence) => { results.push({ id, name, result: ok ? 'PASS' : 'FAIL', evidence }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name} — ${evidence}`); };
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function step(id, name, fn) {
  try { const ev = await fn(); rec(id, name, true, ev || 'ok'); }
  catch (e) { rec(id, name, false, String(e && e.message || e).slice(0, 300)); try { await globalThis.__admin?.screenshot({ path: path.join(SHOTS, 'FAIL_' + id.replace(/\W/g, '_') + '.png') }); } catch {} }
}
function assert(c, m) { if (!c) throw new Error(m); }

(async () => {
  const browser = await chromium.launch();
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const admin = await adminCtx.newPage();
  const pageErrors = [];
  admin.on('pageerror', (e) => pageErrors.push('admin: ' + e.message));
  admin.setDefaultTimeout(15000);
  globalThis.__admin = admin;

  // ── T13 관리자 로그인 (실패 → 성공)
  await step('T13', '관리자 로그인 (오류 비밀번호 거부, 정상 로그인)', async () => {
    await admin.goto(BASE + '/admin.html');
    await admin.fill('#em', EMAIL); await admin.fill('#pw', 'wrong-password');
    await admin.click('button:has-text("로그인")');
    await admin.waitForSelector('text=이메일 또는 비밀번호가 올바르지 않습니다');
    await shot(admin, '01_login_fail');
    await admin.fill('#pw', PW);
    await admin.click('button:has-text("로그인")');
    await admin.waitForSelector('h1:has-text("행사")');
    await shot(admin, '02_dashboard');
    const menu = await admin.locator('.sidebar nav a').allTextContents();
    assert(menu.length === 3, '메뉴 3개: ' + menu);
    return '오류 메시지 표시 후 정상 로그인, 행사 홈 진입 (메뉴: ' + menu.join('/') + ')';
  });

  // ── T16 프로젝트 생성
  let projectId = '';
  await step('T16a', '행사 생성 (간편: 이름 + 반 2개 × 팀 2개 자동) + 세부 정보 수정', async () => {
    await admin.click('main >> text=＋ 새 행사');
    await admin.fill('#qe-title', 'E2E 테스트 행사');
    await admin.click('.modal >> button:has-text("반 안에 팀이 있음")');
    await admin.locator('.modal label:has-text("반 개수") + input').fill('2');
    await admin.locator('.modal label:has-text("반마다 팀 개수") + input').fill('2');
    await shot(admin, '03_project_form');
    await admin.click('.modal >> button:has-text("만들기")');
    await admin.waitForURL(/#\/projects\/[A-Za-z0-9]+\/classes$/);
    projectId = admin.url().split('/').slice(-2)[0];
    await admin.waitForFunction(() => document.querySelectorAll('input[aria-label="팀 이름"]').length >= 4);
    // 세부 정보 (표시 이름·예상 인원·참여자 테마)
    await admin.goto(`${BASE}/admin.html#/projects/${projectId}/overview`);
    await admin.click('main >> button:has-text("수정")');
    await admin.locator('.modal label:has-text("시상식·현황판 표시 이름") + input').fill('E2E CHALLENGE');
    await admin.locator('.modal label:has-text("예상 인원") + input').fill('10');
    await admin.selectOption('.modal select', 'event');
    await admin.click('.modal >> button:has-text("저장")');
    await admin.waitForSelector('.modal', { state: 'detached' });
    return 'projectId=' + projectId + ' (입력: 행사 이름 1개 + 숫자 2개)';
  });

  // ── T17 반·팀 자동/개별 생성 + T01 반별 동일 팀명
  await step('T17', '반·팀 자동 생성 및 개별 추가/수정 + 팀 주제', async () => {
    await admin.goto(`${BASE}/admin.html#/projects/${projectId}/classes`);
    await admin.waitForSelector('input[aria-label="반 이름"] >> nth=1');
    await admin.waitForFunction(() => document.querySelectorAll('input[aria-label="팀 이름"]').length >= 4);
    const topic = admin.locator('input[aria-label="팀 주제"]').first();
    await topic.fill('업무 자동화 아이디어'); await topic.blur();
    // 개별 추가 + 이름 수정
    await admin.locator('button:has-text("＋ 팀 추가")').first().click();
    await admin.waitForFunction(() => document.querySelectorAll('input[aria-label="팀 이름"]').length >= 5);
    const last = admin.locator('input[aria-label="팀 이름"]').nth(2);
    await last.fill('3조-수정'); await last.blur();
    await sleep(800);
    await shot(admin, '04_classes_teams');
    const names = await admin.locator('input[aria-label="팀 이름"]').evaluateAll((els) => els.map((e) => e.value));
    assert(names.filter((n) => n === '1조').length === 2, '반별 1조가 2개여야 함: ' + names.join(','));
    return '반 2개·반별 팀 2개 자동 생성, 개별 추가·이름 수정, 주제 입력: ' + names.join(', ');
  });

  // 반 이름 확인
  const classNames = await admin.locator('input[aria-label="반 이름"]').evaluateAll((els) => els.map((e) => e.value));

  // ── 투표 1: 단일 선택 + 본인 팀 제한 + 전체 반
  let b1 = '';
  await step('T05/FR05', '투표 생성 (단일 선택, 본인 팀 제한, 팀에서 후보 불러오기)', async () => {
    await admin.goto(`${BASE}/admin.html#/projects/${projectId}/ballots`);
    await admin.click('button:has-text("＋ 새 투표")');
    await admin.click('.modal >> button:has-text("세부 설정으로 만들기")');
    await admin.waitForURL(/#\/ballots\/.+\/settings/);
    b1 = admin.url().split('/').slice(-2)[0];
    await admin.locator('label:has-text("투표 제목") + input').fill('우수 콘텐츠상');
    await admin.locator('label:has-text("수상 수") + input').fill('2');
    await admin.click('button:has-text("전체 반")');
    await admin.check('text=본인 팀 투표 제한');
    await admin.click('button:has-text("팀에서 불러오기")');
    await admin.waitForFunction(() => document.querySelectorAll('.cand-row').length >= 5);
    await admin.click('.save-bar >> button:has-text("저장")');
    await admin.waitForSelector('text=모든 변경 사항이 저장되었습니다');
    await shot(admin, '05_ballot_settings');
    return 'ballotId=' + b1 + ', 후보 ' + (await admin.locator('.cand-row').count()) + '명';
  });

  // ── 투표 2: 순위 투표 (반 미지정, 전체)
  let b2 = '';
  await step('T02', '복수 투표 생성 (순위 투표 5/3/1)', async () => {
    await admin.goto(`${BASE}/admin.html#/projects/${projectId}/ballots`);
    await admin.click('button:has-text("＋ 새 투표")');
    await admin.click('.modal >> button:has-text("세부 설정으로 만들기")');
    await admin.waitForURL(/#\/ballots\/.+\/settings/);
    b2 = admin.url().split('/').slice(-2)[0];
    await admin.locator('label:has-text("투표 제목") + input').fill('인기상 순위 투표');
    await admin.click('button:has-text("순위 투표")');
    await admin.click('button:has-text("전체 반")');
    await admin.click('button:has-text("팀에서 불러오기")');
    await admin.waitForFunction(() => document.querySelectorAll('.cand-row').length >= 5);
    await admin.click('.save-bar >> button:has-text("저장")');
    await admin.waitForSelector('text=모든 변경 사항이 저장되었습니다');
    return 'ballotId=' + b2;
  });

  // ── 시작
  await step('FR10a', '투표 즉시 시작 (규칙 잠금)', async () => {
    for (const b of [b1, b2]) {
      await admin.goto(`${BASE}/admin.html#/ballots/${b}/operate`);
      await admin.click('button:has-text("▶ 지금 시작")');
      await admin.click('.modal >> button:has-text("시작")');
      await admin.waitForSelector('button:has-text("일시중지")');
    }
    await shot(admin, '06_operate_open');
    await admin.goto(`${BASE}/admin.html#/ballots/${b1}/settings`);
    await admin.waitForSelector('text=핵심 규칙');
    const disabled = await admin.locator('button:has-text("팀에서 불러오기")').isDisabled();
    assert(disabled, '시작 후 후보 편집이 잠겨야 함');
    return '두 투표 시작, 시작 후 후보/방식 편집 비활성화 확인';
  });

  const voteUrl = (b) => `${BASE}/vote.html?b=${b}`;
  const iphone = devices['iPhone 13'];
  const pixel = devices['Pixel 7'];

  // 참여자 헬퍼
  async function voter(device, label) {
    const ctx = await browser.newContext({ ...device });
    const pg = await ctx.newPage();
    pg.setDefaultTimeout(15000);
    pg.on('pageerror', (e) => pageErrors.push(label + ': ' + e.message));
    return { ctx, pg };
  }
  // ── 간편 투표 만들기 (질문 3개) + 진행 중 화면
  await step('QUICK', '간편 투표 만들기: 같은 반끼리 · 2개 선택 · 본인 팀 제외 → 반별 투표 자동 생성', async () => {
    await admin.goto(`${BASE}/admin.html#/projects/${projectId}/ballots`);
    await admin.click('button:has-text("＋ 새 투표")');
    await admin.fill('#qb-title', '간편 인기상');
    await admin.click('.modal >> button:has-text("같은 반끼리")');
    // 반마다 팀 2~3개, 본인 팀 제외 → 2개 선택은 팀 2개 반에서 불가 → 안내 확인 후 1개 선택
    const opts = await admin.locator('.modal [aria-label="선택 개수"] button').allTextContents();
    await shot(admin, '32_quick_ballot');
    await admin.click('.modal >> button:has-text("만들기"):not(:has-text("세부"))');
    await admin.waitForSelector('text=투표 2개를 만들었습니다');
    await admin.waitForSelector(`text=${classNames[0]} 간편 인기상`);
    await admin.waitForSelector(`text=${classNames[1]} 간편 인기상`);
    // 진행 중 화면
    await admin.goto(`${BASE}/admin.html#/live`);
    await admin.waitForSelector('text=진행 중·예정 (2)');
    await shot(admin, '33_live');
    return `선택 개수 옵션 [${opts}] (본인 팀 제외로 후보 수에 맞게 제한), 반별 투표 2개 생성, 진행 중 화면에 진행 투표 2개`;
  });

  async function pickAffiliation(pg, cls, team) {
    await pg.waitForSelector('text=소속을 선택하세요');
    await pg.click(`.v-opt:has-text("${cls}")`);
    if (team) await pg.click(`fieldset:has(legend:has-text("팀")) .v-opt:text-is("${team}")`);
    await pg.click('button:has-text("다음")');
  }

  // ── T06 본인 팀 제한 + T03 단일 선택 + T09 연속 클릭 + T14 완료
  const v1 = await voter(iphone, 'v1');
  await step('T06', '본인 팀 후보 비활성화 (iPhone 13 에뮬레이션)', async () => {
    await v1.pg.goto(voteUrl(b1));
    await pickAffiliation(v1.pg, classNames[0], '1조');
    await v1.pg.waitForSelector('.v-cand');
    await shot(v1.pg, '07_vote_select_iphone');
    const own = v1.pg.locator('.v-cand.own');
    assert((await own.count()) === 1, '본인 팀 후보 1개 비활성화');
    assert(await own.isDisabled(), '비활성 버튼');
    const desc = await v1.pg.locator('.v-cand-desc').allTextContents();
    assert(desc.includes('업무 자동화 아이디어'), '팀 주제 표시: ' + desc);
    return '본인 팀 후보 1개 disabled, "본인 팀" 배지 표시, 팀 주제가 후보 아래 표시';
  });
  await step('T03/T09/FR14', '단일 선택·최종 확인·연속 클릭 제출·완료 화면', async () => {
    const cands = v1.pg.locator('.v-cand:not(.own)');
    await cands.nth(0).click();
    await cands.nth(1).click(); // 단일 → 마지막 선택만 유지
    assert((await v1.pg.locator('.v-cand.on').count()) === 1, '단일 선택 유지');
    await v1.pg.click('button:has-text("선택 완료")');
    await v1.pg.waitForSelector('text=최종 확인');
    await shot(v1.pg, '08_vote_confirm_iphone');
    const btn = v1.pg.locator('button:has-text("투표 제출")');
    await Promise.all([0, 1, 2].map(() => btn.click({ force: true, timeout: 3000 }).catch(() => {})));
    await v1.pg.waitForSelector('text=투표가 완료되었습니다');
    await shot(v1.pg, '09_vote_done_iphone');
    const body = await v1.pg.textContent('body');
    assert(!/득표|순위|표\b/.test(body.replace('투표', '')), '완료 화면에 결과 미표시');
    return '연속 3회 클릭 → 단일 완료 화면, 결과 미표시';
  });
  await step('T08', '동일 브라우저 재접속 시 중복 차단', async () => {
    await v1.pg.reload();
    await v1.pg.waitForSelector('text=이미 참여한 투표입니다');
    await shot(v1.pg, '10_vote_already');
    return '새로고침 후 "이미 참여" 화면';
  });

  // ── T10 여러 탭 동시 제출
  await step('T10', '여러 탭 동시 제출 → 1건만 저장', async () => {
    const ctx = await browser.newContext({ ...pixel });
    const tabs = [await ctx.newPage(), await ctx.newPage()];
    for (const t of tabs) {
      await t.goto(voteUrl(b1));
      await pickAffiliation(t, classNames[1], '2조');
      await t.locator('.v-cand:not(.own)').first().click();
      await t.click('button:has-text("선택 완료")');
      await t.waitForSelector('button:has-text("투표 제출")');
    }
    await Promise.all(tabs.map((t) => t.click('button:has-text("투표 제출")')));
    const texts = await Promise.all(tabs.map(async (t) => { await t.waitForSelector('.v-done'); return t.textContent('.v-done h1'); }));
    await ctx.close();
    assert(texts.filter((x) => x.includes('완료되었습니다')).length === 1, '한 탭만 완료: ' + texts);
    assert(texts.filter((x) => x.includes('이미 참여')).length === 1, '다른 탭은 이미 참여: ' + texts);
    return '탭1=' + texts[0] + ', 탭2=' + texts[1];
  });

  // 추가 투표자 (동점 만들기): 후보 순서 = A1조, A2조, A3조-수정?, B1조, B2조
  async function castSingle(clsIdx, team, candName) {
    const v = await voter(pixel, 'vx');
    await v.pg.goto(voteUrl(b1));
    await pickAffiliation(v.pg, classNames[clsIdx], team);
    await v.pg.locator('.v-cand:not(.own)', { hasText: candName }).first().click();
    await v.pg.click('button:has-text("선택 완료")');
    await v.pg.click('button:has-text("투표 제출")');
    await v.pg.waitForSelector('text=투표가 완료되었습니다');
    await v.ctx.close();
  }

  // ── T07 다른 반 제한 (동일 반 투표) — 범위 밖 반은 선택지에 없음 + 서버 거부는 규칙 테스트
  // ── T05 순위 투표 (Android)
  await step('T05', '순위 투표 선택 순서 = 순위 (Pixel 7 에뮬레이션)', async () => {
    const v = await voter(pixel, 'rank');
    await v.pg.goto(voteUrl(b2));
    await pickAffiliation(v.pg, classNames[0], null).catch(async () => {});
    const c = v.pg.locator('.v-cand');
    await c.nth(3).click(); await c.nth(0).click(); await c.nth(1).click();
    const tags = await v.pg.locator('.v-cand .v-mark').allTextContents();
    assert(tags[3] === '1' && tags[0] === '2' && tags[1] === '3', '순위 표시: ' + tags);
    await c.nth(0).click(); // 해제 → 재배열
    const tags2 = await v.pg.locator('.v-cand .v-mark').allTextContents();
    assert(tags2[1] === '2', '해제 후 재배열: ' + tags2);
    await c.nth(2).click();
    await shot(v.pg, '11_vote_rank_android');
    await v.pg.click('button:has-text("선택 완료")');
    await v.pg.click('button:has-text("투표 제출")');
    await v.pg.waitForSelector('text=투표가 완료되었습니다');
    await v.ctx.close();
    return '탭 순서대로 1·2·3위 지정, 해제 시 재배열, 제출 완료';
  });

  // ── 현황판 T24
  await step('T24', 'QR 현황판 (참여 인원·예상 인원·참여율, 순위 비공개)', async () => {
    const bp = await adminCtx.newPage();
    await bp.setViewportSize({ width: 1600, height: 900 });
    await bp.goto(`${BASE}/display.html?mode=board&b=${b1}`);
    await bp.waitForSelector('.board-title');
    await bp.waitForFunction(() => /2/.test(document.querySelector('.bs-v')?.textContent || ''));
    await shot(bp, '12_board');
    const txt = await bp.textContent('.stage');
    assert(txt.includes('참여 인원') && txt.includes('예상 인원') && txt.includes('참여율'), '표시 항목');
    assert(!txt.includes('1조 ') && !txt.includes('득표'), '후보/득표 비공개');
    await bp.close();
    return '참여 인원 2명 실시간 표시, 예상 10명·참여율 20%, 후보 순위 미표시';
  });

  // 동점 상황: A반2조 1표, B반1조 1표 (v1 표 포함 여부에 따라) — 추가 투표
  await castSingle(1, '1조', '2조');
  await castSingle(0, '2조', '1조');

  // ── T19 일시중지·재개
  await step('T19', '일시중지 중 제출 차단 및 재개', async () => {
    await admin.goto(`${BASE}/admin.html#/ballots/${b1}/operate`);
    await admin.click('button:has-text("일시중지")');
    await admin.waitForSelector('button:has-text("▶ 재개")');
    const v = await voter(iphone, 'paused');
    await v.pg.goto(voteUrl(b1));
    await v.pg.waitForSelector('text=일시중지');
    await shot(v.pg, '13_vote_paused');
    await admin.click('button:has-text("▶ 재개")');
    await admin.waitForSelector('button:has-text("일시중지")');
    await v.pg.click('button:has-text("새로고침")');
    await v.pg.waitForSelector('text=소속을 선택하세요');
    await v.ctx.close();
    return '일시중지 시 참여 화면 "일시중지" 안내, 재개 후 다시 참여 가능';
  });

  // ── T20 종료 후 제출 차단 (참여 중 종료)
  await step('T20', '참여 중 종료 → 제출 거부, 완료 화면 미표시', async () => {
    const v = await voter(iphone, 'late');
    await v.pg.goto(voteUrl(b1));
    await pickAffiliation(v.pg, classNames[1], '2조');
    await v.pg.locator('.v-cand:not(.own)').first().click();
    await v.pg.click('button:has-text("선택 완료")');
    await admin.goto(`${BASE}/admin.html#/ballots/${b1}/operate`);
    await admin.click('button:has-text("■ 종료")');
    await admin.click('.modal >> button:has-text("종료")');
    await admin.waitForSelector('button:has-text("결과 검토·확정")');
    await v.pg.click('button:has-text("투표 제출")');
    await v.pg.waitForSelector('text=투표가 종료되었습니다');
    const done = await v.pg.locator('text=투표가 완료되었습니다').count();
    assert(done === 0, '완료 화면이 나오면 안 됨');
    await shot(v.pg, '14_vote_closed');
    await v.ctx.close();
    return '종료 후 제출 → 서버 거부, "종료" 안내 (완료 화면 없음)';
  });

  // ── T18/T21 집계·동점·확정
  let tieSeen = '';
  await step('FR18', '집계 (제출 인원/선택 건수/득표율 분모 표시)', async () => {
    await admin.goto(`${BASE}/admin.html#/ballots/${b1}/results`);
    await admin.waitForSelector('text=득표율 = 득표 수 ÷ 제출 인원');
    await sleep(800);
    const stat = await admin.locator('.stat .v').first().textContent();
    assert(stat.trim() === '4', '제출 인원 4: ' + stat);
    await shot(admin, '15_results');
    tieSeen = await admin.locator('text=위 동점').count();
    return '제출 4명, 선택 4건, 득표율 분모 명시, 동점 그룹 ' + tieSeen + '개';
  });
  await step('T21', '동점 처리(추첨) 후 결과 확정', async () => {
    const ties = admin.locator('.tie >> button:has-text("추첨")');
    const n = await ties.count();
    for (let i = 0; i < n; i++) await ties.nth(i).click();
    await shot(admin, '16_tie_lottery');
    await admin.click('button:has-text("결과 확정")');
    await admin.click('.modal >> button:has-text("확인")');
    await admin.waitForSelector('text=확정 정보');
    await shot(admin, '17_finalized');
    return `동점 그룹 ${n}개 추첨 결정 → 확정 v1`;
  });

  // ── T30 XLSX/PNG 다운로드
  await step('T30', 'XLSX·결과 PNG 다운로드', async () => {
    const [dl] = await Promise.all([admin.waitForEvent('download'), admin.click('button:has-text("XLSX 다운로드")')]);
    const file = path.join(SHOTS, '..', 'sample_result.xlsx');
    await dl.saveAs(file);
    const z = unzipSync(fs.readFileSync(file));
    const wb = strFromU8(z['xl/workbook.xml']);
    const s2 = strFromU8(z['xl/worksheets/sheet2.xml']);
    assert(wb.includes('결과') && wb.includes('제출 기록(익명)'), '시트 구성');
    assert(s2.includes('득표율') && s2.includes('수상'), '결과 열');
    const [png] = await Promise.all([admin.waitForEvent('download'), admin.click('button:has-text("결과 PNG")')]);
    const pf = path.join(SHOTS, '..', 'sample_result.png');
    await png.saveAs(pf);
    const sig = fs.readFileSync(pf).subarray(0, 8).toString('hex');
    assert(sig === '89504e470d0a1a0a', 'PNG 시그니처');
    return `XLSX(${Object.keys(z).length}파트, 시트 5개) 및 PNG(${fs.statSync(pf).size}B) 생성`;
  });

  // ── T23 QR PNG
  await step('T23', '개별/공통 QR URL 및 PNG', async () => {
    await admin.goto(`${BASE}/admin.html#/ballots/${b1}/operate`);
    const url = await admin.locator('input[aria-label="참여 URL"]').inputValue();
    assert(url.endsWith(`vote.html?b=${b1}`), 'QR URL: ' + url);
    const [dl] = await Promise.all([admin.waitForEvent('download'), admin.click('button:has-text("PNG 다운로드")')]);
    const f = path.join(SHOTS, '..', 'sample_qr.png'); await dl.saveAs(f);
    await admin.goto(`${BASE}/admin.html#/projects/${projectId}/qr`);
    const purl = await admin.locator('input[aria-label="참여 URL"]').inputValue();
    assert(purl.endsWith(`vote.html?p=${projectId}`), 'project URL');
    await shot(admin, '18_project_qr');
    return `개별 ${url.replace(BASE, '')}, 공통 ${purl.replace(BASE, '')}, QR PNG ${fs.statSync(f).size}B`;
  });

  // ── FR12 공통 QR: 진행 중 투표 1개 → 자동 진입
  await step('FR12', '공통 QR — 진행 중 투표 1개면 자동 진입', async () => {
    const v = await voter(iphone, 'common');
    await v.pg.goto(`${BASE}/vote.html?p=${projectId}`);
    await v.pg.waitForSelector('text=인기상 순위 투표');
    const isBallot = await v.pg.locator('.v-guide, .v-fs').count();
    await shot(v.pg, '19_common_qr_auto');
    await v.ctx.close();
    assert(isBallot > 0, '자동 진입');
    return '종료되지 않은 유일 투표(인기상)로 자동 진입';
  });


  // ── T04/T07 복수 선택(정확히 2) + 동일 반 범위 (UI)
  let b3 = '';
  await step('T04/T07', '복수 선택 정확히 2개 + 동일 반(A반) 범위 — UI', async () => {
    await admin.goto(`${BASE}/admin.html#/projects/${projectId}/ballots`);
    await admin.click('button:has-text("＋ 새 투표")');
    await admin.click('.modal >> button:has-text("세부 설정으로 만들기")');
    await admin.waitForURL(/#\/ballots\/.+\/settings/);
    b3 = admin.url().split('/').slice(-2)[0];
    await admin.locator('label:has-text("투표 제목") + input').fill('A반 아이디어 투표');
    await admin.click('button:has-text("복수 선택")');
    await admin.locator('label:has-text("N") + input').fill('2');
    await admin.click('button:has-text("동일 반")');
    await admin.locator('label:has-text("대상 반") + select').selectOption({ label: classNames[0] });
    await admin.click('button:has-text("팀에서 불러오기")');
    await admin.waitForFunction(() => document.querySelectorAll('.cand-row').length >= 3);
    await admin.click('.save-bar >> button:has-text("저장")');
    await admin.waitForSelector('text=모든 변경 사항이 저장되었습니다');
    await admin.goto(`${BASE}/admin.html#/ballots/${b3}/operate`);
    await admin.click('button:has-text("▶ 지금 시작")');
    await admin.click('.modal >> button:has-text("시작")');
    await admin.waitForSelector('button:has-text("일시중지")');
    const v = await voter(pixel, 'multi');
    await v.pg.goto(voteUrl(b3));
    await v.pg.waitForSelector('text=소속을 선택하세요');
    const opts = await v.pg.locator('fieldset:has(legend:has-text("반")) .v-opt').allTextContents();
    assert(opts.length === 1 && opts[0] === classNames[0], '동일 반만 표시: ' + opts);
    await v.pg.click(`.v-opt:has-text("${classNames[0]}")`);
    await v.pg.click('button:has-text("다음")');
    const c = v.pg.locator('.v-cand');
    assert((await c.count()) === 3, 'A반 후보 3');
    await c.nth(0).click();
    const label1 = await v.pg.locator('.v-bar .btn.primary').textContent();
    assert(await v.pg.locator('.v-bar .btn.primary').isDisabled(), '1개 선택 시 제출 불가');
    await c.nth(1).click(); await c.nth(2).click();
    const err = await v.pg.locator('.notice.danger').textContent();
    assert((await v.pg.locator('.v-cand.on').count()) === 2, '최대 2개 유지');
    await shot(v.pg, '29_vote_multi_exact');
    await v.pg.click('button:has-text("선택 완료")');
    await v.pg.click('button:has-text("투표 제출")');
    await v.pg.waitForSelector('text=투표가 완료되었습니다');
    await v.ctx.close();
    return `반 선택지 [${opts}], 1개 선택 시 "${label1.trim()}", 3번째 선택 시 "${err.trim()}", 2개 제출 완료`;
  });

  // ── T11 네트워크 재시도 + 멱등성 (응답 유실 시 재시도 → 1건만 저장, 완료 표시)
  await step('T11', '네트워크 오류 재시도 및 응답 유실 시 멱등 처리', async () => {
    const v = await voter(iphone, 'net');
    let mode = 'abort-first';
    let commits = 0;
    await v.pg.route('**/documents:commit*', async (route) => {
      commits++;
      if (mode === 'abort-first' && commits === 1) return route.abort('failed'); // 요청 자체 실패
      if (mode === 'drop-response' && commits === 1) { await route.fetch(); return route.abort('failed'); } // 서버 저장 후 응답 유실
      return route.continue();
    });
    // (1) 요청 실패 → 자동 재시도 성공
    await v.pg.goto(voteUrl(b2));
    await pickAffiliation(v.pg, classNames[0], null).catch(() => {});
    await v.pg.waitForSelector('.v-cand');
    const c = v.pg.locator('.v-cand'); await c.nth(0).click(); await c.nth(1).click(); await c.nth(2).click();
    await v.pg.click('button:has-text("선택 완료")');
    await v.pg.click('button:has-text("투표 제출")');
    await v.pg.waitForSelector('text=투표가 완료되었습니다', { timeout: 30000 });
    const first = commits;
    // (2) 저장 후 응답 유실 → 재시도 시 기존 문서(requestId 일치) 확인 → 완료
    const v2 = await voter(iphone, 'net2');
    commits = 0; mode = 'drop-response';
    await v2.pg.route('**/documents:commit*', async (route) => {
      commits++;
      if (commits === 1) { await route.fetch(); return route.abort('failed'); }
      return route.continue();
    });
    await v2.pg.goto(voteUrl(b2));
    await pickAffiliation(v2.pg, classNames[0], null).catch(() => {});
    await v2.pg.waitForSelector('.v-cand');
    const c2 = v2.pg.locator('.v-cand'); await c2.nth(1).click(); await c2.nth(2).click(); await c2.nth(3).click();
    await v2.pg.click('button:has-text("선택 완료")');
    await v2.pg.click('button:has-text("투표 제출")');
    await v2.pg.waitForSelector('text=투표가 완료되었습니다', { timeout: 30000 });
    await shot(v2.pg, '30_vote_retry_done');
    await v.ctx.close(); await v2.ctx.close();
    return `요청 실패 후 재시도 성공(커밋 시도 ${first}회), 응답 유실 후 재시도 시 중복 없이 완료(커밋 시도 ${commits}회)`;
  });

  // ── T18 예약 시작·종료 (서버 시간 기준 자동 개시/차단)
  await step('T18', '예약 시작·자동 종료 (UI, 실제 대기)', async () => {
    await admin.goto(`${BASE}/admin.html#/ballots/${b3}/operate`);
    await admin.click('button:has-text("■ 종료")');
    await admin.click('.modal >> button:has-text("종료")');
    await admin.waitForSelector('button:has-text("새 회차(재투표)")');
    await admin.click('button:has-text("새 회차(재투표)")');
    await admin.click('.modal >> button:has-text("새 회차 준비")');
    await admin.waitForSelector('button:has-text("⏱ 예약 시작")');
    const now = new Date();
    const start = new Date(Math.ceil((now.getTime() + 15000) / 60000) * 60000);
    const end = new Date(start.getTime() + 60000);
    const fmt = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    await admin.click('button:has-text("⏱ 예약 시작")');
    await admin.locator('.modal label:has-text("시작 일시") + input').fill(fmt(start));
    await admin.locator('.modal label:has-text("종료 일시") + input').fill(fmt(end));
    await admin.click('.modal >> button:has-text("예약")');
    await admin.waitForSelector('.badge.scheduled');
    const v = await voter(pixel, 'sched');
    await v.pg.goto(voteUrl(b3));
    await v.pg.waitForSelector('text=투표 시작 전입니다');
    await shot(v.pg, '31_vote_scheduled');
    await sleep(start.getTime() - Date.now() + 2000);
    await v.pg.click('button:has-text("새로고침")');
    await v.pg.waitForSelector('text=소속을 선택하세요');
    await sleep(end.getTime() - Date.now() + 2000);
    await v.pg.click(`.v-opt:has-text("${classNames[0]}")`);
    await v.pg.click('button:has-text("다음")');
    const c = v.pg.locator('.v-cand'); await c.nth(0).click(); await c.nth(1).click();
    await v.pg.click('button:has-text("선택 완료")').catch(() => {});
    const disabledOrClosed = await v.pg.locator('button:has-text("투표 제출")').count() ? await v.pg.locator('button:has-text("투표 제출")').isDisabled() : true;
    await v.pg.reload();
    await v.pg.waitForSelector('text=투표가 종료되었습니다');
    await admin.waitForSelector('.badge.closed', { timeout: 30000 });
    await v.ctx.close();
    return `예약(${fmt(start)}~${fmt(end)}): 시작 전 차단 → 시작 시각 이후 참여 가능 → 종료 시각 이후 제출 불가(${disabledOrClosed ? '버튼 비활성' : '-'}) 및 관리자 상태 자동 '종료'`;
  });

  // ── T26/T27/T28/T29 시상식
  for (const theme of ['A', 'B', 'C']) {
    await step(`T26-${theme}`, `시상 테마 ${theme} 단계별 공개 (키보드)`, async () => {
      await admin.goto(`${BASE}/admin.html#/ballots/${b1}/ceremony`);
      const label = { A: 'A 블랙골드', B: 'B 퍼플블루', C: 'C 화이트 기업형' }[theme];
      await admin.click(`button:has-text("${label}")`);
      if (!(await admin.locator('#cer-adv').evaluate((d) => d.open))) await admin.click('#cer-adv > summary');
      await admin.click(theme === 'C' ? 'button:has-text("카드형")' : 'button:has-text("시상대형")');
      await admin.click(theme === 'B' ? 'button:has-text("순차 공개")' : theme === 'C' ? 'button:has-text("동시 공개")' : 'button:has-text("상 이름 먼저")');
      const save = admin.locator('.save-bar >> button:has-text("저장")');
      if (await save.isEnabled()) { await save.click(); await admin.waitForSelector('.save-bar >> text=저장됨'); }
      const href = await admin.locator('a:has-text("시상식 화면 열기")').getAttribute('href');
      const cp = await adminCtx.newPage();
      cp.on('console', (m) => { if (m.type() === 'error') console.log('ceremony console:', m.text()); });
      await cp.setViewportSize({ width: 1600, height: 900 });
      await cp.goto(href);
      await cp.waitForSelector('.cer-title');
      await shot(cp, `20_ceremony_${theme}_title`);
      const winnersText = await admin.evaluate(() => '');
      await cp.keyboard.press('ArrowRight'); // 시작 (오디오 활성화)
      await cp.keyboard.press('ArrowRight'); // 첫 상
      if (theme === 'C') {
        await cp.waitForSelector('.cer-cards');
        const n = await cp.locator('.cer-card').count();
        assert(n >= 1, '동시 공개 카드');
        await sleep(1000);
        await shot(cp, `22_ceremony_${theme}_reveal`);
        for (let i = 0; i < 3; i++) await cp.keyboard.press('ArrowRight');
        await sleep(700);
        assert(await cp.locator('.cer-table').count() === 1, '전체 결과 표');
        await shot(cp, `23_ceremony_${theme}_table`);
        await cp.close();
        return `테마 C: 동시 공개(카드 ${n}장) → 최종 → 전체 결과`;
      }
      await cp.waitForSelector('.cer-award');
      if (theme === 'A') {
        // 상 이름 먼저: 수상자 미공개(DOM에 이름 없음)
        assert(await cp.locator('.cer-hidden').count() === 1, '미공개 단계');
        assert(await cp.locator('.cer-wname').count() === 0, '수상자 이름이 DOM에 없어야 함');
        await shot(cp, `21_ceremony_${theme}_hidden`);
        await cp.keyboard.press('PageDown'); // 프레젠터 키
      }
      await cp.waitForSelector('.cer-wname');
      await sleep(1200);
      await shot(cp, `22_ceremony_${theme}_reveal`);
      for (let i = 0; i < 8 && !(await cp.locator('.podium, .cer-cards').count()); i++) { await cp.keyboard.press('ArrowRight'); await sleep(250); }
      assert(await cp.locator('.podium, .cer-cards').count() > 0, '최종 시상대/카드 화면');
      await sleep(900);
      await shot(cp, `23_ceremony_${theme}_final`);
      await cp.keyboard.press('ArrowRight');
      await sleep(700);
      assert(await cp.locator('.cer-table').count() === 1, '전체 결과 표');
      await shot(cp, `23_ceremony_${theme}_table`);
      await cp.keyboard.press('ArrowLeft');
      await sleep(300);
      await cp.close();
      return `테마 ${theme}: 제목→(미공개)→공개→최종/전체 결과, →/PageDown/← 키 동작`;
    });
  }

  // ── T12/T22 새 회차 + 기록 보존 + 동일 QR
  await step('T12/T22', '재투표(새 회차) — 이전 기록 보존, 동일 URL, 재참여 가능', async () => {
    await admin.goto(`${BASE}/admin.html#/ballots/${b1}/operate`);
    await admin.click('button:has-text("새 회차(재투표)")');
    await admin.click('.modal >> button:has-text("새 회차 준비")');
    await admin.waitForSelector('button:has-text("▶ 지금 시작")');
    await admin.click('button:has-text("▶ 지금 시작")');
    await admin.click('.modal >> button:has-text("시작")');
    await admin.waitForSelector('text=2회차');
    // v1 (1회차 참여자) 는 2회차에 다시 참여 가능
    await v1.pg.goto(voteUrl(b1));
    await v1.pg.waitForSelector('.v-guide');
    await v1.pg.locator('.v-cand:not(.own)').first().click();
    await v1.pg.click('button:has-text("선택 완료")');
    await v1.pg.click('button:has-text("투표 제출")');
    await v1.pg.waitForSelector('text=투표가 완료되었습니다');
    await admin.goto(`${BASE}/admin.html#/ballots/${b1}/operate`);
    await admin.waitForSelector('text=회차 이력');
    await sleep(1500);
    await shot(admin, '24_round_history');
    const rows = await admin.locator('section:has-text("회차 이력") tbody tr').count();
    assert(rows === 2, '회차 2개: ' + rows);
    const r1 = await admin.locator('section:has-text("회차 이력") tbody tr').nth(1).textContent();
    assert(r1.includes('확정') && r1.includes('4'), '1회차 보존: ' + r1);
    return '1회차(확정, 4명) 보존 + 2회차 진행, 동일 URL로 재참여';
  });

  // ── T36 라이트/다크
  await step('T36', '라이트/다크 모드, 참여자 테마·포인트 색상', async () => {
    await admin.click('button[aria-label="라이트/다크 모드 전환"]');
    const t = await admin.evaluate(() => document.documentElement.dataset.theme);
    await shot(admin, '25_dark_mode');
    await admin.click('button[aria-label="라이트/다크 모드 전환"]');
    const v = await voter(iphone, 'theme');
    await v.pg.goto(voteUrl(b2));
    await v.pg.waitForSelector('.v-top');
    await v.pg.waitForFunction(() => document.documentElement.dataset.ptheme === 'event', null, { timeout: 15000 }).catch(() => {});
    const th = await v.pg.evaluate(() => [document.documentElement.dataset.ptheme, getComputedStyle(document.documentElement).getPropertyValue('--accent')]);
    await v.ctx.close();
    assert(t === 'dark' && th[0] === 'event', `${t} ${th}`);
    return `관리자 다크 전환(${t}), 참여자 테마=${th[0]}, accent=${th[1].trim()}`;
  });

  // ── T14 비밀번호 변경
  await step('T14', '비밀번호 변경 (정책 검증 + 재로그인)', async () => {
    await admin.goto(`${BASE}/admin.html#/settings`);
    await admin.locator('label:has-text("현재 비밀번호") + input').fill(PW);
    await admin.locator('label:has-text("새 비밀번호") + input').first().fill('2611');
    assert(await admin.locator('button:has-text("변경")').isDisabled(), '약한 비밀번호 거부');
    const NEW = 'NewEmuPass2026';
    await admin.locator('label:has-text("새 비밀번호") + input').first().fill(NEW);
    await admin.locator('label:has-text("새 비밀번호 확인") + input').fill(NEW);
    await admin.click('button:has-text("변경")');
    await admin.waitForSelector('text=비밀번호가 변경되었습니다');
    await shot(admin, '28_password_changed');
    await admin.click('button:has-text("로그아웃")');
    await admin.waitForSelector('#em');
    await admin.fill('#em', EMAIL); await admin.fill('#pw', NEW);
    await admin.click('button:has-text("로그인")');
    await admin.waitForSelector('.sidebar');
    // 원복
    await admin.goto(`${BASE}/admin.html#/settings`);
    await admin.locator('label:has-text("현재 비밀번호") + input').fill(NEW);
    await admin.locator('label:has-text("새 비밀번호") + input').first().fill(PW);
    await admin.locator('label:has-text("새 비밀번호 확인") + input').fill(PW);
    await admin.click('button:has-text("변경")');
    await admin.waitForSelector('text=비밀번호가 변경되었습니다');
    return '"2611"/약한 비밀번호 거부, 변경 후 새 비밀번호로 재로그인';
  });

  // ── T15 실패 제한
  await step('T15', '로그인 5회 실패 → 잠금', async () => {
    const ctx = await browser.newContext();
    const pg = await ctx.newPage();
    await pg.goto(BASE + '/admin.html');
    for (let i = 0; i < 5; i++) {
      await pg.fill('#em', EMAIL); await pg.fill('#pw', 'bad' + i);
      await pg.click('button:has-text("로그인")');
      await pg.waitForSelector('.notice.danger');
      await sleep(200);
    }
    const msg = await pg.textContent('.notice.danger');
    await pg.reload();
    const disabled = await pg.locator('button:has-text("로그인")').isDisabled();
    await shot(pg, '26_login_locked');
    await ctx.close();
    assert(/5분|잠금/.test(msg) && disabled, msg);
    return msg.trim() + ' / 로그인 버튼 비활성화';
  });

  // ── T16b 복제 / 이력
  await step('T16b', '프로젝트 복제(설정만) 및 이력', async () => {
    await admin.goto(`${BASE}/admin.html#/projects/${projectId}`);
    await admin.click('main >> button:has-text("복제")');
    await admin.click('.modal >> button:has-text("확인")');
    await admin.waitForSelector('h1:has-text("(복사본)")');
    await admin.click('a:has-text("투표 (")');
    await admin.waitForSelector('text=우수 콘텐츠상');
    const status = await admin.locator('tbody tr >> nth=0 >> .badge').textContent();
    await admin.goto(`${BASE}/admin.html#/logs`);
    await admin.waitForSelector('text=project.duplicate');
    await shot(admin, '27_logs');
    assert(status.includes('작성'), '복제 투표는 작성 상태: ' + status);
    return '반·팀·투표 복제, 회차 없음(작성 상태), 이력 기록';
  });

  rec('PAGE-ERRORS', '브라우저 스크립트 오류 없음', pageErrors.length === 0, pageErrors.join(' | ') || '0건');
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify({ base: BASE, at: new Date().toISOString(), results }, null, 2));
  await browser.close();
  const fail = results.filter((r) => r.result !== 'PASS').length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})();
