<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { COVER_PX, MAX_COVER_TEXT, coverPx, safeCoverText } from '@/invite/richtext'

/**
 * The cover description's text editor (the designer): bold, italic, underline, alignment, a text size in pixels,
 * colour, bullet and numbered lists and a decorative line, with the browser's own editing (so its shortcuts work too); pasted
 * text arrives plain. `v-model` is its HTML, kept to what the cover may show (invite/richtext.ts safeCoverText,
 * and the server's clean_cover_text). `ink` and `gold`: the cover's text colour and the accent, offered first.
 * `v-model:size`: the whole description's size in pixels; the size menu sets it, or the size of the words selected.
 * The default slot: more of the description's settings, as a second row of the toolbar.
 */
const props = defineProps<{ modelValue: string; size: number; ink: string; gold: string; placeholder?: string }>()
const emit = defineEmits<{ 'update:modelValue': [html: string]; 'update:size': [px: number] }>()
const { t } = useI18n()

const editor = ref<HTMLDivElement | null>(null)
const active = ref<Record<string, boolean>>({})
const colour = ref('#c9a24a')
const here = ref<number | null>(null) // the size of the words at the cursor, when they have their own
let saved: Range | null = null // the selection in the editor: the size menu takes the focus away from it
let emitted = '' // what was last sent out: a value coming back is this one, not a new text to load
const length = computed(() => textOf(props.modelValue))
const textOf = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body.textContent?.length ?? 0

function changed() {
  const el = editor.value
  if (!el) return
  emitted = safeCoverText(el.innerHTML)
  emit('update:modelValue', emitted)
  refresh()
}
const STATES = ['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList', 'justifyLeft', 'justifyCenter', 'justifyRight']
function refresh() {
  active.value = Object.fromEntries(STATES.map((c) => [c, safeState(c)]))
  const selection = document.getSelection()
  const range = selection && selection.rangeCount ? selection.getRangeAt(0) : null
  if (range && editor.value?.contains(range.commonAncestorContainer)) saved = range.cloneRange()
  here.value = saved ? (sizedAt(saved.startContainer)?.px ?? null) : null
}
// The nearest words with their own size around a point of the editor.
function sizedAt(node: Node | null) {
  for (let n: Node | null = node; n && n !== editor.value; n = n.parentNode) {
    const px = n instanceof Element ? coverPx(n) : null
    if (px) return { element: n as HTMLElement, px }
  }
  return null
}
function safeState(command: string) {
  try {
    return document.queryCommandState(command)
  } catch {
    return false
  }
}
function run(command: string, value?: string) {
  editor.value?.focus()
  try {
    document.execCommand('styleWithCSS', false, 'false') // <font size / color>: read by the allow-list
  } catch {
    // not offered: the styles are read too
  }
  document.execCommand(command, false, value)
  changed()
}
// The size menu: the words selected get their own size (wrapped as a span with --fs); at a cursor in words that have
// their own size, those words change; anywhere else, the whole description.
function setSize(px: number) {
  const el = editor.value
  const range = saved
  if (!el || !range || !el.contains(range.commonAncestorContainer)) return emit('update:size', px)
  if (range.collapsed) {
    const sized = sizedAt(range.startContainer)
    if (!sized) return emit('update:size', px)
    sized.element.style.setProperty('--fs', String(px))
    return changed()
  }
  el.focus()
  const selection = document.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  try {
    document.execCommand('styleWithCSS', false, 'false')
  } catch {
    // not offered: the browser's own size is read below either way
  }
  document.execCommand('fontSize', false, '7') // marks the words (size 7), each mark then becomes a span of this size
  const spans: HTMLSpanElement[] = []
  for (const mark of Array.from(el.querySelectorAll<HTMLElement>('font[size="7"], span[style*="xxx-large"]'))) {
    const span = document.createElement('span')
    const markColour = mark.getAttribute('color') || mark.style.color
    if (markColour) span.style.color = markColour
    span.style.setProperty('--fs', String(px))
    span.append(...Array.from(mark.childNodes))
    span.querySelectorAll<HTMLElement>('[style*="--fs"]').forEach((inner) => inner.style.removeProperty('--fs')) // this size, all through
    mark.replaceWith(span)
    spans.push(span)
  }
  if (spans.length) {
    const chosen = document.createRange()
    const last = spans[spans.length - 1]!
    chosen.setStart(spans[0]!, 0) // inside the words: the menu then shows their size
    chosen.setEnd(last, last.childNodes.length)
    selection?.removeAllRanges()
    selection?.addRange(chosen)
  }
  changed()
}
const sizeShown = computed(() => here.value ?? props.size)
const sizeOptions = computed(() => [...new Set([...COVER_PX, sizeShown.value])].sort((a, b) => a - b))
function paste(event: ClipboardEvent) {
  event.preventDefault()
  document.execCommand('insertText', false, event.clipboardData?.getData('text/plain') ?? '')
}
function load(html: string) {
  if (editor.value) editor.value.innerHTML = safeCoverText(html)
  emitted = html
}
// Another text from outside (the other language, or a reset): shown; our own value coming back is left as typed.
watch(
  () => props.modelValue,
  (html) => html !== emitted && load(html),
)
onMounted(() => load(props.modelValue))

const marks = computed(() => [
  { command: 'bold', label: t('invite.richText.bold'), mark: 'B', style: 'font-weight: 700' },
  { command: 'italic', label: t('invite.richText.italic'), mark: 'I', style: 'font-style: italic' },
  { command: 'underline', label: t('invite.richText.underline'), mark: 'U', style: 'text-decoration: underline' },
])
// Lines drawn as small icons: alignment, lists, the decorative line.
const ALIGN = { justifyLeft: 'M3 6h18M3 10h12M3 14h18M3 18h12', justifyCenter: 'M3 6h18M6 10h12M3 14h18M6 18h12', justifyRight: 'M3 6h18M9 10h12M3 14h18M9 18h12' }
const aligns = computed(() =>
  (['justifyLeft', 'justifyCenter', 'justifyRight'] as const).map((command) => ({ command, label: t(`invite.richText.${command}`), path: ALIGN[command] })),
)
</script>

<template>
  <div class="cover-text" :class="{ over: length > MAX_COVER_TEXT }">
    <div class="tools" role="toolbar" :aria-label="t('invite.richText.tools')">
      <button
        v-for="tool in marks"
        :key="tool.command"
        type="button"
        :class="{ on: active[tool.command] }"
        :aria-label="tool.label"
        :title="tool.label"
        :aria-pressed="!!active[tool.command]"
        @mousedown.prevent
        @click="run(tool.command)"
      >
        <span :style="tool.style">{{ tool.mark }}</span>
      </button>
      <span class="sep" />
      <button
        v-for="tool in aligns"
        :key="tool.command"
        type="button"
        :class="{ on: active[tool.command] }"
        :aria-label="tool.label"
        :title="tool.label"
        :aria-pressed="!!active[tool.command]"
        @mousedown.prevent
        @click="run(tool.command)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="tool.path" /></svg>
      </button>
      <span class="sep" />
      <select class="size-menu" :value="sizeShown" :aria-label="t('invite.richText.size')" :title="t('invite.richText.size')" @change="setSize(Number(($event.target as HTMLSelectElement).value))">
        <option v-for="px in sizeOptions" :key="px" :value="px">{{ px }} px</option>
      </select>
      <span class="sep" />
      <button type="button" class="swatch" :style="{ background: ink }" :aria-label="t('invite.richText.colourInk')" :title="t('invite.richText.colourInk')" @mousedown.prevent @click="run('foreColor', ink)" />
      <button type="button" class="swatch" :style="{ background: gold }" :aria-label="t('invite.richText.colourGold')" :title="t('invite.richText.colourGold')" @mousedown.prevent @click="run('foreColor', gold)" />
      <label class="pick" :title="t('invite.richText.colourPick')">
        <input v-model="colour" type="color" :aria-label="t('invite.richText.colourPick')" @mousedown.stop />
      </label>
      <button type="button" class="apply" :style="{ color: colour }" :aria-label="t('invite.richText.colourApply')" :title="t('invite.richText.colourApply')" @mousedown.prevent @click="run('foreColor', colour)">A</button>
      <span class="sep" />
      <button
        type="button"
        :class="{ on: active.insertUnorderedList }"
        :aria-label="t('invite.richText.bullets')"
        :title="t('invite.richText.bullets')"
        :aria-pressed="!!active.insertUnorderedList"
        @mousedown.prevent
        @click="run('insertUnorderedList')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h12M9 12h12M9 18h12" /><circle cx="4.5" cy="6" r="1.3" /><circle cx="4.5" cy="12" r="1.3" /><circle cx="4.5" cy="18" r="1.3" /></svg>
      </button>
      <button
        type="button"
        :class="{ on: active.insertOrderedList }"
        :aria-label="t('invite.richText.numbers')"
        :title="t('invite.richText.numbers')"
        :aria-pressed="!!active.insertOrderedList"
        @mousedown.prevent
        @click="run('insertOrderedList')"
      >
        <span class="num">1.</span>
      </button>
      <button type="button" :aria-label="t('invite.richText.line')" :title="t('invite.richText.line')" @mousedown.prevent @click="run('insertHorizontalRule')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h7M15 12h7" /><path d="M12 9l3 3-3 3-3-3z" class="fill" /></svg>
      </button>
      <!-- The whole description's settings (its place, width, line height, font), from the designer. -->
      <div v-if="$slots.default" class="row"><slot /></div>
    </div>
    <div
      ref="editor"
      :style="{ fontSize: `${size}px` }"
      class="area"
      contenteditable="true"
      role="textbox"
      aria-multiline="true"
      :aria-label="placeholder"
      :data-placeholder="placeholder"
      :class="{ empty: !modelValue }"
      @input="changed"
      @keyup="refresh"
      @mouseup="refresh"
      @blur="refresh"
      @paste="paste"
    />
    <p class="length" aria-live="polite">{{ length }} / {{ MAX_COVER_TEXT }}</p>
  </div>
</template>

<style scoped>
.cover-text { width: 100%; border: 1px solid var(--c-border); border-radius: 12px; background: var(--c-surface); text-align: start; }
.cover-text.over { border-color: #b3261e; }
.tools { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; padding: 4px; border-bottom: 1px solid var(--c-border); }
.tools button {
  font: inherit;
  min-width: 32px;
  min-height: 30px;
  padding: 0 4px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: var(--c-text);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.tools button:hover { background: var(--c-bg); }
.tools button.on { background: var(--c-primary-soft); color: var(--c-primary); }
.tools svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
.tools svg circle, .tools svg .fill { fill: currentColor; stroke: none; }
/* The size menu, compact (16px text: an iPhone zooms into a smaller field). */
.cover-text .tools select.size-menu { width: auto; min-height: 0; height: 32px; padding: 0 4px; margin: 0 2px; border-radius: 8px; cursor: pointer; }
/* The second row: the designer's settings (their look is the designer's). */
.row { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 6px 4px 2px; margin-top: 2px; border-top: 1px dashed var(--c-border); }
.tools .num { font-size: 0.85rem; font-weight: 700; }
.tools .swatch { min-width: 22px; width: 22px; min-height: 22px; height: 22px; padding: 0; margin: 0 2px; border-radius: 50%; border: 1px solid var(--c-border); }
.tools .apply { font-weight: 800; text-shadow: 0 0 1px rgb(0 0 0 / 0.4); }
.pick { display: inline-flex; margin: 0 0 0 2px; }
.pick input { width: 26px; height: 26px; min-height: 0; padding: 0; border: 0; background: none; cursor: pointer; }
.sep { width: 1px; align-self: stretch; margin: 4px 3px; background: var(--c-border); }
/* The writing area: dark, as the cover mostly is, so light and gold words show as they will there. */
.area {
  min-height: 90px;
  max-height: 260px;
  overflow-y: auto;
  margin: 8px;
  padding: 14px 16px;
  border-radius: 10px;
  outline: none;
  line-height: 1.6;
  background: #141113;
  color: #f6efe3;
}
.area:focus { box-shadow: 0 0 0 2px var(--c-primary-soft); }
.area.empty::before { content: attr(data-placeholder); opacity: 0.5; pointer-events: none; }
.area :deep(ul), .area :deep(ol) { margin: 0.2em 0; padding-inline-start: 1.4em; }
.area :deep(p) { margin: 0; }
.area :deep(.al-left) { text-align: left; }
.area :deep(.al-center) { text-align: center; }
.area :deep(.al-right) { text-align: right; }
.area :deep(.sz-s) { font-size: 0.8em; }
.area :deep(.sz-l) { font-size: 1.3em; }
.area :deep(.sz-xl) { font-size: 1.7em; }
.area :deep([style*='--fs']) { font-size: calc(var(--fs) * 1px); }
.area :deep(hr) { border: 0; height: 1px; margin: 0.6em 10%; background: #c9a24a; }
.length { margin: 0; padding: 0 12px 6px; font-size: 0.75em; text-align: end; opacity: 0.7; }
.over .length { color: #b3261e; opacity: 1; }
</style>
