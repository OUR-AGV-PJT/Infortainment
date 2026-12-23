import test from 'node:test';
import assert from 'node:assert/strict';
import { functionMissing, profileDocuments } from '../web/src/services/profile.js';
import { createHandlers } from '../functions/api.js';
const error = (code, message) => Object.assign(new Error(message), { code });
test('fallback runs only when the function is missing or unreachable', () => {
  for (const [code, message] of [
    ['functions/internal', 'internal [0]'],
    ['functions/not-found', 'not-found [404]'],
    ['functions/unavailable', 'unavailable [503]'],
    ['functions/deadline-exceeded', 'deadline-exceeded'],
  ])
    assert.equal(functionMissing(error(code, message)), true, code);
  for (const [code, message] of [
    ['functions/invalid-argument', '닉네임은 1~30자로 입력해 주세요. [400]'],
    ['functions/permission-denied', '권한 없음 [403]'],
    ['functions/unauthenticated', '로그인 [401]'],
    ['functions/internal', 'INTERNAL [500]'],
    ['permission-denied', 'internal [0]'],
  ])
    assert.equal(functionMissing(error(code, message)), false, message);
});
test('client profile documents match what ensureProfile writes', async () => {
  const account = { uid: 'u1', email: 'New@Example.test', displayName: '구글 이름' };
  for (const nickname of ['새 회원', undefined]) {
    const written = {};
    const handlers = createHandlers({
      auth: { getUser: async () => account },
      serverTimestamp: () => 'now',
      db: {
        doc: (path) => path,
        runTransaction: (fn) =>
          fn({
            get: async () => ({ exists: false }),
            set: (path, data) => (written[path] = data),
          }),
      },
    });
    await handlers.ensureProfile({
      auth: { uid: 'u1', token: { firebase: { sign_in_provider: 'password' } } },
      data: { nickname },
    });
    const rows = profileDocuments({ account, nickname, createdAt: 'now' });
    assert.deepEqual(rows.user, written['users/u1']);
    assert.deepEqual(rows.publicProfile, written['public_profiles/u1']);
  }
});
test('retry without a stored name uses the address and stays within 30 letters', () => {
  const make = (account) =>
    profileDocuments({ account: { uid: 'u', ...account } }).user.nickname;
  assert.equal(make({ email: 'abc@example.test', displayName: null }), 'abc');
  assert.equal(make({ email: `${'a'.repeat(40)}@example.test` }).length, 30);
  assert.throws(() =>
    profileDocuments({ account: { uid: 'u', email: 'a@b.cc' }, nickname: ' ' }),
  );
});
