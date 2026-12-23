// 차량 제어 화면에서 쓰는 순수 함수와 commandTable 문서 형식
export const MAX_COMMAND = 200;
export const STOP_TEXT = '정지';

// raspberrypi5/saypark_pi/command.py의 정지 표현과 맞춥니다.
const stopWords =
  /정지|멈춰|멈춤|멈추|스톱|그만|stop|브레이크|잠깐(?:만)?\s*서(?:\s*(?:봐|줘)(?:요|라)?)?(?=$|[\s!?.,~])|(?:^|\s)서\s*봐(?:요|라)?(?=$|[\s!?.,~])/i;
const slotNumber =
  /(\d+|하나|다섯|여섯|일곱|여덟|아홉|[일이삼사오육칠팔구한두세네둘셋넷])\s*번/;
// "빨간 칸에 멈춰"처럼 문장 전체가 색 칸에 멈추라는 말이면 정지가 아니라 주차 명령입니다. (command.py의 _COLOR_STOP_RE)
const colorStop =
  /^(?:빨간|빨강|적색|레드|주황|오렌지|노란|노랑|황색|옐로|초록|녹색|그린|파란|파랑|청색|블루|보라|자주색|퍼플)\s*색?\s*(?:칸|자리|구역)\s*(?:에|에서)\s*(?:멈춰|멈추|정지)\s*(?:서|줘|줘요|주세요|라|라고|세요|해|해줘|해 줘|하라고)?\s*[!?.,~]*$/;
export const isStopSentence = (text) =>
  stopWords.test(text) && !slotNumber.test(text) && !colorStop.test(text.trim());

const STATES = {
  IDLE: '길 따라 주행',
  SEARCH: '주차 칸 찾는 중',
  FOUND: '칸 발견, 후진 준비',
  REVERSING: '후진 주차 중',
  PARKED: '주차 완료',
  PARK_FAILED: '주차 실패, 정지',
  AVOID_STOP: '피할 칸 앞에서 정지',
  VOICE_STOP: '정지 명령으로 정지',
  PI_LOST: '통신 끊김, 목표 취소',
  FAILED: '칸을 찾지 못함',
};
const CAUSES = {
  OBSTACLE: '장애물',
  HEARTBEAT_TIMEOUT: '통신 끊김',
  STOP_REQUEST: '정지 요청',
  TILT: '기울어짐',
  COLLISION: '충돌',
};
export const COLORS = {
  red: '빨간색',
  orange: '주황색',
  yellow: '노란색',
  green: '초록색',
  blue: '파란색',
  purple: '보라색',
  purple: '보라색',
};
// 주행 프로그램(web_go)이 보내는 단계
const PHASES = {
  ready: '명령 대기 중',
  driving: '길 따라 주행 중',
  found: '칸 발견, 잠시 정지',
  parking: '칸에 맞춰 주차 중',
  stopping: '멈추는 중',
  parked: '주차 완료',
  failed: '멈춤',
  stopped: '정지함',
};
const MOVING = ['driving', 'found', 'parking', 'stopping'];
// 현재 상태 카드에 보여 줄 내용. row는 연결된 동안의 최신 sensingTable 문서 (연결이 없으면 null)
export function vehicleView(row) {
  if (!row) return { label: '', note: '', tone: 'muted', canDrive: false };
  if (!row.phase)
    return {
      label: stateLabel(row.state),
      note: row.detail || '주행 프로그램이 꺼져 있어 명령을 받을 수 없습니다.',
      tone: 'warning',
      canDrive: false,
    };
  const moving = MOVING.includes(row.phase),
    blocked = !row.ready && !moving;
  return {
    label:
      blocked && row.phase === 'ready' ? '출발 준비 안 됨' : PHASES[row.phase] || row.phase,
    note: moving
      ? '움직이는 동안에는 정지만 보낼 수 있습니다.'
      : row.reason || (row.phase === 'ready' ? '' : '새 명령을 보낼 수 있습니다.'),
    tone:
      row.phase === 'failed' || blocked
        ? 'error'
        : row.phase === 'stopped'
          ? 'warning'
          : moving
            ? 'info'
            : 'success',
    canDrive: !!row.ready,
  };
}
export const stateLabel = (state) => STATES[state] || state || '—';
export const causeLabel = (cause) => CAUSES[cause] || '원인 알 수 없음';

export function kstTime(date = new Date()) {
  return new Date(date.getTime() + 9 * 3600000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
}
// PDF의 commandData {time, cmd_string, arg_string, is_finish}에 웹 전용 항목을 더한 문서
export function commandDocument({ text, input = 'text', uid, createdAt }) {
  const sentence = text.trim();
  if (!sentence) throw new Error('명령을 입력해 주세요.');
  if (sentence.length > MAX_COMMAND)
    throw new Error(`명령은 ${MAX_COMMAND}자 이하로 입력해 주세요.`);
  const stop = isStopSentence(sentence);
  return {
    time: kstTime(),
    cmd_string: stop ? 'stop' : input,
    arg_string: stop ? STOP_TEXT : sentence,
    is_finish: 1,
    source: 'web',
    status: 'pending',
    ownerUid: uid,
    createdAt,
  };
}
// 차량이 응답하지 않은 명령은 계속 '전송됨'으로 두지 않습니다.
export const NO_REPLY_MS = 8000;
export function commandStatus(row, now, seenAt) {
  if (row.source !== 'web') return { label: '기록', tone: 'muted' };
  if (row.is_finish === 1) {
    if (row.status === 'processing') return { label: '해석 중', tone: 'info' };
    if (row.status === 'running') return { label: '실행 중', tone: 'info' };
    return now - (seenAt ?? now) > NO_REPLY_MS
      ? { label: '차량 응답 없음', tone: 'error' }
      : { label: '전송됨', tone: 'info' };
  }
  return (
    {
      done: { label: '완료', tone: 'success' },
      expired: { label: '시간 초과', tone: 'error' },
      canceled: { label: '정지·취소됨', tone: 'warning' },
    }[row.status] || { label: '실행 안 됨', tone: 'error' }
  );
}
