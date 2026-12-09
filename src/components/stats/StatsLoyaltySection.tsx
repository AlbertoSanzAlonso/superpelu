import { useEffect, useMemo, useState } from 'react'
import { typography } from '@/styles/typography'
import type { StatsResponse } from '@/lib/api/admin'
import {
  applyVisitBrackets,
  BRACKET_PRESETS,
  countHabitualCustomers,
  DEFAULT_BRACKET_PRESET,
  type BracketPresetId,
} from '@/lib/stats/visitBrackets'

const STATS_PRESET_KEY = 'superpelu-stats-bracket-preset'

const cardClass = 'rounded border border-gold/15 bg-white p-4'
const kpiClass = 'rounded border border-gold/15 bg-cream/40 p-3 text-center'
const tableHeaderClass =
  'border-b border-gold/15 px-3 py-2 text-left text-xs font-medium text-charcoal-muted uppercase tracking-wider'
const tableCellClass = 'border-b border-gold/15 px-3 py-2 text-sm text-charcoal'
const selectClass =
  'h-9 w-full cursor-pointer border border-gold/30 bg-white px-2.5 font-sans text-sm text-charcoal outline-none focus:border-gold'
const presetBtnClass =
  'cursor-pointer rounded border px-3 py-2 text-left outline-none transition-colors focus:ring-1 focus:ring-gold/40'

function PercentBar({
  label,
  count,
  percentage,
}: {
  label: string
  count: number
  percentage: number
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-24 shrink-0 text-sm text-charcoal">{label}</span>
      <div className="h-6 flex-1 rounded-sm bg-charcoal/5">
        <div className="h-full rounded-sm bg-gold" style={{ width: `${percentage}%` }} />
      </div>
      <span className="w-12 text-right text-xs tabular-nums text-charcoal-muted">{count}</span>
      <span className="w-12 text-right text-sm font-medium tabular-nums text-charcoal">
        {percentage}%
      </span>
    </div>
  )
}

function readPreset(): BracketPresetId {
  try {
    const raw = localStorage.getItem(STATS_PRESET_KEY)
    if (BRACKET_PRESETS.some((p) => p.id === raw)) return raw as BracketPresetId
  } catch {
    /* ignore */
  }
  return DEFAULT_BRACKET_PRESET
}

type Props = {
  data: StatsResponse
  habitualMin: number
  onHabitualMinChange: (habitualMin: number) => void
  recurringLoading?: boolean
  onSelectService: (service: { id: string; name: string }) => void
}

export function StatsLoyaltySection({
  data,
  habitualMin,
  onHabitualMinChange,
  recurringLoading = false,
  onSelectService,
}: Props) {
  const [presetId, setPresetId] = useState<BracketPresetId>(readPreset)
  const preset = BRACKET_PRESETS.find((p) => p.id === presetId) ?? BRACKET_PRESETS[1]

  const visitBrackets = useMemo(
    () => applyVisitBrackets(data.visitHistogram ?? [], preset.starts),
    [data.visitHistogram, preset.starts],
  )

  const habitual = useMemo(
    () => countHabitualCustomers(data.visitHistogram ?? [], habitualMin),
    [data.visitHistogram, habitualMin],
  )

  useEffect(() => {
    localStorage.setItem(STATS_PRESET_KEY, presetId)
  }, [presetId])

  return (
    <section className="space-y-4 rounded border border-gold/20 bg-cream/25 p-4 md:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className={`${typography.label} text-gold`}>Clientes habituales</h2>
          <p className={`${typography.caption} text-charcoal-muted`}>
            Frecuencia de visitas y servicios que más se repiten. El resto de la página no usa estas
            opciones.
          </p>
        </div>
        <label className="block min-w-[9rem]">
          <span className={`${typography.caption} mb-0.5 block text-[11px]`}>
            Habitual desde
          </span>
          <select
            value={habitualMin}
            onChange={(e) =>
              onHabitualMinChange(Math.max(2, Math.floor(Number(e.target.value)) || 2))
            }
            className={selectClass}
          >
            {[2, 3, 4, 5, 6, 8, 10].map((n) => (
              <option key={n} value={n}>
                ≥ {n} citas
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className={kpiClass}>
          <p className="text-xl font-bold tabular-nums text-gold">{habitual.total}</p>
          <p className="text-xs text-charcoal-muted">Clientes que reservaron</p>
        </div>
        <div className={kpiClass}>
          <p className="text-xl font-bold tabular-nums text-gold">{habitual.percentage}%</p>
          <p className="text-xs text-charcoal-muted">
            Habituales ≥{habitualMin} ({habitual.customers})
          </p>
        </div>
        <div className={`${kpiClass} col-span-2 sm:col-span-1`}>
          <p className="text-xl font-bold tabular-nums text-gold">
            {data.recurringServices[0]?.percentage ?? 0}%
          </p>
          <p className="text-xs text-charcoal-muted">
            Mejor recurrencia
            {data.recurringServices[0] ? `: ${data.recurringServices[0].name}` : ''}
          </p>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className={cardClass}>
          <h3 className={`${typography.label} mb-1`}>Frecuencia de visitas</h3>
          <p className={`${typography.caption} mb-3 text-charcoal-muted`}>
            Elige cómo agrupar las visitas.
          </p>

          <div className="mb-4 grid gap-2 sm:grid-cols-3">
            {BRACKET_PRESETS.map((p) => {
              const active = p.id === presetId
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`${presetBtnClass} ${
                    active
                      ? 'border-gold bg-gold/10 text-charcoal'
                      : 'border-gold/20 bg-cream/30 text-charcoal-muted hover:border-gold/40'
                  }`}
                  onClick={() => setPresetId(p.id)}
                  aria-pressed={active}
                >
                  <span className="block text-sm font-medium text-charcoal">{p.label}</span>
                  <span className="mt-0.5 block text-[11px] leading-snug">{p.hint}</span>
                </button>
              )
            })}
          </div>

          {habitual.total === 0 ? (
            <p className={`${typography.caption} text-charcoal-muted`}>Sin datos.</p>
          ) : (
            <div className="space-y-2">
              {visitBrackets.map((b) => (
                <PercentBar
                  key={b.id}
                  label={b.label}
                  count={b.count}
                  percentage={b.percentage}
                />
              ))}
            </div>
          )}
        </div>

        <div className={cardClass}>
          <h3 className={`${typography.label} mb-1`}>Servicios con mayor recurrencia</h3>
          <p className={`${typography.caption} mb-3 text-charcoal-muted`}>
            % de clientes que repiten el servicio (≥{habitualMin} visitas). Pulsa para ver clientes.
            {recurringLoading ? ' Actualizando…' : ''}
          </p>
          {data.recurringServices.length === 0 ? (
            <p className={`${typography.caption} text-charcoal-muted`}>Sin datos.</p>
          ) : (
            <table className="w-full">
              <thead>
                <tr>
                  <th className={tableHeaderClass}>Servicio</th>
                  <th className={`${tableHeaderClass} text-right`}>Repiten</th>
                  <th className={`${tableHeaderClass} text-right`}>%</th>
                </tr>
              </thead>
              <tbody>
                {data.recurringServices.map((s) => (
                  <tr
                    key={s.id}
                    className="cursor-pointer hover:bg-cream/60"
                    onClick={() => onSelectService({ id: s.id, name: s.name })}
                  >
                    <td className={`${tableCellClass} text-gold underline-offset-2 hover:underline`}>
                      {s.name}
                    </td>
                    <td className={`${tableCellClass} text-right tabular-nums text-charcoal-muted`}>
                      {s.repeatingCustomers}/{s.totalCustomers}
                    </td>
                    <td className={`${tableCellClass} text-right font-medium tabular-nums`}>
                      {s.percentage}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  )
}
