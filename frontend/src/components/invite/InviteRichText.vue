<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { MAX_WISH } from '@/invite/config'
import type { InviteLabels } from '@/invite/labels'
import { safeWish, wishText } from '@/invite/richtext'

/**
 * A wish being written: a small editor with Bold, Italic, Underline and a bullet list (the browser's own
 * editing, so its shortcuts work too). Pasted text arrives plain. `v-model` is its HTML, kept to the tags a
 * wish may have (invite/richtext.ts); the count under it is its characters of text, out of MAX_WISH.
 */
const props = defineProps<{ modelValue: string; labels: InviteLabels; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [html: string] }>()

const editor = ref<HTMLDivElement | null>(null)
const length = computed(() => wishText(props.modelValue).length)
const active = ref<Record<string, boolean>>({})

function changed() {
  const el = editor.value
  if (!el) return
  // An editor emptied by the browser can keep a stray <br>: nothing written is "".
  const html = el.textContent?.trim() || el.querySelector('li') ? safeWish(el.innerHTML) : ''
  emit('update:modelValue', html)
  refresh()
}
function refresh() {
  active.value = Object.fromEntries(['bold', 'italic', 'underline', 'insertUnorderedList'].map((c) => [c, safeState(c)]))
}
function safeState(command: string) {
  try {
    return document.queryCommandState(command)
  } catch {
    return false
  }
}
function format(command: string) {
  if (props.disabled) return
  editor.value?.focus()
  document.execCommand(command)
  changed()
}
function paste(event: ClipboardEvent) {
  event.preventDefault()
  const text = event.clipboardData?.getData('text/plain') ?? ''
  document.execCommand('insertText', false, text)
}
// The editor holds what's written; from outside it is only ever cleared (after sending).
watch(
  () => props.modelValue,
  (html) => {
    if (html === '' && editor.value && editor.value.innerHTML !== '') editor.value.innerHTML = ''
  },
)
onMounted(() => {
  if (editor.value) editor.value.innerHTML = safeWish(props.modelValue)
})
const tools = computed(() => [
  { command: 'bold', label: props.labels.bold, mark: 'B', style: 'font-weight: 700' },
  { command: 'italic', label: props.labels.italic, mark: 'I', style: 'font-style: italic' },
  { command: 'underline', label: props.labels.underline, mark: 'U', style: 'text-decoration: underline' },
  { command: 'insertUnorderedList', label: props.labels.bulletList, mark: '•', style: '' },
])
</script>

<template>
  <div class="rich" :class="{ over: length > MAX_WISH, disabled }">
    <div class="tools" role="toolbar">
      <button
        v-for="tool in tools"
        :key="tool.command"
        type="button"
        :class="{ on: active[tool.command] }"
        :aria-label="tool.label"
        :title="tool.label"
        :aria-pressed="!!active[tool.command]"
        :disabled="disabled"
        @mousedown.prevent
        @click="format(tool.command)"
      >
        <span :style="tool.style">{{ tool.mark }}</span>
      </button>
    </div>
    <div
      ref="editor"
      class="area"
      :contenteditable="disabled ? 'false' : 'true'"
      role="textbox"
      aria-multiline="true"
      :aria-label="labels.wishPlaceholder"
      :data-placeholder="labels.wishPlaceholder"
      :class="{ empty: !modelValue }"
      @input="changed"
      @keyup="refresh"
      @mouseup="refresh"
      @paste="paste"
    />
    <p class="length" aria-live="polite">{{ length }} / {{ MAX_WISH }}</p>
  </div>
</template>

<style scoped>
.rich {
  width: 100%;
  border: 1px solid color-mix(in srgb, var(--gold) 60%, transparent);
  border-radius: 12px;
  background: color-mix(in srgb, var(--paper) 70%, transparent);
  text-align: start;
}
.rich.over { border-color: #b3261e; }
.tools { display: flex; gap: 2px; padding: 4px; border-bottom: 1px solid color-mix(in srgb, var(--gold) 30%, transparent); }
.tools button {
  font: inherit;
  min-width: 34px;
  min-height: 32px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: var(--ink);
  cursor: pointer;
}
.tools button.on { background: color-mix(in srgb, var(--gold) 25%, transparent); }
.area { min-height: 96px; max-height: 260px; overflow-y: auto; padding: 10px 12px; outline: none; line-height: 1.6; color: var(--ink); }
.area.empty::before { content: attr(data-placeholder); opacity: 0.5; pointer-events: none; }
.area :deep(ul), .area :deep(ol) { margin: 0.2em 0; padding-inline-start: 1.4em; }
.area :deep(p) { margin: 0; }
.length { margin: 0; padding: 0 12px 6px; font-size: 0.75em; text-align: end; opacity: 0.7; }
.over .length { color: #b3261e; opacity: 1; }
.disabled { opacity: 0.7; }
</style>
