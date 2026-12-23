// 차량 기록 규칙 (Firestore 에뮬레이터만 필요)
import test, { before, after } from 'node:test';
import { readFile } from 'node:fs/promises';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
let env, user, admin, guest, nobody;
const paths = ['vehicleLogs/a', 'vehicleRuns/r', 'vehicleRuns/r/samples/s'];
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-vehicle-log-rules',
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: await readFile('firestore.rules', 'utf8'),
    },
  });
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users/user'), { role: 'user' });
    await setDoc(doc(db, 'users/admin'), { role: 'admin' });
    for (const path of paths)
      await setDoc(doc(db, path), { time: 1, start: 1, run: 'r' });
  });
  const as = (uid, provider) =>
    env
      .authenticatedContext(uid, { firebase: { sign_in_provider: provider } })
      .firestore();
  user = as('user', 'password');
  admin = as('admin', 'password');
  guest = as('guest', 'anonymous');
  nobody = env.unauthenticatedContext().firestore();
});
after(() => env?.cleanup());
const reads = (db) => [
  ...paths.map((path) => getDoc(doc(db, path))),
  getDocs(query(collection(db, 'vehicleLogs'), orderBy('time', 'desc'), limit(50))),
  getDocs(query(collection(db, 'vehicleLogs'), where('run', '==', 'r'), limit(200))),
  getDocs(query(collection(db, 'vehicleRuns'), orderBy('start', 'desc'), limit(20))),
  getDocs(query(collection(db, 'vehicleRuns', 'r', 'samples'), limit(120))),
];
test('members read vehicle logs', async () => {
  for (const db of [user, admin])
    for (const read of reads(db)) await assertSucceeds(read);
});
test('anonymous and signed-out visitors cannot read vehicle logs', async () => {
  for (const db of [guest, nobody])
    for (const read of reads(db)) await assertFails(read);
});
test('nobody writes vehicle logs from the web, not even an admin', async () => {
  for (const db of [user, admin, guest, nobody])
    for (const path of paths) {
      await assertFails(setDoc(doc(db, `${path}2`), { time: 2 }));
      await assertFails(updateDoc(doc(db, path), { time: 2 }));
      await assertFails(deleteDoc(doc(db, path)));
    }
});
