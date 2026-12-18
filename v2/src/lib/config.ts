// Firebase Web 설정 — 공개 식별자이며 비밀이 아님 (권한은 Security Rules로 강제)
const env = import.meta.env;
export const USE_EMULATOR = env.VITE_USE_EMULATOR === '1';
export const firebaseConfig = {
  apiKey: env.VITE_FB_API_KEY || 'demo-api-key',
  authDomain: env.VITE_FB_AUTH_DOMAIN || 'demo-vote-v2.firebaseapp.com',
  projectId: env.VITE_FB_PROJECT_ID || 'demo-vote-v2',
  appId: env.VITE_FB_APP_ID || 'demo-app',
};
export const EMU_HOST = env.VITE_EMULATOR_HOST || location.hostname || '127.0.0.1';
export const APP_VERSION = '2.0.0';
