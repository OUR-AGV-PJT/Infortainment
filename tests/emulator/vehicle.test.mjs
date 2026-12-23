// 차량 명령·센서 규칙 (Firestore 에뮬레이터만 필요)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { readFile } from 'node:fs/promises';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  getDocFromServer,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { commandDocument } from '../../web/src/services/vehicle.js';
let env, user, admin, guest, nobody;
const id = () => `rule-${crypto.randomUUID()}`;
const row = (uid, text, extra = {}) => ({
  ...commandDocument({ text, uid, createdAt: serverTimestamp() }),
  ...extra,
});
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-vehicle-rules',
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: await readFile('firestore.rules', 'utf8'),
    },
  });
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users/user'), { role: 'user' });
    await setDoc(doc(context.firestore(), 'users/admin'), { role: 'admin' });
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
const create = (db, data) =>
  runTransaction(db, async (t) => t.set(doc(db, 'commandTable', id()), data));
test('only admins can move the vehicle, every member can stop it', async () => {
  await assertSucceeds(create(admin, row('admin', '초록색 칸에 주차해')));
  await assertSucceeds(
    create(admin, row('admin', '출발', { cmd_string: 'mic' })),
  );
  await assertSucceeds(create(admin, row('admin', '정지')));
  await assertSucceeds(create(user, row('user', '정지')));
  await assertFails(create(user, row('user', '초록색 칸에 주차해')));
  await assertFails(
    create(user, row('user', '정지', { arg_string: '초록색 칸에 주차해' })),
  );
  await assertFails(create(guest, row('guest', '정지')));
  await assertFails(create(nobody, row('x', '정지')));
});
test('command fields cannot be forged', async () => {
  for (const extra of [
    { ownerUid: 'user' },
    { is_finish: 0 },
    { source: 'qt' },
    { status: 'done' },
    { createdAt: new Date(Date.now() + 60000) },
    { arg_string: '가'.repeat(201) },
    { arg_string: 5 },
    { extra: 1 },
    { cmd_string: 'go' },
  ])
    await assertFails(create(admin, row('admin', '출발', extra)));
});
test('results and sensor rows are written only by the vehicle', async () => {
  const name = id();
  await assertSucceeds(
    setDoc(doc(admin, 'commandTable', name), row('admin', '출발')),
  );
  await assertFails(
    updateDoc(doc(admin, 'commandTable', name), { is_finish: 0 }),
  );
  await assertFails(deleteDoc(doc(admin, 'commandTable', name)));
  await assertFails(setDoc(doc(admin, 'sensingTable', name), { state: 'IDLE' }));
});
test('command pressed while offline is not delivered after reconnecting', async () => {
  // 에뮬레이터 앞에 중계 서버를 두고 실제로 연결을 끊었다가 다시 엽니다.
  const sockets = new Set();
  const relay = net.createServer((client) => {
    const target = net.connect(8080, '127.0.0.1');
    for (const [from, to] of [
      [client, target],
      [target, client],
    ]) {
      sockets.add(from);
      from.pipe(to);
      from.on('error', () => to.destroy());
      from.on('close', () => to.destroy());
    }
  });
  const listen = (port) =>
    new Promise((resolve) => relay.listen(port, '127.0.0.1', resolve));
  await listen(0);
  const { port } = relay.address();
  const remote = await initializeTestEnvironment({
    projectId: 'demo-vehicle-rules',
    firestore: { host: '127.0.0.1', port },
  });
  try {
    const db = remote
      .authenticatedContext('admin', {
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    await assertSucceeds(create(db, row('admin', '출발')));
    const closed = new Promise((resolve) => relay.close(resolve));
    sockets.forEach((socket) => socket.destroy());
    await closed;
    const reference = doc(db, 'commandTable', id());
    await assert.rejects(
      runTransaction(
        db,
        async (t) => t.set(reference, row('admin', '출발')),
        { maxAttempts: 1 },
      ),
    );
    await listen(port);
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const saved = await getDocFromServer(
      doc(admin, 'commandTable', reference.id),
    );
    assert.equal(saved.exists(), false);
  } finally {
    await remote.cleanup();
    sockets.forEach((socket) => socket.destroy());
    relay.close();
  }
});
test('members read both tables, guests do not', async () => {
  for (const table of ['commandTable', 'sensingTable']) {
    const list = (db) =>
      getDocs(query(collection(db, table), orderBy('time', 'desc'), limit(15)));
    await assertSucceeds(list(user));
    await assertFails(list(guest));
    await assertFails(list(nobody));
  }
});
