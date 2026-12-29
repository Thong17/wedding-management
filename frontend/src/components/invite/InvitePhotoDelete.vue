<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import type { InviteLabels } from '@/invite/labels'

/**
 * Deleting one of the guest's own photos (the round button in its corner): a first tap asks (it turns red and
 * reads "Delete?"), a second tap within a few seconds deletes (`remove`); otherwise it goes back.
 */
defineProps<{ labels: InviteLabels }>()
const emit = defineEmits<{ remove: [] }>()

const asking = ref(false)
let timer = 0
function tap() {
  clearTimeout(timer)
  if (!asking.value) {
    asking.value = true
    timer = window.setTimeout(() => (asking.value = false), 3000)
    return
  }
  asking.value = false
  emit('remove')
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <button type="button" class="remove" :class="{ asking }" :aria-label="asking ? labels.photoDeleteAsk : labels.photoDelete" @click="tap">
    <span v-if="asking">{{ labels.photoDeleteAsk }}</span>
    <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l1 2h4v2H4V5h4zm-3 6h12l-1 12H7zm4 2v8h1.5v-8zm2.5 0v8H14v-8z" /></svg>
  </button>
</template>

<style scoped>
/* A round button in the photo's corner; asking, it widens to say so. */
.remove {
  position: absolute;
  top: 4px;
  right: 4px;
  box-sizing: border-box;
  min-width: 30px;
  height: 30px;
  min-height: 0; /* (the app's buttons are taller) */
  padding: 0 7px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 999px;
  corner-shape: round;
  font: inherit;
  font-size: 0.7em;
  font-weight: 600;
  color: #fff;
  background: rgb(0 0 0 / 0.55);
  cursor: pointer;
}
.remove svg { width: 16px; height: 16px; fill: currentColor; }
.remove.asking { background: #b3261e; }
</style>
