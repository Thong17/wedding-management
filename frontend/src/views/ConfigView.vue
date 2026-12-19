<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import OpeningList from '@/components/config/OpeningList.vue'

/**
 * Config (platform admin): the platform's own settings, one tab each. The tab is in the address (?tab=…), so
 * a link or a reload lands on it. Today: the library of opening animations for invitations.
 */
const TABS = ['openings'] as const
type Tab = (typeof TABS)[number]

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const tab = computed<Tab>(() => (TABS as readonly string[]).includes(String(route.query.tab)) ? (route.query.tab as Tab) : 'openings')
const choose = (next: Tab) => router.replace({ query: { ...route.query, tab: next } })
</script>

<template>
  <div class="container stack">
    <h1>{{ t('config.title') }}</h1>
    <div class="tabs" role="tablist">
      <button v-for="name in TABS" :key="name" role="tab" :aria-selected="tab === name" :class="{ active: tab === name }" @click="choose(name)">
        {{ t(`config.tabs.${name}`) }}
      </button>
    </div>
    <OpeningList v-if="tab === 'openings'" />
  </div>
</template>
