<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { MAX_GUEST_NAME, guestName, nameKnown, offerGuestName, rememberGuestName } from '@/invite/guestName'
import type { InviteLabels } from '@/invite/labels'

/**
 * The guest's name in one of the invitation's forms. It is the same name in every form (invite/guestName.ts):
 * once there is one, it shows as a line ("From Sokha · Change") rather than another box to fill in; a name
 * typed here is kept in this browser for the next visit. The link's guest name is used until one is typed.
 */
const props = defineProps<{ labels: InviteLabels; fromLink: string }>()

offerGuestName(props.fromLink)
watch(
  () => props.fromLink,
  (given) => offerGuestName(given),
)

// Changing it here: the box shows (as it does in every form while there is no name yet).
const editing = ref(false)
const box = ref<HTMLInputElement | null>(null)
async function edit() {
  editing.value = true
  await nextTick()
  box.value?.focus()
}
function done() {
  rememberGuestName(guestName.value)
  editing.value = false
}
</script>

<template>
  <label v-if="editing || !nameKnown" class="field">
    <span>{{ labels.yourName }}</span>
    <input
      ref="box"
      v-model="guestName"
      type="text"
      :maxlength="MAX_GUEST_NAME"
      autocomplete="name"
      @change="done"
      @keydown.enter.prevent="done"
    />
  </label>
  <p v-else class="as">
    {{ labels.nameAs }}<strong>{{ guestName }}</strong>
    <button type="button" class="change" @click="edit">{{ labels.nameChange }}</button>
  </p>
</template>

<style scoped>
.field { display: flex; flex-direction: column; gap: 4px; width: 100%; font-size: 0.9em; text-align: start; }
.field input {
  font: inherit;
  color: var(--ink);
  background: color-mix(in srgb, var(--paper) 70%, transparent);
  border: 1px solid color-mix(in srgb, var(--gold) 60%, transparent);
  border-radius: 10px;
  padding: 10px 12px;
}
.as { margin: 0; font-size: 0.9em; display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 0 6px; }
.change {
  font: inherit;
  color: var(--gold);
  background: none;
  border: 0;
  padding: 2px 4px;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
</style>
