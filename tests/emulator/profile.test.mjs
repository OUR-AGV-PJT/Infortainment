// 회원 문서 규칙 (Firestore 에뮬레이터만 필요)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { profileDocuments } from '../../web/src/services/profile.js';
let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-profile-rules',
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: await readFile('firestore.rules', 'utf8'),
    },
  });
});
after(() => env?.cleanup());
const as = (uid, provider = 'password') =>
  env
    .authenticatedContext(uid, {
      email: `${uid}@example.test`,
      firebase: { sign_in_provider: provider },
    })
    .firestore();
const newUid = () => `u${crypto.randomUUID()}`;
function create(db, uid, user = {}, open = {}) {
  const rows = profileDocuments({
    account: { uid, email: `${uid}@example.test` },
    nickname: '새 회원',
    createdAt: serverTimestamp(),
  });
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid), { ...rows.user, ...user });
  batch.set(doc(db, 'public_profiles', uid), { ...rows.publicProfile, ...open });
  return batch.commit();
}
function rename(db, uid, nickname, user = {}, open = {}) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), {
    nickname,
    updatedAt: serverTimestamp(),
    ...user,
  });
  batch.set(doc(db, 'public_profiles', uid), {
    uid,
    nickname,
    photoURL: '',
    ...open,
  });
  return batch.commit();
}
test('a member creates only their own user profile', async () => {
  const uid = newUid(),
    other = newUid();
  await assertSucceeds(create(as(uid), uid));
  assert.equal((await getDoc(doc(as(uid), 'users', uid))).data().role, 'user');
  await assertSucceeds(create(as(other, 'google.com'), other));
  await assertFails(create(as(uid), newUid()));
  await assertFails(rename(as(other), uid, '남의 이름'));
  await assertFails(create(env.unauthenticatedContext().firestore(), newUid()));
  const guest = newUid();
  await assertFails(create(as(guest, 'anonymous'), guest));
});
test('forged fields are refused at sign-up', async () => {
  const uid = newUid(),
    db = as(uid);
  for (const user of [
    { role: 'admin' },
    { role: 'default' },
    { extra: 1 },
    { promotedBy: 'x' },
    { uid: 'x' },
    { email: 'someone@example.test' },
    { photoURL: 'https://evil.test/x' },
    { backgroundURL: 'https://evil.test/x' },
    { createdAt: new Date(0) },
  ])
    await assertFails(create(db, uid, user));
  for (const nickname of ['', '가'.repeat(31), ' 공백 ', 5])
    await assertFails(create(db, uid, { nickname }, { nickname }));
  for (const open of [{ extra: 1 }, { nickname: '다른 이름' }, { uid: 'x' }, { photoURL: 'x' }])
    await assertFails(create(db, uid, {}, open));
  const { createdAt, ...missing } = profileDocuments({
    account: { uid, email: `${uid}@example.test` },
    nickname: '새 회원',
    createdAt: serverTimestamp(),
  }).user;
  await assertFails(setDoc(doc(db, 'users', uid), missing));
  await assertFails(setDoc(doc(db, 'users', uid), { ...missing, createdAt }));
  await assertFails(
    setDoc(doc(db, 'public_profiles', uid), { uid, nickname: 'x', photoURL: '' }),
  );
  await assertSucceeds(create(db, uid));
});
test('a member changes only the nickname, never the role', async () => {
  const uid = newUid(),
    db = as(uid);
  await create(db, uid);
  await assertSucceeds(rename(db, uid, '바꾼 이름'));
  assert.equal(
    (await getDoc(doc(db, 'public_profiles', uid))).data().nickname,
    '바꾼 이름',
  );
  for (const user of [
    { role: 'admin' },
    { email: 'x@example.test' },
    { uid: 'x' },
    { photoURL: 'x' },
    { backgroundURL: 'x' },
    { createdAt: serverTimestamp() },
    { promotedBy: uid },
    { updatedAt: new Date(0) },
  ])
    await assertFails(rename(db, uid, '이름', user));
  await assertFails(rename(db, uid, '가'.repeat(31)));
  await assertFails(rename(db, uid, '이름', {}, { photoURL: 'x' }));
  await assertFails(updateDoc(doc(db, 'users', uid), { role: 'admin' }));
  await assertFails(create(db, uid, { role: 'admin' }));
  await assertFails(deleteDoc(doc(db, 'users', uid)));
  await assertFails(deleteDoc(doc(db, 'public_profiles', uid)));
});
test('an admin keeps the role when renaming and cannot edit others', async () => {
  const uid = newUid(),
    other = newUid();
  await create(as(other), other);
  await env.withSecurityRulesDisabled((context) =>
    // 직접 등록한 관리자 문서에는 사진 항목이 없을 수 있음
    setDoc(doc(context.firestore(), 'users', uid), { role: 'admin' }),
  );
  await assertSucceeds(rename(as(uid), uid, '관리자'));
  assert.equal((await getDoc(doc(as(uid), 'users', uid))).data().role, 'admin');
  await assertFails(rename(as(uid), other, '남의 이름'));
  await assertFails(updateDoc(doc(as(uid), 'users', other), { role: 'admin' }));
});
