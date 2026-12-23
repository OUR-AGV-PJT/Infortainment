// 차량 기록(vehicleLogs · vehicleRuns) 화면에서 쓰는 순수 함수
export const SOURCES = { stm32: 'STM32', jetson: 'Jetson', pi: 'Raspberry Pi' };
export const LEVELS = ['INFO', 'WARNING', 'ERROR'];
const RESULTS = {
  parked: { label: '주차 완료', tone: 'success' },
  stopped: { label: '정지 명령으로 끝남', tone: 'warning' },
  ended: { label: '주행 끝', tone: 'info' },
  failed: { label: '멈춤', tone: 'error' },
  unknown: { label: '끝 기록 없음', tone: 'warning' },
};
const SILENT_MS = 15 * 60000; // 끝 기록 없이 이만큼 지나면 진행 중으로 보지 않음
const GAP_MS = 3000; // 값이 이보다 오래 끊기면 선을 잇지 않음

export const kst = (ms) =>
  ms == null
    ? ''
    : new Date(ms + 9 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
export const filterEvents = (rows, { source = '', level = '' } = {}) =>
  rows.filter(
    (row) =>
      (!source || row.source === source) && (!level || row.level === level),
  );
// 새 기록이 위로. 같은 시각이면 문서 이름(기록 번호) 순
export const newestFirst = (rows) =>
  [...rows].sort((a, b) => b.time - a.time || (a.id < b.id ? 1 : -1));
export function runResult(run, now = Date.now()) {
  if (run.result === 'running')
    return now - run.start > SILENT_MS
      ? RESULTS.unknown
      : { label: '주행 중', tone: 'info' };
  return RESULTS[run.result] || RESULTS.unknown;
}
export function duration(seconds) {
  if (seconds == null) return '—';
  const total = Math.round(seconds);
  return total < 60
    ? `${total}초`
    : `${Math.floor(total / 60)}분 ${total % 60}초`;
}
// 비상정지와 멈춤만 시간순으로. 정지 요청(원인 3)은 주차 순서에서도 쓰이므로 STM32 기록 가운데 비상정지만 셈
export const stopEvents = (events) =>
  events
    .filter(
      (row) =>
        (row.kind === 'estop' && row.cause !== 3) ||
        row.kind === 'fault' ||
        (row.kind === 'state' &&
          ['VOICE_STOP', 'PARK_FAILED', 'FAILED', 'PI_LOST'].includes(
            row.state,
          )),
    )
    .sort((a, b) => a.time - b.time);
// 묶음 문서들을 차트가 받는 행 [{ time, front_mm, ... }]으로 풂
export function sampleRows(docs, source) {
  const rows = docs
    .filter((doc) => doc.source === source)
    .flatMap((doc) => {
      const keys = Object.keys(doc).filter(
        (key) => key !== 'dt' && Array.isArray(doc[key]),
      );
      return doc.dt.map((dt, index) => ({
        ms: doc.t0 + dt,
        ...Object.fromEntries(keys.map((key) => [key, doc[key][index]])),
      }));
    })
    .sort((a, b) => a.ms - b.ms);
  const out = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (last && row.ms - last.ms > GAP_MS)
      out.push({ ms: last.ms + 1000, time: kst(last.ms + 1000) });
    out.push({ ...row, time: kst(row.ms) });
  }
  return out;
}
