import test from 'node:test';
import assert from 'node:assert/strict';
import {
  duration,
  filterEvents,
  kst,
  newestFirst,
  runResult,
  sampleRows,
  stopEvents,
} from '../web/src/services/vehicle-logs.js';
const T = Date.UTC(2026, 11, 22, 8, 0, 0);
test('vehicle events filter by device and level and sort newest first', () => {
  const rows = [
    { id: 'a-1', time: T, source: 'stm32', level: 'WARNING' },
    { id: 'a-2', time: T, source: 'jetson', level: 'INFO' },
    { id: 'a-3', time: T + 5, source: 'pi', level: 'INFO' },
  ];
  assert.deepEqual(
    filterEvents(rows, { source: 'stm32' }).map((r) => r.id),
    ['a-1'],
  );
  assert.deepEqual(
    filterEvents(rows, { level: 'INFO' }).map((r) => r.id),
    ['a-2', 'a-3'],
  );
  assert.equal(filterEvents(rows, { source: 'pi', level: 'ERROR' }).length, 0);
  assert.equal(filterEvents(rows).length, 3);
  assert.deepEqual(
    newestFirst(rows).map((r) => r.id),
    ['a-3', 'a-2', 'a-1'],
  );
});
test('run result, duration and KST time are shown without guessing', () => {
  assert.equal(kst(T), '2026-12-22 17:00:00');
  assert.equal(runResult({ result: 'running', start: T }, T + 60000).label, '주행 중');
  assert.equal(
    runResult({ result: 'running', start: T }, T + 3600000).label,
    '끝 기록 없음',
  );
  assert.equal(runResult({ result: 'parked' }).tone, 'success');
  assert.equal(runResult({}).label, '끝 기록 없음');
  assert.equal(duration(null), '—');
  assert.equal(duration(59.7), '1분 0초');
  assert.equal(duration(42.2), '42초');
});
test('sample chunks become chart rows in order, with a break where data stopped', () => {
  const rows = sampleRows(
    [
      { source: 'stm32', t0: T + 30000, dt: [0], front_mm: [500] },
      { source: 'stm32', t0: T, dt: [0, 500], front_mm: [900, null], motor_left: [30, -30] },
      { source: 'pi', t0: T, dt: [0], temp_c: [50.7] },
    ],
    'stm32',
  );
  assert.deepEqual(
    rows.map((r) => r.front_mm),
    [900, null, undefined, 500],
  );
  assert.equal(rows[1].motor_left, -30);
  assert.equal(rows[0].time, '2026-12-22 17:00:00');
  assert.equal(sampleRows([], 'pi').length, 0);
});
test('stop list keeps emergency stops and failures, not ordinary stop requests', () => {
  const list = stopEvents([
    { id: 1, time: 3, kind: 'state', state: 'VOICE_STOP' },
    { id: 2, time: 1, kind: 'estop', cause: 1 },
    { id: 3, time: 2, kind: 'estop', cause: 3 },
    { id: 4, time: 4, kind: 'estop_clear', cause: 1 },
    { id: 5, time: 5, kind: 'state', state: 'SEARCH' },
    { id: 6, time: 6, kind: 'run_end', state: 'PARK_FAILED' },
  ]);
  assert.deepEqual(
    list.map((r) => r.id),
    [2, 1],
  );
});
