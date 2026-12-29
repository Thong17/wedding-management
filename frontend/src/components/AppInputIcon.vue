<script setup lang="ts">
/**
 * A text box with a small icon at its left (what it holds), easier to spot among many fields:
 *   <AppInputIcon icon="map-pin"><input v-model="address" /></AppInputIcon>
 * The input stays the slot's own (its v-model, attributes and label work as before); the icon is muted, and in
 * the accent colour while the box is in use (as AppSelect's).
 */
import AppIcon, { type IconName } from '@/components/AppIcon.vue'

defineProps<{ icon: IconName }>()
</script>

<template>
  <span class="app-input-icon">
    <AppIcon :name="icon" :size="16" class="lead" />
    <slot />
  </span>
</template>

<style>
.app-input-icon { position: relative; display: block; width: 100%; }
.app-input-icon > .lead {
  position: absolute;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--c-muted);
  pointer-events: none;
  transition: color 0.15s;
}
.app-input-icon:focus-within > .lead { color: var(--c-primary); }
.app-input-icon > input { padding-left: 38px; }
</style>
