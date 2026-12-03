<!--
  Deleting an event: the organizer types the event's name to confirm, and only then can delete it. The delete
  is soft: the event (its guests, gifts and invite) is kept but hidden from everyone, its invitation link stops
  working, and the platform admin can restore it. Emits `deleted` once done.
-->
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { errorMessage } from '@/api/http'
import AppDialog from '@/components/AppDialog.vue'
import { useEventsStore } from '@/stores/events'

const props = defineProps<{ event: { id: number; name: string } }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ deleted: [] }>()
const { t } = useI18n()
const store = useEventsStore()

const typed = ref('')
const busy = ref(false)
const error = ref<string | null>(null)
/** The confirm button works only once the name is typed exactly (spaces around it aside). */
const matches = computed(() => typed.value.trim() !== '' && typed.value.trim() === props.event.name.trim())

watch(open, (isOpen) => {
  if (isOpen) {
    typed.value = ''
    error.value = null
  }
})

async function confirm() {
  if (!matches.value || busy.value) return
  busy.value = true
  error.value = null
  try {
    await store.remove(props.event.id, typed.value.trim())
    open.value = false
    emit('deleted')
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AppDialog v-model:open="open" :title="t('events.deleteTitle')" size="sm">
    <form class="stack" @submit.prevent="confirm">
      <p class="small">{{ t('events.deleteHint') }}</p>
      <label>
        {{ t('events.typeName', { name: event.name }) }}
        <input v-model="typed" :placeholder="event.name" autocomplete="off" spellcheck="false" data-testid="confirm-name" />
      </label>
      <p v-if="error" class="field-error" role="alert">{{ error }}</p>
      <div class="row actions">
        <button type="button" class="btn" @click="open = false">{{ t('common.cancel') }}</button>
        <button type="submit" class="btn-danger" :disabled="!matches || busy" data-testid="confirm-delete">{{ t('events.delete') }}</button>
      </div>
    </form>
  </AppDialog>
</template>

<style scoped>
.actions { justify-content: flex-end; gap: 8px; }
</style>
