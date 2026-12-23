<script setup>
import { computed } from 'vue';
import { Line } from 'vue-chartjs';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
} from 'chart.js';
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
);
const props = defineProps({
  rows: Array,
  label: String,
  unit: String,
  // [{ key, label, color }]
  series: Array,
  empty: { type: String, default: '아직 받은 값이 없습니다.' },
});
const hasData = computed(() =>
  props.rows.some((row) => props.series.some(({ key }) => row[key] != null)),
);
const data = computed(() => ({
  labels: props.rows.map((row) => row.time?.slice(11) || ''),
  datasets: props.series.map(({ key, label, color }) => ({
    label,
    data: props.rows.map((row) => row[key] ?? null),
    borderColor: color,
    backgroundColor: color,
    borderWidth: 2,
    pointRadius: 0,
    tension: 0.15,
    spanGaps: false,
  })),
}));
const options = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  interaction: { intersect: false, mode: 'index' },
  plugins: {
    legend: {
      display: props.series.length > 1,
      labels: { color: '#aebdc3', boxWidth: 12 },
    },
  },
  scales: {
    x: {
      ticks: { color: '#aebdc3', maxTicksLimit: 5, maxRotation: 0 },
      grid: { display: false },
    },
    y: { ticks: { color: '#aebdc3' }, grid: { color: '#24343e' } },
  },
}));
</script>
<template>
  <article class="chart-panel">
    <div class="chart-heading">
      <h2>{{ label }}</h2>
      <span>{{ unit }}</span>
    </div>
    <div class="chart-canvas">
      <Line
        v-if="hasData"
        :data="data"
        :options="options"
        role="img"
        :aria-label="`${label} 시간별 추이 차트`"
      />
      <div v-else class="empty-chart">{{ empty }}</div>
    </div>
  </article>
</template>
