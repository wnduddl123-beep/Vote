// 관리자/발표 화면용 Firebase (실시간 리스너 + 인증)
import { initializeApp, getApps } from 'firebase/app';
import { initializeFirestore, connectFirestoreEmulator, memoryLocalCache } from 'firebase/firestore';
import { initializeAuth, browserLocalPersistence, browserSessionPersistence, connectAuthEmulator } from 'firebase/auth';
import { firebaseConfig, USE_EMULATOR, EMU_HOST } from './config';

export const app = getApps()[0] || initializeApp(firebaseConfig);
export const db = initializeFirestore(app, { localCache: memoryLocalCache(), ignoreUndefinedProperties: true });
// 세션 저장(탭 공유) — 브라우저를 닫으면 로그아웃. 발표 화면 새 창도 같은 브라우저 저장소 사용.
export const auth = initializeAuth(app, { persistence: [browserLocalPersistence, browserSessionPersistence] });
if (USE_EMULATOR) {
  connectFirestoreEmulator(db, EMU_HOST, 8080);
  connectAuthEmulator(auth, `http://${EMU_HOST}:9099`, { disableWarnings: true });
}
