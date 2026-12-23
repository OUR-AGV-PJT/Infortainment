// 서버 함수가 없는 프로젝트의 가입 흐름 (Auth·Firestore 에뮬레이터 필요, 함수 호출은 끊어 둠)
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { createPinia, setActivePinia } from 'pinia';
import { createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import { deleteApp } from 'firebase/app';
import { doc, getDoc, terminate } from 'firebase/firestore';
import { resolveWebConfig } from '../../scripts/web-config.mjs';
// 규칙을 바꿔 가며 시험하므로 다른 시험과 프로젝트를 나눔
const projectId = 'demo-signup',
  password = 'Test-only-123!',
  realFetch = globalThis.fetch;
let rules, api, session, getFirebase;
const address = () => `signup-${crypto.randomUUID()}@example.test`;
async function useRules(source) {
  const env = await initializeTestEnvironment({
    projectId,
    firestore: { host: '127.0.0.1', port: 8080, rules: source },
  });
  await env.cleanup();
}
async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`시간 초과: ${check}`);
}
const saved = async (uid) =>
  (await getDoc(doc(api.db, 'users', uid))).data();
before(async () => {
  globalThis.fetch = async (url, options) => {
    if (url === '/api/app-config') {
      const config = await resolveWebConfig({ DRIVE_LOG_EMULATORS: '1' });
      config.firebaseConfig.projectId = projectId;
      return Response.json(config);
    }
    if (String(url).includes(':5001/')) throw new TypeError('Failed to fetch');
    return realFetch(url, options);
  };
  rules = await readFile('firestore.rules', 'utf8');
  await useRules(rules);
  setActivePinia(createPinia());
  ({ getFirebase } = await import('../../web/src/services/firebase.js'));
  const { useSession } = await import('../../web/src/stores/session.js');
  api = await getFirebase();
  session = useSession();
  await session.init();
  await until(() => session.ready);
});
beforeEach(async () => {
  await session.guest();
  await until(() => session.profile?.role === 'default');
});
after(async () => {
  await useRules(rules);
  await signOut(api.auth);
  await terminate(api.db);
  await deleteApp(api.app);
  globalThis.fetch = realFetch;
});
test('sign-up creates the profile once and keeps the nickname', async () => {
  const email = address();
  await session.register(email, password, ' 새 회원 ');
  await until(() => session.member);
  assert.equal(session.error, '');
  assert.equal(session.profile.nickname, '새 회원');
  assert.equal(session.profile.role, 'user');
  assert.equal(session.profile.email, email);
  await until(() => session.profiles.some((p) => p.uid === session.user.uid));
  await session.saveProfile({ nickname: '바꾼 이름' });
  await until(() => session.profile.nickname === '바꾼 이름');
  await assert.rejects(
    session.saveProfile({ nickname: 'x', backgroundURL: 'https://x.test' }),
    /서버 함수가 없어/,
  );
  await session.guest();
  await assert.rejects(session.register(email, password, '또 가입'), {
    code: 'auth/email-already-in-use',
  });
  await session.login(email, password);
  await until(() => session.member);
  assert.equal(session.profile.nickname, '바꾼 이름');
});
test('login completes a half-finished sign-up', async () => {
  // 앱 바깥에서 계정만 만든 상태: 첫 로그인에서 회원 문서가 생겨야 함
  const email = address();
  await useRules(rules.replaceAll('allow create', 'allow get'));
  await createUserWithEmailAndPassword(api.auth, email, password);
  const { uid } = api.auth.currentUser;
  await until(() => session.error);
  assert.match(session.error, /Firestore 규칙/);
  assert.equal(await saved(uid), undefined);
  await useRules(rules);
  await session.guest();
  await session.login(email, password);
  await until(() => session.member);
  assert.equal(session.error, '');
  assert.equal(session.profile.nickname, email.split('@')[0].slice(0, 30));
});
test('unpublished rules cancel the sign-up and leave no account', async () => {
  const email = address();
  await useRules(rules.replaceAll('allow create', 'allow get'));
  const seen = [];
  const { watch } = await import('vue');
  const stop = watch(() => session.ready, (value) => seen.push(value));
  await assert.rejects(session.register(email, password, '새 회원'), {
    message:
      '가입을 취소했습니다. 회원 정보를 저장할 권한이 없습니다. 관리자가 Firestore 규칙을 게시해야 이용할 수 있습니다.',
  });
  stop();
  assert.deepEqual(seen, [], '가입 화면이 도중에 사라지면 안내를 볼 수 없음');
  assert.equal(session.error, '');
  assert.equal(api.auth.currentUser.isAnonymous, true);
  await useRules(rules);
  await session.register(email, password, '다시 가입');
  await until(() => session.member);
  assert.equal(session.profile.nickname, '다시 가입');
});
test('rejected nickname never creates an account', async () => {
  const before = api.auth.currentUser.uid;
  await assert.rejects(session.register(address(), password, ' '), /닉네임/);
  assert.equal(api.auth.currentUser.uid, before);
});
