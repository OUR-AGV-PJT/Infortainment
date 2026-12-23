import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_COMMAND,
  NO_REPLY_MS,
  commandDocument,
  commandStatus,
  isStopSentence,
  kstTime,
  vehicleView,
} from '../web/src/services/vehicle.js';
test('stop phrases match the Pi parser and slot numbers are not stops', () => {
  for (const text of ['정지', '지금 멈춰', 'STOP', '잠깐 서', '서 봐', '빨간 칸 멈춰', '빨간 칸에 가지 말고 멈춰'])
    assert.equal(isStopSentence(text), true, text);
  for (const text of ['초록색 칸에 주차해', '출발', '3번 칸에 멈춰', '잠깐 서울', '빨간 칸에 멈춰', '빨간색 칸에 멈춰 줘', '보라색 칸에서 멈춰!'])
    assert.equal(isStopSentence(text), false, text);
});
test('command document keeps commandData shape and normalises stop', () => {
  const make = (text, input) =>
    commandDocument({ text, input, uid: 'u', createdAt: 'server' });
  const row = make('  초록색 칸에 주차해 ', 'mic');
  assert.match(row.time, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  assert.deepEqual(
    [row.cmd_string, row.arg_string, row.is_finish, row.source],
    ['mic', '초록색 칸에 주차해', 1, 'web'],
  );
  assert.deepEqual(
    [make('어 멈춰', 'mic').cmd_string, make('어 멈춰').arg_string],
    ['stop', '정지'],
  );
  assert.throws(() => make('  '));
  assert.throws(() => make('가'.repeat(MAX_COMMAND + 1)));
});
test('KST time is independent of the machine timezone', () => {
  assert.equal(
    kstTime(new Date('2026-12-22T16:00:05Z')),
    '2026-12-23 01:00:05',
  );
});
test('unanswered command is reported instead of staying pending', () => {
  const row = { source: 'web', is_finish: 1, status: 'pending' };
  assert.equal(commandStatus(row, 1000, 1000).label, '전송됨');
  assert.equal(
    commandStatus(row, 1001 + NO_REPLY_MS, 1000).label,
    '차량 응답 없음',
  );
  assert.equal(
    commandStatus({ source: 'web', is_finish: 0, status: 'expired' }, 0).label,
    '시간 초과',
  );
  assert.equal(commandStatus({ cmd_string: 'Go', is_finish: 1 }, 0).label, '기록');
});
test('vehicle phases explain what the car does and when it can drive', () => {
  const view = (row) => vehicleView({ ready: false, reason: '', ...row });
  assert.equal(vehicleView(null).canDrive, false);
  assert.deepEqual(
    ['ready', 'parked', 'stopped', 'failed'].map((phase) => view({ phase, ready: true }).canDrive),
    [true, true, true, true],
  );
  for (const phase of ['driving', 'found', 'parking', 'stopping'])
    assert.equal(view({ phase }).canDrive, false);
  assert.match(view({ phase: 'failed', ready: true, reason: '시간 초과' }).note, /시간 초과/);
  assert.equal(view({ phase: 'ready', reason: 'Pi 5 끊김' }).label, '출발 준비 안 됨');
  // 웹 연결이 없는 다른 주행 프로그램이 돌고 있으면 명령을 보내지 않음
  assert.equal(view({ state: 'SEARCH' }).canDrive, false);
  assert.equal(commandStatus({ source: 'web', is_finish: 1, status: 'running' }, 1e9, 0).label, '실행 중');
});
