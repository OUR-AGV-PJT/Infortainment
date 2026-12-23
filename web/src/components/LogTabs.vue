<script setup>
// 차량 기록과 업로드한 로그를 나누는 탭 (로그 관리 · 주행 분석 공용)
defineProps({ modelValue: String });
defineEmits(['update:modelValue']);
const tabs = [
  { key: 'vehicle', label: '차량 기록' },
  { key: 'upload', label: '업로드한 로그' },
];
</script>
<template>
  <div class="settings-tabs" role="tablist" aria-label="기록 종류">
    <button
      v-for="tab in tabs"
      :key="tab.key"
      type="button"
      role="tab"
      :aria-selected="modelValue === tab.key"
      @click="$emit('update:modelValue', tab.key)"
      @keydown.right="$emit('update:modelValue', tabs[1].key)"
      @keydown.left="$emit('update:modelValue', tabs[0].key)"
    >
      {{ tab.label }}
    </button>
  </div>
</template>
