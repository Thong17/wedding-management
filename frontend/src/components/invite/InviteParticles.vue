<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ParticleKind } from '@/invite/config'

/**
 * Particles drifting on a canvas filling the parent, in `color`, of the shapes in `kinds` (mixed evenly, each
 * moving its own way): glowing sparks rising, gold confetti tumbling down (with glints of glitter), flower
 * petals drifting down and turning, stars twinkling as they rise, or soft snow falling. `burst` speeds them
 * up and brightens them (while the invitation opens). `scale` makes them bigger (behind the open card,
 * where they glow through the paper). Paused while off screen or in a hidden tab; a handful of still ones
 * with "reduce motion".
 */
const props = withDefaults(
  defineProps<{ color?: string; count?: number; burst?: boolean; scale?: number; kinds?: ParticleKind[] }>(),
  { color: '#e8c873', count: 70, burst: false, scale: 1, kinds: () => ['glow'] },
)

const canvas = ref<HTMLCanvasElement | null>(null)
interface Spark { kind: ParticleKind; x: number; y: number; r: number; vy: number; vx: number; phase: number; speed: number; flake: boolean }
let sparks: Spark[] = []
let frame = 0
let visible = true
let observer: IntersectionObserver | null = null
let resizeObserver: ResizeObserver | null = null
const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
let width = 0
let height = 0
let energy = 1 // eases toward 1 (calm) or 3.5 (burst)
let sets = 0

// Confetti, petals and snow fall from the top; sparks and stars rise from the bottom.
const falls = (kind: ParticleKind) => kind === 'confetti' || kind === 'petals' || kind === 'snow'
// How each shape moves: its speed, its sway, and how fast it turns or twinkles.
const MOTION: Record<ParticleKind, { speed: number; sway: number; turn: number; size: number }> = {
  glow: { speed: 1, sway: 0.15, turn: 1, size: 1 },
  confetti: { speed: 1, sway: 0.3, turn: 2, size: 1 },
  petals: { speed: 0.7, sway: 0.7, turn: 1.2, size: 1.8 },
  stars: { speed: 0.45, sway: 0.1, turn: 1.4, size: 1.5 },
  snow: { speed: 0.6, sway: 0.4, turn: 0.8, size: 1 },
}
function spawn(anywhere: boolean, kind: ParticleKind): Spark {
  const confetti = kind === 'confetti'
  return {
    kind,
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : falls(kind) ? -10 : height + 10,
    r: (0.6 + Math.random() * 2.2) * props.scale * MOTION[kind].size,
    vy: 0.15 + Math.random() * 0.45,
    vx: (Math.random() - 0.5) * 0.2,
    phase: Math.random() * Math.PI * 2,
    speed: 0.01 + Math.random() * 0.03,
    // Confetti: most are flakes, the rest glints of glitter (drawn like the sparks).
    flake: confetti && Math.random() < 0.7,
  }
}

/** The canvas at its box's size; the particles already there keep their places (in proportion). */
/**
 * The canvas at its size, the particles moved with it. Its first real size (it may have had none at first,
 * hidden or not laid out yet) brings a new set spread over it, rather than all of them at its corner: true then.
 */
function fit(): boolean {
  const el = canvas.value
  if (!el) return false
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const [w, h] = [el.clientWidth, el.clientHeight]
  if (w === width && h === height && el.width === Math.max(1, Math.round(w * dpr))) return false
  const hadSize = !!(width && height)
  if (hadSize) for (const s of sparks) Object.assign(s, { x: (s.x / width) * w, y: (s.y / height) * h })
  width = w
  height = h
  el.width = Math.max(1, Math.round(width * dpr))
  el.height = Math.max(1, Math.round(height * dpr))
  el.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0)
  if (!hadSize && width && height) {
    newSet()
    return true
  }
  if (reduced) draw()
  return false
}
/** A new set of particles (at first, and when how many, how big or which shapes change). */
function resize() {
  if (!fit()) newSet()
}
function newSet() {
  const n = reduced ? Math.min(14, props.count) : props.count
  const kinds = props.kinds.length ? props.kinds : (['glow'] as ParticleKind[])
  sparks = Array.from({ length: n }, (_, i) => spawn(true, kinds[i % kinds.length]))
  if (canvas.value) canvas.value.dataset.sets = String(++sets) // how many sets so far (for tests and debugging)
  if (reduced) draw()
}

function draw() {
  const ctx = canvas.value?.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, width, height)
  energy += ((props.burst ? 3.5 : 1) - energy) * 0.05
  for (const s of sparks) {
    const down = falls(s.kind)
    const motion = MOTION[s.kind]
    if (!reduced) {
      s.y += (down ? 1 : -1) * s.vy * motion.speed * energy
      s.x += s.vx * energy + Math.sin(s.phase) * motion.sway
      s.phase += s.speed * motion.turn
      if (down ? s.y > height + 12 : s.y < -12) Object.assign(s, spawn(false, s.kind))
    }
    if (s.flake) {
      drawFlake(ctx, s)
      continue
    }
    if (s.kind === 'petals') {
      drawPetal(ctx, s)
      continue
    }
    if (s.kind === 'stars') {
      drawStar(ctx, s)
      continue
    }
    if (s.kind === 'snow') {
      drawSnow(ctx, s)
      continue
    }
    const twinkle = 0.45 + 0.55 * Math.abs(Math.sin(s.phase))
    const glow = s.r * (4 + energy)
    const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, glow)
    g.addColorStop(0, hexA(props.color, Math.min(1, twinkle * (0.55 + energy * 0.12))))
    g.addColorStop(0.35, hexA(props.color, twinkle * 0.18))
    g.addColorStop(1, hexA(props.color, 0))
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(s.x, s.y, glow, 0, Math.PI * 2)
    ctx.fill()
  }
}

/** A confetti flake: a small gold rectangle tumbling (turning, and flipping so it narrows and catches the light). */
function drawFlake(ctx: CanvasRenderingContext2D, s: Spark) {
  const flip = Math.cos(s.phase * 1.7)
  ctx.save()
  ctx.translate(s.x, s.y)
  ctx.rotate(s.phase)
  ctx.scale(1, Math.max(0.12, Math.abs(flip)))
  ctx.fillStyle = hexA(props.color, 0.45 + 0.45 * Math.abs(flip))
  ctx.fillRect(-s.r * 1.6, -s.r * 0.8, s.r * 3.2, s.r * 1.6)
  ctx.restore()
}

/** A petal: a soft teardrop turning as it falls, lighter at its tip, flipping so it narrows. */
function drawPetal(ctx: CanvasRenderingContext2D, s: Spark) {
  const flip = Math.cos(s.phase * 1.3)
  const r = s.r * 1.6
  ctx.save()
  ctx.translate(s.x, s.y)
  ctx.rotate(s.phase * 0.8)
  ctx.scale(Math.max(0.25, Math.abs(flip)), 1)
  const g = ctx.createLinearGradient(0, -r, 0, r)
  g.addColorStop(0, hexA(props.color, 0.95))
  g.addColorStop(1, hexA(props.color, 0.55))
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.moveTo(0, -r)
  ctx.bezierCurveTo(r * 0.9, -r * 0.5, r * 0.7, r * 0.7, 0, r)
  ctx.bezierCurveTo(-r * 0.7, r * 0.7, -r * 0.9, -r * 0.5, 0, -r)
  ctx.fill()
  ctx.restore()
}

/** A star: a four-pointed glint with a soft glow, twinkling. */
function drawStar(ctx: CanvasRenderingContext2D, s: Spark) {
  const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(s.phase))
  const r = s.r * (1.6 + twinkle)
  const glow = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 1.6)
  glow.addColorStop(0, hexA(props.color, twinkle * 0.35))
  glow.addColorStop(1, hexA(props.color, 0))
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(s.x, s.y, r * 1.6, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = hexA(props.color, Math.min(1, twinkle + 0.15))
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4
    const reach = i % 2 ? r * 0.22 : r
    ctx.lineTo(s.x + Math.sin(angle) * reach, s.y - Math.cos(angle) * reach)
  }
  ctx.closePath()
  ctx.fill()
}

/** A snowflake: a soft round flake, brightest in its middle. */
function drawSnow(ctx: CanvasRenderingContext2D, s: Spark) {
  const r = s.r * 1.3
  const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r)
  g.addColorStop(0, hexA(props.color, 0.9))
  g.addColorStop(0.6, hexA(props.color, 0.45))
  g.addColorStop(1, hexA(props.color, 0))
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(s.x, s.y, r, 0, Math.PI * 2)
  ctx.fill()
}

function loop() {
  frame = requestAnimationFrame(loop)
  if (visible && !document.hidden) draw()
}

function hexA(hex: string, alpha: number) {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha.toFixed(3)})`
}

onMounted(() => {
  resize()
  if (typeof ResizeObserver !== 'undefined' && canvas.value) {
    resizeObserver = new ResizeObserver(() => fit()) // a size change (a phone's bars sliding away) keeps them
    resizeObserver.observe(canvas.value)
  }
  if (typeof IntersectionObserver !== 'undefined' && canvas.value) {
    observer = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting))
    observer.observe(canvas.value)
  }
  if (!reduced) loop()
})
// Spawned afresh only when how many, how big or which shapes really change: compared as one string (a new
// array each time would differ on every redraw of the page, which passes a new `kinds` list each time).
watch(() => `${props.count}|${props.scale}|${props.kinds.join()}`, resize)
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  observer?.disconnect()
  resizeObserver?.disconnect()
})
</script>

<template>
  <canvas ref="canvas" class="particles" aria-hidden="true" />
</template>

<style scoped>
.particles { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
</style>
