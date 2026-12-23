import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { getFirebase, friendlyError } from '../services/firebase.js';
import { commandDocument } from '../services/vehicle.js';
import { useSession } from './session.js';

const FRESH_MS = 9000; // Pi는 값이 그대로여도 5초마다 올림
const HISTORY = 15;
const POINTS = 120;
export const useVehicle = defineStore('vehicle', () => {
  const session = useSession(),
    commands = ref([]),
    rows = ref([]),
    error = ref(''),
    sending = ref(false),
    now = ref(Date.now()),
    lastRowAt = ref(0),
    openedAt = ref(0),
    seen = ref({});
  let stops = [],
    timer,
    generation = 0,
    newest = null;
  const latest = computed(() => rows.value.at(-1) || null);
  // 화면을 연 뒤 새 값이 들어와야 연결로 봅니다 (전에 저장된 값을 현재 상태로 보여 주지 않기 위해).
  const link = computed(() => {
    if (lastRowAt.value && now.value - lastRowAt.value < FRESH_MS)
      return 'online';
    return now.value - openedAt.value < FRESH_MS ? 'checking' : 'offline';
  });
  async function open() {
    close();
    const version = ++generation;
    openedAt.value = now.value = Date.now();
    timer = setInterval(() => (now.value = Date.now()), 1000);
    try {
      const { db } = await getFirebase();
      if (version !== generation) return;
      const fail = (cause) => {
        error.value = friendlyError(cause);
      };
      stops = [
        onSnapshot(
          query(
            collection(db, 'commandTable'),
            orderBy('time', 'desc'),
            limit(HISTORY),
          ),
          (snapshot) => {
            const at = Date.now();
            commands.value = snapshot.docs.map((item) => {
              seen.value[item.id] ??= at;
              return { ...item.data(), id: item.id };
            });
          },
          fail,
        ),
        onSnapshot(
          query(
            collection(db, 'sensingTable'),
            orderBy('time', 'desc'),
            limit(POINTS),
          ),
          (snapshot) => {
            const first = snapshot.docs[0]?.id ?? '';
            // 같은 초에 두 번 올라온 문서까지 구분하도록 문서 ID로 비교
            if (newest !== null && first && first !== newest)
              lastRowAt.value = now.value = Date.now();
            newest = first;
            rows.value = snapshot.docs
              .map((item) => ({ ...item.data(), id: item.id }))
              .reverse();
          },
          fail,
        ),
      ];
    } catch (cause) {
      error.value = friendlyError(cause);
    }
  }
  function close() {
    generation++;
    stops.forEach((stop) => stop());
    stops = [];
    clearInterval(timer);
    newest = null;
    lastRowAt.value = 0;
    commands.value = [];
    rows.value = [];
    error.value = '';
  }
  async function send(text, input = 'text') {
    const data = commandDocument({
      text,
      input,
      uid: session.user?.uid,
      createdAt: serverTimestamp(),
    });
    if (data.cmd_string !== 'stop') sending.value = true;
    error.value = '';
    try {
      const { db } = await getFirebase();
      const reference = doc(collection(db, 'commandTable'));
      // addDoc은 오프라인이면 쌓아 두었다가 나중에 보냅니다. 트랜잭션은 오프라인에서 실패하므로
      // 끊겼을 때 누른 명령이 다시 연결된 뒤 뒤늦게 실행되지 않습니다.
      await runTransaction(
        db,
        async (transaction) => transaction.set(reference, data),
        { maxAttempts: 1 },
      );
      return true;
    } catch (cause) {
      error.value =
        cause?.code === 'unavailable'
          ? '인터넷에 연결되어 있지 않아 보내지 못했습니다.'
          : friendlyError(cause);
      return false;
    } finally {
      if (data.cmd_string !== 'stop') sending.value = false;
    }
  }
  return {
    commands,
    rows,
    latest,
    link,
    error,
    sending,
    now,
    seen,
    open,
    close,
    send,
  };
});
