<script setup>
import { computed, onMounted, onUnmounted, reactive } from 'vue';
import { useVehicleLogs } from '../stores/vehicleLogs.js';
import {
  LEVELS,
  SOURCES,
  filterEvents,
  kst,
} from '../services/vehicle-logs.js';
const logs = useVehicleLogs(),
  filters = reactive({ source: '', level: '' });
const rows = computed(() => filterEvents(logs.events, filters));
const filtered = computed(() => filters.source || filters.level);
onMounted(logs.openEvents);
onUnmounted(logs.closeEvents);
</script>
<template>
  <div class="panel">
    <form class="filters vehicle-log-filters" @submit.prevent>
      <label
        >장치<select v-model="filters.source">
          <option value="">전체 장치</option>
          <option v-for="(label, key) in SOURCES" :key="key" :value="key">
            {{ label }}
          </option>
        </select></label
      ><label
        >로그 등급<select v-model="filters.level">
          <option value="">전체 등급</option>
          <option v-for="level in LEVELS" :key="level">{{ level }}</option>
        </select></label
      ><button
        type="button"
        class="text-button"
        @click="
          filters.source = '';
          filters.level = '';
        "
      >
        초기화
      </button>
    </form>
    <p v-if="logs.error" class="notice error" role="alert">
      {{ logs.error }} <button @click="logs.openEvents">다시 연결</button>
    </p>
    <div class="result-bar">
      <span
        >불러온 {{ logs.events.length }}개 중
        <strong>{{ rows.length }}</strong
        >개</span
      ><span>최신순 · KST</span>
    </div>
    <div v-if="rows.length" class="table-scroll">
      <table>
        <caption class="sr-only">
          차량 기록 목록
        </caption>
        <thead>
          <tr>
            <th>시각</th>
            <th>장치</th>
            <th>등급</th>
            <th>내용</th>
            <th>앞 거리 (mm)</th>
            <th>바퀴 출력 (좌 / 우 %)</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.id">
            <td class="numeric">{{ kst(row.time) }}</td>
            <td>{{ SOURCES[row.source] || row.source }}</td>
            <td>
              <span class="level" :class="row.level">{{ row.level }}</span>
            </td>
            <td class="vehicle-log-text">
              {{ row.text }}<small v-if="row.imported"> (옮겨 온 기록)</small>
            </td>
            <td class="numeric">{{ row.front_mm ?? '—' }}</td>
            <td class="numeric">
              {{
                row.motor_left == null
                  ? '—'
                  : `${row.motor_left} / ${row.motor_right}`
              }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else-if="!logs.error" class="empty-state">
      <h3>
        {{
          logs.loading
            ? '기록을 불러오는 중입니다'
            : logs.events.length
              ? '불러온 기록 중 조건에 맞는 것이 없습니다'
              : '아직 차량 기록이 없습니다'
        }}
      </h3>
      <p v-if="!logs.loading && !logs.events.length">
        차량이 주행하면 STM32, Jetson, Raspberry Pi의 기록이 여기에 쌓입니다.
      </p>
    </div>
    <div v-if="logs.more" class="actions">
      <button :disabled="logs.loading" @click="logs.older">
        이전 기록 50개 더 불러오기</button
      ><small v-if="filtered" class="muted"
        >필터는 불러온 기록에만 적용됩니다.</small
      >
    </div>
  </div>
</template>
