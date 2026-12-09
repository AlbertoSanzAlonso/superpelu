export type VisitHistogramBin = { visits: number; count: number }

export type VisitBracketDef = {
  id: string
  label: string
  min: number
  max: number | null
}

export type VisitBracketStat = VisitBracketDef & {
  count: number
  percentage: number
}

export type BracketPresetId = 'simple' | 'detailed' | 'perVisit'

export const BRACKET_PRESETS: {
  id: BracketPresetId
  label: string
  hint: string
  starts: number[]
}[] = [
  {
    id: 'simple',
    label: 'Simple',
    hint: '1 · 2–3 · 4 o más',
    starts: [1, 2, 4],
  },
  {
    id: 'detailed',
    label: 'Detallado',
    hint: '1 · 2–3 · 4–5 · 6–9 · 10+',
    starts: [1, 2, 4, 6, 10],
  },
  {
    id: 'perVisit',
    label: 'Por visita',
    hint: '1 · 2 · 3 · 4 · 5 o más',
    starts: [1, 2, 3, 4, 5],
  },
]

export const DEFAULT_BRACKET_PRESET: BracketPresetId = 'detailed'
export const DEFAULT_HABITUAL_MIN = 2

function pct(part: number, total: number) {
  return total > 0 ? Math.round((part / total) * 100) : 0
}

export function buildVisitBracketDefs(starts: number[]): VisitBracketDef[] {
  return starts.map((min, i) => {
    const next = starts[i + 1]
    const max = next != null ? next - 1 : null
    const id = max == null ? `${min}+` : min === max ? `${min}` : `${min}-${max}`
    const label =
      max == null
        ? `${min} o más`
        : min === max
          ? `${min} cita${min === 1 ? '' : 's'}`
          : `${min}–${max} citas`
    return { id, label, min, max }
  })
}

export function applyVisitBrackets(
  histogram: VisitHistogramBin[],
  starts: number[],
): VisitBracketStat[] {
  const total = histogram.reduce((sum, b) => sum + b.count, 0)
  return buildVisitBracketDefs(starts).map((def) => {
    const count = histogram.reduce((sum, bin) => {
      if (bin.visits < def.min) return sum
      if (def.max != null && bin.visits > def.max) return sum
      return sum + bin.count
    }, 0)
    return { ...def, count, percentage: pct(count, total) }
  })
}

export function countHabitualCustomers(
  histogram: VisitHistogramBin[],
  habitualMin: number,
): { customers: number; percentage: number; total: number } {
  const total = histogram.reduce((sum, b) => sum + b.count, 0)
  const customers = histogram.reduce(
    (sum, b) => (b.visits >= habitualMin ? sum + b.count : sum),
    0,
  )
  return { customers, percentage: pct(customers, total), total }
}

export function presetIdFromStarts(starts: number[]): BracketPresetId | null {
  const key = starts.join(',')
  return BRACKET_PRESETS.find((p) => p.starts.join(',') === key)?.id ?? null
}
