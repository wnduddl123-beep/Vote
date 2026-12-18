// 참여자용 Firebase Lite (REST 기반, 인증 없음, 큐잉/캐시 없음 → 서버 응답 기준 명확)
import { initializeApp, getApps } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore/lite';
import { firebaseConfig, USE_EMULATOR, EMU_HOST } from './config';

export const app = getApps()[0] || initializeApp(firebaseConfig);
export const db = getFirestore(app);
if (USE_EMULATOR) connectFirestoreEmulator(db, EMU_HOST, 8080);
