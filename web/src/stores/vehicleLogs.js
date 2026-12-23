import { ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  where,
} from 'firebase/firestore';
import { getFirebase, friendlyError } from '../services/firebase.js';
import { newestFirst } from '../services/vehicle-logs.js';

// 화면을 열 때 읽는 문서 수를 정해 둡니다 (Firestore 무료 한도: 하루 읽기 50,000번).
const PAGE = 50;
const RUNS = 20;
const RUN_EVENTS = 200;
const RUN_SAMPLES = 120;
const docsOf = (snapshot) =>
  snapshot.docs.map((item) => ({ ...item.data(), id: item.id }));
const failure = (cause) =>
  cause?.code === 'permission-denied'
    ? '차량 기록을 볼 권한이 없습니다. 회원 계정인지, Firestore 규칙이 게시됐는지 확인해 주세요.'
    : friendlyError(cause);

export const useVehicleLogs = defineStore('vehicleLogs', () => {
  const events = shallowRef([]),
    loading = ref(false),
    more = ref(false),
    error = ref('');
  const runs = shallowRef([]),
    runsLoading = ref(false),
    runsError = ref(''),
    runEvents = shallowRef([]),
    runSamples = shallowRef([]),
    runLoading = ref(false);
  let stopEvents = null,
    stopRuns = null,
    stopRun = [],
    cursor = null,
    eventsVersion = 0,
    runsVersion = 0,
    runVersion = 0;

  // ---------------------------------------------------------------- 로그 관리
  const merge = (rows) => {
    const all = new Map(events.value.map((row) => [row.id, row]));
    rows.forEach((row) => all.set(row.id, row));
    events.value = newestFirst([...all.values()]);
  };
  async function openEvents() {
    closeEvents();
    const version = ++eventsVersion;
    loading.value = true;
    try {
      const { db } = await getFirebase();
      if (version !== eventsVersion) return;
      stopEvents = onSnapshot(
        query(collection(db, 'vehicleLogs'), orderBy('time', 'desc'), limit(PAGE)),
        (snapshot) => {
          if (!cursor && !snapshot.empty) {
            cursor = snapshot.docs.at(-1);
            more.value = snapshot.size === PAGE;
          }
          merge(docsOf(snapshot));
          loading.value = false;
          error.value = '';
        },
        (cause) => {
          loading.value = false;
          error.value = failure(cause);
        },
      );
    } catch (cause) {
      if (version !== eventsVersion) return;
      loading.value = false;
      error.value = failure(cause);
    }
  }
  async function older() {
    if (loading.value || !cursor) return;
    const version = eventsVersion;
    loading.value = true;
    try {
      const { db } = await getFirebase();
      const snapshot = await getDocs(
        query(
          collection(db, 'vehicleLogs'),
          orderBy('time', 'desc'),
          startAfter(cursor),
          limit(PAGE),
        ),
      );
      if (version !== eventsVersion) return;
      cursor = snapshot.docs.at(-1) || cursor;
      more.value = snapshot.size === PAGE;
      merge(docsOf(snapshot));
    } catch (cause) {
      if (version === eventsVersion) error.value = failure(cause);
    } finally {
      if (version === eventsVersion) loading.value = false;
    }
  }
  function closeEvents() {
    eventsVersion++;
    stopEvents?.();
    stopEvents = cursor = null;
    events.value = [];
    more.value = loading.value = false;
    error.value = '';
  }

  // ---------------------------------------------------------------- 주행 분석
  async function openRuns() {
    closeRuns();
    const version = ++runsVersion;
    runsLoading.value = true;
    try {
      const { db } = await getFirebase();
      if (version !== runsVersion) return;
      stopRuns = onSnapshot(
        query(collection(db, 'vehicleRuns'), orderBy('start', 'desc'), limit(RUNS)),
        (snapshot) => {
          runs.value = docsOf(snapshot);
          runsLoading.value = false;
          runsError.value = '';
        },
        (cause) => {
          runsLoading.value = false;
          runsError.value = failure(cause);
        },
      );
    } catch (cause) {
      if (version !== runsVersion) return;
      runsLoading.value = false;
      runsError.value = failure(cause);
    }
  }
  async function selectRun(id) {
    closeRun();
    if (!id) return;
    const version = ++runVersion,
      wait = new Set(['events', 'samples']);
    runLoading.value = true;
    try {
      const { db } = await getFirebase();
      if (version !== runVersion) return;
      const watch = (name, target, source) =>
        onSnapshot(
          source,
          (snapshot) => {
            target.value = docsOf(snapshot);
            wait.delete(name);
            runLoading.value = wait.size > 0;
          },
          (cause) => {
            runLoading.value = false;
            runsError.value = failure(cause);
          },
        );
      stopRun = [
        // 정렬 색인이 따로 필요하지 않게 조건 하나로만 읽고 화면에서 정렬합니다.
        watch(
          'events',
          runEvents,
          query(
            collection(db, 'vehicleLogs'),
            where('run', '==', id),
            limit(RUN_EVENTS),
          ),
        ),
        watch(
          'samples',
          runSamples,
          query(collection(db, 'vehicleRuns', id, 'samples'), limit(RUN_SAMPLES)),
        ),
      ];
    } catch (cause) {
      if (version !== runVersion) return;
      runLoading.value = false;
      runsError.value = failure(cause);
    }
  }
  function closeRun() {
    runVersion++;
    stopRun.forEach((stop) => stop());
    stopRun = [];
    runEvents.value = [];
    runSamples.value = [];
    runLoading.value = false;
  }
  function closeRuns() {
    closeRun();
    runsVersion++;
    stopRuns?.();
    stopRuns = null;
    runs.value = [];
    runsLoading.value = false;
    runsError.value = '';
  }
  return {
    events,
    loading,
    more,
    error,
    openEvents,
    older,
    closeEvents,
    runs,
    runsLoading,
    runsError,
    runEvents,
    runSamples,
    runLoading,
    openRuns,
    selectRun,
    closeRuns,
  };
});
