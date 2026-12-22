<script setup lang="ts">
import { computed, ref } from 'vue'
import { guestApi } from '@/api/endpoints'
import { guestName, rememberGuestName } from '@/invite/guestName'
import { useGuestWishes } from '@/invite/guestWishes'
import type { InviteLabels } from '@/invite/labels'
import { wishFits } from '@/invite/richtext'
import InviteGuestName from './InviteGuestName.vue'
import InviteRichText from './InviteRichText.vue'

/**
 * Writing a wish, which shows once the hosts approve it: the approved ones are at the very bottom of the
 * invitation (InviteWishWall; loading them starts here, so the invitation knows whether to show that part).
 * Without `slug` (the designer's preview) it shows the form but sends nothing.
 */
const props = defineProps<{ slug: string | null; labels: InviteLabels; linkName: string; hideName?: boolean }>()

if (props.slug) useGuestWishes(props.slug).start()

const body = ref('')
const sending = ref(false)
const failed = ref(false)
const thanked = ref(false)
const canSend = computed(() => !!props.slug && !sending.value && wishFits(body.value))

async function send() {
  if (!canSend.value) return
  sending.value = true
  failed.value = false
  try {
    await guestApi.sendWish(props.slug!, { name: guestName.value.trim(), body: body.value })
    rememberGuestName(guestName.value)
    body.value = ''
    thanked.value = true
  } catch {
    failed.value = true
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="wishes">
    <form class="write" @submit.prevent="send">
      <InviteGuestName v-if="!hideName" :labels="labels" :from-link="linkName" />
      <InviteRichText v-model="body" :labels="labels" :disabled="sending" @update:model-value="thanked = false" />
      <button type="submit" class="send" :disabled="!canSend">{{ labels.wishSend }}</button>
      <p v-if="!slug" class="note">{{ labels.previewOnly }}</p>
      <p v-else-if="failed" class="note error">{{ labels.sendFailed }}</p>
      <p v-else-if="thanked" class="note">{{ labels.wishThanks }}</p>
    </form>
  </div>
</template>

<style scoped>
.wishes { display: flex; flex-direction: column; align-items: center; gap: 16px; width: 100%; max-width: 30em; }
.write { display: flex; flex-direction: column; align-items: center; gap: 10px; width: 100%; }
.send {
  font: inherit;
  font-weight: 600;
  border-radius: 999px; corner-shape: round;
  padding: 10px 26px;
  cursor: pointer;
}
.send { color: var(--paper); background: var(--gold); border: 0; }
.send:disabled { opacity: 0.5; cursor: default; }
.note { margin: 0; font-size: 0.85em; opacity: 0.85; }
.note.error { color: #b3261e; opacity: 1; }
</style>
