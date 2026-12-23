<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useVehicleLogs } from '../stores/vehicleLogs.js';
import { COLORS } from '../services/vehicle.js';
import {
  SOURCES,
  duration,
  kst,
  newestFirst,
  runResult,
  sampleRows,
  stopEvents,
} from '../services/vehicle-logs.js';
import VehicleChart from './VehicleChart.vue';
const logs = useVehicleLogs(),
  selected = ref(''),
  picked = ref(false),
  showEvents = ref(false);
const run = computed(() => logs.runs.find((item) => item.id === selected.value));
const result = computed(() => run.value && runResult(run.value));
const stops = computed(() => stopEvents(logs.runEvents));
const events = computed(() => newestFirst(logs.runEvents).reverse());
const car = computed(() => sampleRows(logs.runSamples, 'stm32'));
const rear = computed(() => sampleRows(logs.runSamples, 'pi'));
const target = (item) =>
  COLORS[item.color] ? `${COLORS[item.color]} 칸` : '목표 칸 없음';
const label = (item) =>
  `${kst(item.start)} · ${target(item)} · ${runResult(item).label}${item.imported ? ' (옮겨 온 기록)' : ''}`;
// 처음에는 가장 최근 주행을 보여 주고, 직접 고른 뒤에는 새 주행이 생겨도 바꾸지 않습니다.
watch(
  () => logs.runs,
  (runs) => {
    if (!picked.value || !runs.some((item) => item.id === selected.value))
      selected.value = runs[0]?.id || '';
  },
);
watch(selected, (id) => logs.selectRun(id));
onMounted(logs.openRuns);
onUnmounted(logs.closeRuns);
const carCharts = [
  {
    label: '전방 거리',
    unit: 'mm',
    series: [{ key: 'front_mm', label: '전방 거리', color: '#6fffd5' }],
  },
  {
    label: '바퀴 출력 (속도 아님)',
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
];
const rearCharts = [
  {
    label: '목표 칸까지 가까운 정도',
    unit: '0 멀리 · 1 바로 뒤',
    series: [{ key: 'slot_near', label: '가까운 정도', color: '#ffc76b' }],
  },
  {
    label: 'Raspberry Pi 온도',
    unit: '°C',
    series: [{ key: 'temp_c', label: '온도', color: '#ff9696' }],
  },
];
</script>
<template>
  <p v-if="logs.runsError" class="notice error" role="alert">
    {{ logs.runsError }} <button @click="logs.openRuns">다시 연결</button>
  </p>
  <div v-if="!logs.runs.length && !logs.runsError" class="panel empty-state">
    <h3>
      {{ logs.runsLoading ? '주행 기록을 불러오는 중입니다' : '아직 주행 기록이 없습니다' }}
    </h3>
    <p v-if="!logs.runsLoading">
      차량이 한 번 주행하면 거리, 바퀴 출력, 기울기와 결과를 여기서 볼 수
      있습니다.
    </p>
  </div>
  <template v-if="run">
    <label class="vehicle-run-select"
      >주행 선택 (최근 20번)<select v-model="selected" @change="picked = true">
        <option v-for="item in logs.runs" :key="item.id" :value="item.id">
          {{ label(item) }}
        </option>
      </select></label
    >
    <div class="summary-strip">
      <div>
        <span>결과</span
        ><strong :class="`${result.tone}-text`">{{ result.label }}</strong>
        <small v-if="run.result_text">{{ run.result_text }}</small>
      </div>
      <div>
        <span>걸린 시간</span><strong>{{ duration(run.duration_s) }}</strong>
      </div>
      <div>
        <span>목표</span><strong>{{ target(run) }}</strong>
        <small v-if="run.command">명령: {{ run.command }}</small>
      </div>
      <div>
        <span>비상정지</span
        ><strong :class="{ 'error-text': run.stops }">{{
          run.stops == null ? '—' : `${run.stops}번`
        }}</strong>
      </div>
    </div>
    <div class="charts-grid">
      <VehicleChart
        v-for="chart in carCharts"
        :key="chart.label"
        :rows="car"
        :empty="logs.runLoading ? '불러오는 중입니다.' : '이 주행에는 값이 없습니다.'"
        v-bind="chart"
      />
      <VehicleChart
        v-for="chart in rearCharts"
        :key="chart.label"
        :rows="rear"
        :empty="logs.runLoading ? '불러오는 중입니다.' : '이 주행에는 값이 없습니다.'"
        v-bind="chart"
      />
    </div>
    <section class="panel vehicle-history">
      <h2>멈춘 기록과 원인</h2>
      <p v-if="!stops.length" class="muted">
        {{ logs.runLoading ? '불러오는 중입니다.' : '주행 중에 멈춘 기록이 없습니다.' }}
      </p>
      <ul v-else>
        <li v-for="row in stops" :key="row.id">
          <time>{{ kst(row.time).slice(5) }}</time>
          <div>
            <strong>{{ row.text }}</strong>
          </div>
          <span class="level" :class="row.level">{{ SOURCES[row.source] }}</span>
        </li>
      </ul>
    </section>
    <button
      class="table-toggle"
      :aria-expanded="showEvents"
      @click="showEvents = !showEvents"
    >
      {{ showEvents ? '전체 기록 접기' : `이 주행의 전체 기록 보기 (${events.length}개)` }}
    </button>
    <section v-if="showEvents" class="panel vehicle-history vehicle-run-events">
      <ul>
        <li v-for="row in events" :key="row.id">
          <time>{{ kst(row.time).slice(5) }}</time>
          <div>
            <strong>{{ row.text }}</strong>
          </div>
          <span class="level" :class="row.level">{{ SOURCES[row.source] }}</span>
        </li>
      </ul>
    </section>
  </template>
</template>
