// Each draft keeps one colour and letter, so its chip under a comment card and its own card are
// matched at a glance. Whole class names, so Tailwind finds them.

const COLORS = [
  { chip: 'bg-sky-600 text-white', ring: 'ring-sky-600/60', pressed: 'bg-sky-600 text-white border-sky-600' },
  { chip: 'bg-amber-500 text-black', ring: 'ring-amber-500/60', pressed: 'bg-amber-500 text-black border-amber-500' },
  { chip: 'bg-violet-600 text-white', ring: 'ring-violet-600/60', pressed: 'bg-violet-600 text-white border-violet-600' },
  { chip: 'bg-teal-600 text-white', ring: 'ring-teal-600/60', pressed: 'bg-teal-600 text-white border-teal-600' },
  { chip: 'bg-pink-600 text-white', ring: 'ring-pink-600/60', pressed: 'bg-pink-600 text-white border-pink-600' },
  { chip: 'bg-lime-600 text-white', ring: 'ring-lime-600/60', pressed: 'bg-lime-600 text-white border-lime-600' }
] as const

export function draftColor(key: number): (typeof COLORS)[number] {
  return COLORS[key % COLORS.length]!
}
