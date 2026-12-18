// 관리자 계정 생성/등록 (에뮬레이터 또는 실제 프로젝트)
// 사용: ADMIN_EMAIL=... ADMIN_PASSWORD=... GCLOUD_PROJECT=<id> node scripts/create-admin.mjs
// 에뮬레이터: FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 추가
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const projectId = process.env.GCLOUD_PROJECT || 'demo-vote-v2';
const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;
if (!email || !password) { console.error('ADMIN_EMAIL / ADMIN_PASSWORD 환경변수가 필요합니다.'); process.exit(1); }
const emu = !!process.env.FIRESTORE_EMULATOR_HOST;
initializeApp(emu ? { projectId } : { projectId, credential: applicationDefault() });
const auth = getAuth();
let user;
try { user = await auth.getUserByEmail(email); await auth.updateUser(user.uid, { password }); }
catch { user = await auth.createUser({ email, password, emailVerified: true }); }
await getFirestore().doc(`admins/${user.uid}`).set({ email, createdAt: FieldValue.serverTimestamp() });
await getFirestore().doc('settings/app').set({ idleMinutes: 30 }, { merge: true });
console.log(`관리자 등록 완료: uid=${user.uid}`);
process.exit(0);
