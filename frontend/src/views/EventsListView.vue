<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import AppDialog from '@/components/AppDialog.vue'
import AppSkeleton from '@/components/AppSkeleton.vue'
import AppSelect from '@/components/AppSelect.vue'
import AppIcon from '@/components/AppIcon.vue'
import EventForm from '@/components/EventForm.vue'
import DeleteEventDialog from '@/components/DeleteEventDialog.vue'
import AppTooltip from '@/components/AppTooltip.vue'
import { useAuthStore } from '@/stores/auth'
import { useEventsStore } from '@/stores/events'
import { can } from '@/utils/permissions'
import { AGE_PRESETS, addedAgo, matchesAge, readAgeFilter, saveAgeFilter, type AgeFilterMode } from '@/utils/eventAge'

const store = useEventsStore()
const auth = useAuthStore()
const router = useRouter()
const { t, locale } = useI18n()
const creating = ref(false)
// The event being deleted (its name typed to confirm), or none.
const deleting = ref<{ id: number; name: string } | null>(null)
const deleteOpen = ref(false)
function askDelete(e: { id: number; name: string }) {
  deleting.value = { id: e.id, name: e.name }
  deleteOpen.value = true
}
onMounted(() => store.load())

// Filter by how long ago each event was added (created_at), kept on this device. The offline list has no
// dates, so there it is hidden and every event shows.
const FILTER_KEY = 'events.ageFilter'
const ageFilter = ref(readAgeFilter(FILTER_KEY))
watch(ageFilter, (f) => saveAgeFilter(FILTER_KEY, f), { deep: true })
const now = Date.now()
const modeOptions = computed(() => [
  { value: 'all' as AgeFilterMode, label: t('events.addedAll') },
  { value: 'within' as AgeFilterMode, label: t('events.addedWithin') },
  { value: 'older' as AgeFilterMode, label: t('events.addedOlder') },
])
const createdAt = (e: object) => ('created_at' in e && typeof e.created_at === 'string' ? e.created_at : undefined)
const shown = computed(() =>
  store.fromCache ? store.events : store.events.filter((e) => matchesAge(createdAt(e), ageFilter.value, now)),
)
const filtering = computed(() => !store.fromCache && ageFilter.value.mode !== 'all')
function setDays(value: number) {
  ageFilter.value.days = Math.min(3650, Math.max(1, Math.round(value) || 1))
}
const ago = (e: object) => addedAgo(createdAt(e), now, locale.value)
</script>

<template>
  <div class="container stack">
    <div class="row">
      <h1>{{ t('events.title') }}</h1>
      <span class="spacer" />
      <button v-if="!store.fromCache && auth.isManager" class="btn-primary" @click="creating = true"><AppIcon name="plus" />{{ t('events.new') }}</button>
    </div>
    <AppDialog v-model:open="creating" :title="t('eventForm.newTitle')">
      <EventForm v-if="creating" @saved="(e) => router.push(`/events/${e.id}`)" @cancel="creating = false" />
    </AppDialog>
    <div v-if="store.fromCache" class="banner banner-info">{{ t('events.offline') }}</div>
    <div v-if="store.error" class="banner banner-danger">{{ store.error }}</div>
    <p v-if="!store.loading && !store.events.length && !store.error" class="muted">{{ t('events.empty') }}</p>
    <!-- Filter by how long ago the events were added. -->
    <div v-if="!store.fromCache && store.events.length" class="age-filter row">
      <label class="age-mode">{{ t('events.addedFilter') }} <AppSelect v-model="ageFilter.mode" :options="modeOptions" /></label>
      <template v-if="ageFilter.mode !== 'all'">
        <label class="age-days">
          {{ t('events.days') }}
          <input :value="ageFilter.days" type="number" min="1" max="3650" inputmode="numeric" @change="setDays(Number(($event.target as HTMLInputElement).value))" />
        </label>
        <div class="presets row">
          <button v-for="d in AGE_PRESETS" :key="d" type="button" class="btn-small" :class="{ active: ageFilter.days === d }" @click="setDays(d)">{{ d }}</button>
        </div>
      </template>
    </div>
    <p v-if="filtering" class="muted small">{{ t('events.showing', { n: shown.length, total: store.events.length }) }}</p>
    <p v-if="filtering && !shown.length" class="muted">
      {{ t('events.noMatch') }} <button type="button" class="btn-small" @click="ageFilter.mode = 'all'">{{ t('events.clearFilter') }}</button>
    </p>
    <div class="events" :aria-busy="store.loading && !store.events.length">
      <template v-if="store.loading && !store.events.length">
        <div v-for="i in 3" :key="i" class="card event skeleton-appear"><AppSkeleton /></div>
      </template>
      <div v-for="e in shown" :key="e.id" class="card stack event fade-in">
        <AppTooltip v-if="can(e, 'report_view')" :text="t('events.report')">
          <RouterLink class="btn btn-icon report" :to="`/events/${e.id}/report`" :aria-label="t('events.report')">
            <AppIcon name="chart" />
          </RouterLink>
        </AppTooltip>
        <div class="event-head">
          <h2>{{ e.name }}</h2>
          <div class="muted small">{{ e.date }}<span v-if="e.venue"> · {{ e.venue }}</span> · {{ e.currency }}</div>
          <div v-if="ago(e)" class="muted small added">{{ t('events.addedAgo', { ago: ago(e) }) }}</div>
        </div>
        <div class="row">
          <RouterLink v-if="can(e, 'gift_desk')" class="btn btn-primary" :to="`/events/${e.id}/desk`"><AppIcon name="gift" />{{ t('events.openDesk') }}</RouterLink>
          <RouterLink class="btn" :to="`/events/${e.id}`"><AppIcon name="settings" />{{ t('events.manage') }}</RouterLink>
          <span v-if="e.full_access && !store.fromCache" class="delete">
            <AppTooltip :text="t('events.delete')">
              <button type="button" class="btn btn-icon" :aria-label="t('events.delete')" @click="askDelete(e)"><AppIcon name="trash" /></button>
            </AppTooltip>
          </span>
        </div>
      </div>
    </div>
    <DeleteEventDialog v-if="deleting" v-model:open="deleteOpen" :event="deleting" />
  </div>
</template>

<style scoped>
/* Cards grow from 370px up to 500px; any leftover space in a row stays at the end. */
.events { display: flex; flex-wrap: wrap; gap: 12px; }
.event { position: relative; flex: 1 1 370px; min-width: min(370px, 100%); max-width: 500px; }
.report { position: absolute; top: 12px; right: 12px; width: 36px; min-height: 36px; height: 36px; border-radius: 50%; corner-shape: round; }
.delete { margin-left: auto; }
.age-filter { flex-wrap: wrap; align-items: flex-end; gap: 10px; }
.age-mode { min-width: 220px; }
.age-days input { width: 96px; }
.presets { gap: 6px; }
.presets .active { background: var(--c-primary); border-color: var(--c-primary); color: var(--c-primary-ink); }
.added { font-size: 0.8rem; }
/* Keep the title and meta clear of the absolutely positioned report button. */
.event-head { padding-right: 44px; min-width: 0; overflow-wrap: anywhere; }
</style>
