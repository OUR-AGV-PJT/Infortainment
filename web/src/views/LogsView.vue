<script setup>
import { computed, ref } from 'vue';
import { useLogs } from '../stores/logs.js';
import LogFilters from '../components/LogFilters.vue';
import LogTable from '../components/LogTable.vue';
import UploadDialog from '../components/UploadDialog.vue';
import AppIcon from '../components/AppIcon.vue';
import LogTabs from '../components/LogTabs.vue';
import VehicleLogs from '../components/VehicleLogs.vue';
import { useSession } from '../stores/session.js';
const logs = useLogs(),
  session = useSession(),
  upload = ref(false),
  picked = ref('');
// 차량 기록은 회원만 볼 수 있으므로 기본 계정에는 업로드한 로그를 먼저 보여 줍니다.
const tab = computed({
  get: () => picked.value || (session.member ? 'vehicle' : 'upload'),
  set: (value) => (picked.value = value),
});
</script>
<template>
  <section>
    <div class="page-heading">
      <div>
        <h1>로그 관리</h1>
        <p>주행의 모든 기록을 한곳에서 확인하세요.</p>
      </div>
      <button class="primary" @click="
          upload = true;
          tab = 'upload';
        ">
        <AppIcon name="upload" />로그 업로드
      </button>
    </div>
    <LogTabs v-model="tab" />
    <template v-if="tab === 'vehicle'">
      <VehicleLogs v-if="session.member" />
      <p v-else class="notice">차량 기록은 로그인한 회원만 볼 수 있습니다.</p>
    </template>
    <template v-else>
    <div class="summary-strip">
      <div>
        <span>조회된 로그</span
        ><strong>{{ logs.analysis.total.toLocaleString() }}</strong>
      </div>
      <div>
        <span>주의 · WARNING</span
        ><strong class="warning-text">{{
          logs.analysis.levels.WARNING || 0
        }}</strong>
      </div>
      <div>
        <span>위험 · ERROR / CRITICAL</span
        ><strong class="error-text">{{
          (logs.analysis.levels.ERROR || 0) +
          (logs.analysis.levels.CRITICAL || 0)
        }}</strong>
      </div>
      <div>
        <span>측정값 확인 필요</span
        ><strong>{{ logs.analysis.quality }}</strong>
      </div>
    </div>
    <div class="panel"><LogFilters /><LogTable /></div>
    <p class="muted processing-status" role="status">
      자동 정제 대기 {{ logs.counts.pending }}행 · 형식 오류로 제외
      {{ logs.counts.rejected }}행
    </p>
    </template>
    <UploadDialog v-if="upload" @close="upload = false" />
  </section>
</template>
