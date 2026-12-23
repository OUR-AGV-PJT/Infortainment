<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useSession } from '../stores/session.js';
import { useVehicle } from '../stores/vehicle.js';
import { createSpeechInput } from '../services/speech.js';
import {
  COLORS,
  MAX_COMMAND,
  STOP_TEXT,
  causeLabel,
  commandStatus,
  isStopSentence,
  vehicleView,
} from '../services/vehicle.js';
import ModalDialog from '../components/ModalDialog.vue';
import VehicleChart from '../components/VehicleChart.vue';
import AppIcon from '../components/AppIcon.vue';
const session = useSession(),
  vehicle = useVehicle(),
  router = useRouter(),
  draft = ref(''),
  input = ref('text'),
  listening = ref(false),
  speechError = ref(''),
  supported = ref(false);
let speech,
  stopSent = false;
onMounted(() => {
  if (!session.member) return;
  vehicle.open();
  speech = createSpeechInput({
    onText: (text) => {
      // 정지는 말하는 도중에 들려도 바로 보내고, 다른 명령은 글자로 보여 준 뒤 전송을 누를 때만 보냅니다.
      if (isStopSentence(text)) {
        if (!stopSent) {
          stopSent = true;
          stop();
        }
        draft.value = '';
        return;
      }
      if (stopSent) return;
      draft.value = text.slice(0, MAX_COMMAND);
      input.value = 'mic';
    },
    onState: (state) => {
      listening.value = state;
    },
    onError: (text) => {
      speechError.value = text;
    },
  });
  supported.value = !!speech;
});
onUnmounted(() => {
  speech?.dispose();
  vehicle.close();
});
function microphone() {
  speechError.value = '';
  if (listening.value) return speech.stop();
  stopSent = false;
  draft.value = '';
  try {
    speech.start();
  } catch {
    speechError.value = '마이크를 시작하지 못했습니다. 다시 시도해 주세요.';
  }
}
async function submit() {
  if (!canSend.value) return;
  speech?.stop();
  const text = draft.value;
  if (await vehicle.send(text, input.value)) {
    if (draft.value === text) draft.value = '';
    input.value = 'text';
  }
}
function stop() {
  return vehicle.send(STOP_TEXT);
}
const links = {
  online: '차량 연결됨',
  checking: '차량 연결 확인 중',
  offline: '차량 연결 안 됨',
};
const live = computed(() =>
  vehicle.link === 'online' ? vehicle.latest : null,
);
const state = computed(() => vehicleView(live.value));
// 칸 색은 차량이 알려 준 목록(칸 인식 모델과 같은 목록)만 보여 줍니다.
const examples = computed(() => [
  ...(live.value?.colors || [])
    .filter((color) => COLORS[color])
    .map((color) => `${COLORS[color]} 칸에 주차해`),
  '출발',
  '지금 상태 알려줘',
]);
const canSend = computed(
  () =>
    draft.value.trim() &&
    !vehicle.sending &&
    (isStopSentence(draft.value) ||
      (session.admin &&
        (state.value.canDrive || (live.value && /상태/.test(draft.value))))),
);
const number = (value, unit) => (value == null ? '—' : `${value} ${unit}`);
const facts = computed(() => [
  { label: '목표 칸', value: COLORS[live.value?.goal_color] || '—' },
  {
    label: '비상정지',
    value: !live.value
      ? '—'
      : live.value.estop
        ? causeLabel(live.value.estop_cause)
        : '없음',
    warn: live.value?.estop,
  },
  { label: '전방 거리', value: number(live.value?.front_mm, 'mm') },
  {
    label: '바퀴 출력 (왼쪽 / 오른쪽)',
    value:
      live.value?.motor_left == null
        ? '—'
        : `${live.value.motor_left} / ${live.value.motor_right} %`,
  },
]);
const history = computed(() =>
  vehicle.commands.map((row) => ({
    ...row,
    text: row.source === 'web' ? row.arg_string : row.cmd_string,
    view: commandStatus(row, vehicle.now, vehicle.seen[row.id]),
  })),
);
const charts = [
  {
    label: '전방 거리',
    unit: 'mm',
    series: [{ key: 'front_mm', label: '전방 거리', color: '#6fffd5' }],
  },
  {
    label: '바퀴 출력',
    unit: '%',
    series: [
      { key: 'motor_left', label: '왼쪽', color: '#80bcff' },
      { key: 'motor_right', label: '오른쪽', color: '#ffc76b' },
    ],
  },
  {
    label: '차체 기울기',
    unit: '°',
    series: [
      { key: 'pitch', label: '앞뒤', color: '#c6b5ff' },
      { key: 'roll', label: '좌우', color: '#6fffd5' },
    ],
  },
  {
    label: '목표 칸까지 가까운 정도',
    unit: '0 멀리 · 1 바로 뒤',
    series: [{ key: 'slot_near', label: '가까운 정도', color: '#ffc76b' }],
  },
];
</script>
<template>
  <section v-if="session.member">
    <div class="page-heading">
      <div>
        <h1>차량 제어</h1>
        <p>글자나 음성으로 주차 명령을 보내고 차량 상태를 확인합니다.</p>
      </div>
      <span class="vehicle-link" :class="vehicle.link" role="status">{{
        links[vehicle.link]
      }}</span>
    </div>
    <div class="vehicle-top">
      <section class="panel vehicle-command">
        <button type="button" class="vehicle-stop" @click="stop">정지</button>
        <p class="muted">
          인터넷을 거쳐 전달되므로 늦거나 실패할 수 있습니다. 위급할 때는 차량
          전원을 직접 끄세요.
        </p>
        <form class="chat-compose" @submit.prevent="submit">
          <button
            type="button"
            class="icon-button"
            :class="{ recording: listening }"
            :disabled="!supported"
            :aria-pressed="listening"
            :aria-label="listening ? '음성 입력 중지' : '음성 입력'"
            @click="microphone"
          >
            <AppIcon name="mic" /></button
          ><label class="sr-only" for="vehicle-command">차량 명령</label
          ><input
            id="vehicle-command"
            v-model="draft"
            :maxlength="MAX_COMMAND"
            autocomplete="off"
            placeholder="예: 초록색 칸에 주차해"
            @input="input = 'text'"
          /><button class="primary" :disabled="!canSend">
            전송<AppIcon name="arrow" />
          </button>
        </form>
        <p v-if="listening" class="listening" role="status">
          듣고 있습니다. “정지”는 바로 보내고, 다른 명령은 전송을 눌러야
          보냅니다.
        </p>
        <p v-if="speechError" class="error-text" role="alert">
          {{ speechError }}
        </p>
        <p v-if="vehicle.error" class="error-text" role="alert">
          {{ vehicle.error }}
        </p>
        <div v-if="session.admin" class="suggestions">
          <button
            v-for="text in examples"
            :key="text"
            type="button"
            @click="
              draft = text;
              input = 'text';
            "
          >
            {{ text }}
          </button>
        </div>
        <p v-else class="notice warning">
          주행 명령은 관리자 계정만 보낼 수 있습니다. 정지는 보낼 수 있습니다.
        </p>
        <small v-if="!supported" class="muted"
          >이 브라우저는 음성 인식을 지원하지 않습니다. Chrome에서
          localhost로 열거나 글자로 입력해 주세요.</small
        >
      </section>
      <section class="panel vehicle-state">
        <h2>현재 상태</h2>
        <strong
          class="vehicle-now"
          :class="`${live ? state.tone : 'muted'}-text`"
          aria-live="polite"
          >{{
          live ? state.label : links[vehicle.link]
        }}</strong>
        <p v-if="live && state.note" class="muted">{{ state.note }}</p>
        <p v-else-if="vehicle.link === 'offline'" class="muted">
          차량이나 Raspberry Pi가 꺼져 있거나 주행 프로그램을 켜지 않았습니다.
        </p>
        <dl>
          <div v-for="fact in facts" :key="fact.label">
            <dt>{{ fact.label }}</dt>
            <dd :class="{ 'error-text': fact.warn }">{{ fact.value }}</dd>
          </div>
        </dl>
        <small v-if="!live && vehicle.latest" class="muted"
          >마지막 기록 {{ vehicle.latest.time }}</small
        >
      </section>
    </div>
    <section class="panel vehicle-history">
      <h2>최근 명령</h2>
      <p v-if="!history.length" class="muted">아직 보낸 명령이 없습니다.</p>
      <ul v-else>
        <li v-for="row in history" :key="row.id">
          <time>{{ row.time?.slice(5, 19) }}</time>
          <div>
            <strong>{{ row.text }}</strong
            ><small v-if="row.result">{{ row.result }}</small>
          </div>
          <span :class="`${row.view.tone}-text`">{{ row.view.label }}</span>
        </li>
      </ul>
    </section>
    <div class="charts-grid">
      <VehicleChart
        v-for="chart in charts"
        :key="chart.label"
        :rows="vehicle.rows"
        v-bind="chart"
      />
    </div>
  </section>
  <ModalDialog v-else title="차량 제어 이용 안내" @close="router.push('/')"
    ><p>기본 계정으로는 차량을 제어할 수 없습니다.</p>
    <div class="actions">
      <RouterLink class="button-link primary" to="/profiles"
        >로그인하기</RouterLink
      ><button @click="router.push('/')">홈으로</button>
    </div></ModalDialog
  >
</template>
