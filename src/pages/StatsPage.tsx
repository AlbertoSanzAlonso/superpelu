import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAdminSession } from '@/hooks/useAdminSession'
import { AgendaWorkspaceShell } from '@/components/layout/AgendaWorkspaceShell'
import { typography } from '@/styles/typography'
import {
  customersWorkspaceLinkClass,
  customersWorkspaceNavRowClass,
} from '@/components/customers/CustomersWorkspaceHeader'
import { fetchStats, type StatsResponse } from '@/lib/api/admin'
import { StatsServiceCustomersPanel } from '@/components/stats/StatsServiceCustomersPanel'
import { todaySalon } from '@/lib/core/dates'

type PeriodMode = 'all' | 'months'

const MONTH_LABELS: Record<string, string> = {
  '01': 'Enero', '02': 'Febrero', '03': 'Marzo', '04': 'Abril',
  '05': 'Mayo', '06': 'Junio', '07': 'Julio', '08': 'Agosto',
  '09': 'Septiembre', '10': 'Octubre', '11': 'Noviembre', '12': 'Diciembre',
}

const DEFAULT_BRACKET_STARTS = [1, 2, 4, 6, 10]
const DEFAULT_HABITUAL_MIN = 2
const MAX_BRACKETS = 8
const STATS_BRACKETS_KEY = 'superpelu-stats-brackets'
const STATS_HABITUAL_KEY = 'superpelu-stats-habitual-min'

const fieldClass =
  'h-9 w-full cursor-pointer border border-gold/30 bg-cream/40 px-2.5 font-sans text-sm text-charcoal outline-none backdrop-blur-[2px] focus:border-gold'

const selectClass = `${fieldClass} cursor-pointer`

const chipInputClass =
  'h-8 w-14 cursor-text border border-gold/30 bg-cream/40 px-2 text-center font-sans text-sm tabular-nums text-charcoal outline-none focus:border-gold'

const chipBtnClass =
  'inline-flex h-8 w-8 cursor-pointer items-center justify-center border border-gold/30 bg-cream/40 text-sm text-charcoal outline-none hover:border-gold focus:border-gold focus:ring-1 focus:ring-gold/40'

function lastDayOfMonth(month: string) {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(y, m, 0)
  return `${y}-${String(m).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`
}

function formatMonth(month: string) {
  const [y, m] = month.split('-')
  return `${MONTH_LABELS[m] ?? month} ${y}`
}

function formatMonthShort(month: string) {
  const [, m] = month.split('-')
  return MONTH_LABELS[m] ?? month
}

function formatDate(iso: string) {
  const [y, m, d] = iso.split('-')
  return `${parseInt(d)}/${parseInt(m)}/${y}`
}

function formatPeriodLabel(from: string, to: string) {
  const fromMonth = from.slice(0, 7)
  const toMonth = to.slice(0, 7)
  if (fromMonth === toMonth && from.endsWith('-01') && to === lastDayOfMonth(fromMonth)) {
    return formatMonth(fromMonth)
  }
  if (from.endsWith('-01') && to === lastDayOfMonth(toMonth)) {
    return `${formatMonth(fromMonth)} – ${formatMonth(toMonth)}`
  }
  return `${formatDate(from)} – ${formatDate(to)}`
}

function normalizeBracketStarts(raw: number[]): number[] {
  const cleaned = [...new Set(
    raw
      .map((n) => Math.floor(Number(n)))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= 100),
  )].sort((a, b) => a - b)
  if (cleaned.length === 0) return [...DEFAULT_BRACKET_STARTS]
  if (cleaned[0] !== 1) cleaned.unshift(1)
  return cleaned.slice(0, MAX_BRACKETS)
}

function readStoredBrackets(): number[] {
  try {
    const raw = localStorage.getItem(STATS_BRACKETS_KEY)
    if (!raw) return [...DEFAULT_BRACKET_STARTS]
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return [...DEFAULT_BRACKET_STARTS]
    return normalizeBracketStarts(parsed.map(Number))
  } catch {
    return [...DEFAULT_BRACKET_STARTS]
  }
}

function readStoredHabitualMin(): number {
  try {
    const raw = localStorage.getItem(STATS_HABITUAL_KEY)
    const n = Math.floor(Number(raw ?? DEFAULT_HABITUAL_MIN))
    if (!Number.isFinite(n) || n < 2) return DEFAULT_HABITUAL_MIN
    return Math.min(n, 100)
  } catch {
    return DEFAULT_HABITUAL_MIN
  }
}

function Bar({ value, max, label, color = 'bg-gold' }: { value: number; max: number; label: string; color?: string }) {
  const barPct = max > 0 ? (value / max) * 100 : 0
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-right text-xs text-charcoal-muted">{label}</span>
      <div className="h-5 flex-1 rounded-sm bg-charcoal/5">
        <div className={`h-full rounded-sm ${color}`} style={{ width: `${barPct}%` }} />
      </div>
      <span className="w-10 text-right text-xs tabular-nums text-charcoal">{value}</span>
    </div>
  )
}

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
      <span className="w-12 text-right text-sm font-medium tabular-nums text-charcoal">{percentage}%</span>
    </div>
  )
}

const cardClass = 'rounded border border-gold/15 bg-white p-4'
const kpiClass = 'rounded border border-gold/15 bg-white p-4 text-center'
const tableHeaderClass = 'border-b border-gold/15 px-3 py-2 text-left text-xs font-medium text-charcoal-muted uppercase tracking-wider'
const tableCellClass = 'border-b border-gold/15 px-3 py-2 text-sm text-charcoal'

export default function StatsPage() {
  const navigate = useNavigate()
  const { adminToken, authOk } = useAdminSession()
  const [data, setData] = useState<StatsResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const currentMonth = todaySalon().slice(0, 7)
  const [mode, setMode] = useState<PeriodMode>('months')
  const [monthFrom, setMonthFrom] = useState(currentMonth)
  const [monthTo, setMonthTo] = useState(currentMonth)
  const [bracketStarts, setBracketStarts] = useState<number[]>(readStoredBrackets)
  const [habitualMin, setHabitualMin] = useState(readStoredHabitualMin)
  const [newThreshold, setNewThreshold] = useState('')
  const [selectedService, setSelectedService] = useState<{ id: string; name: string } | null>(null)

  const filterParams = useMemo(() => {
    if (mode === 'all') return null
    if (!monthFrom || !monthTo) return undefined
    if (monthFrom > monthTo) return undefined
    return { from: `${monthFrom}-01`, to: lastDayOfMonth(monthTo) }
  }, [mode, monthFrom, monthTo])

  const loadStats = useCallback(async () => {
    if (!adminToken) return
    if (filterParams === undefined) return

    setLoading(true)
    setError(null)
    try {
      const stats = await fetchStats(adminToken, {
        from: filterParams?.from,
        to: filterParams?.to,
        bracketStarts,
        habitualMin,
      })
      setData(stats)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar estadísticas')
    } finally {
      setLoading(false)
    }
  }, [adminToken, filterParams, bracketStarts, habitualMin])

  useEffect(() => {
    loadStats()
  }, [loadStats])

  useEffect(() => {
    localStorage.setItem(STATS_BRACKETS_KEY, JSON.stringify(bracketStarts))
  }, [bracketStarts])

  useEffect(() => {
    localStorage.setItem(STATS_HABITUAL_KEY, String(habitualMin))
  }, [habitualMin])

  function updateBracketAt(index: number, raw: string) {
    if (index === 0) return
    const value = Math.floor(Number(raw))
    if (!Number.isFinite(value) || value < 2) return
    const next = [...bracketStarts]
    next[index] = value
    setBracketStarts(normalizeBracketStarts(next))
  }

  function removeBracketAt(index: number) {
    if (index === 0 || bracketStarts.length <= 2) return
    setBracketStarts(normalizeBracketStarts(bracketStarts.filter((_, i) => i !== index)))
  }

  function addBracket() {
    const value = Math.floor(Number(newThreshold))
    if (!Number.isFinite(value) || value < 2) return
    if (bracketStarts.length >= MAX_BRACKETS) return
    setBracketStarts(normalizeBracketStarts([...bracketStarts, value]))
    setNewThreshold('')
  }

  function resetBrackets() {
    setBracketStarts([...DEFAULT_BRACKET_STARTS])
    setHabitualMin(DEFAULT_HABITUAL_MIN)
  }

  if (!authOk) {
    return (
      <AgendaWorkspaceShell>
        <div className="flex flex-1 items-center justify-center">
          <p className={typography.caption}>Comprobando acceso…</p>
        </div>
      </AgendaWorkspaceShell>
    )
  }

  const maxByDay = Math.max(...(data?.appointmentsByDay.map((d) => d.count) ?? [1]), 1)
  const maxByMonth = Math.max(...(data?.appointmentsByMonth.map((m) => m.count) ?? [1]), 1)
  const periodLabel = data?.period ? formatPeriodLabel(data.period.from, data.period.to) : null
  const monthsInvalid = mode === 'months' && monthFrom > monthTo
  const appliedHabitualMin = data?.habitualMin ?? habitualMin

  return (
    <AgendaWorkspaceShell>
      <header className="shrink-0 border-b border-gold/15 bg-cream/55 px-3 py-2 backdrop-blur-[2px]">
        <div className={customersWorkspaceNavRowClass}>
          <a
            href="/agenda"
            className={customersWorkspaceLinkClass}
            onClick={(e) => { e.preventDefault(); navigate('/agenda') }}
          >
            ← Agenda
          </a>
          <h1 className={`${typography.label} shrink-0 text-gold`}>Estadísticas</h1>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <a
              href="/servicios"
              className={customersWorkspaceLinkClass}
              onClick={(e) => { e.preventDefault(); navigate('/servicios') }}
            >
              Servicios
            </a>
            <a
              href="/personal"
              className={customersWorkspaceLinkClass}
              onClick={(e) => { e.preventDefault(); navigate('/personal') }}
            >
              Personal
            </a>
            <a
              href="/horarios"
              className={customersWorkspaceLinkClass}
              onClick={(e) => { e.preventDefault(); navigate('/horarios') }}
            >
              Horarios
            </a>
            <a
              href="/clientes"
              className={customersWorkspaceLinkClass}
              onClick={(e) => { e.preventDefault(); navigate('/clientes') }}
            >
              Clientes
            </a>
          </div>
        </div>
      </header>

      <div className="border-b border-gold/15 bg-cream/55 px-3 py-2 backdrop-blur-[2px] md:px-6">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="block min-w-[9rem]">
              <span className={`${typography.caption} mb-0.5 block text-[11px]`}>Periodo</span>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as PeriodMode)}
                className={selectClass}
              >
                <option value="months">De mes a mes</option>
                <option value="all">Todo el historial</option>
              </select>
            </label>

            {mode === 'months' && (
              <>
                <label className="block min-w-[9rem] flex-1 sm:max-w-[12rem]">
                  <span className={`${typography.caption} mb-0.5 block text-[11px]`}>Desde</span>
                  <input
                    type="month"
                    value={monthFrom}
                    onChange={(e) => setMonthFrom(e.target.value)}
                    className={fieldClass}
                  />
                </label>
                <label className="block min-w-[9rem] flex-1 sm:max-w-[12rem]">
                  <span className={`${typography.caption} mb-0.5 block text-[11px]`}>Hasta</span>
                  <input
                    type="month"
                    value={monthTo}
                    min={monthFrom}
                    onChange={(e) => setMonthTo(e.target.value)}
                    className={fieldClass}
                  />
                </label>
              </>
            )}

            <label className="block min-w-[8rem] sm:max-w-[10rem]">
              <span className={`${typography.caption} mb-0.5 block text-[11px]`}>Habitual desde</span>
              <select
                value={habitualMin}
                onChange={(e) => setHabitualMin(Math.max(2, Math.floor(Number(e.target.value)) || 2))}
                className={selectClass}
              >
                {[2, 3, 4, 5, 6, 8, 10].map((n) => (
                  <option key={n} value={n}>
                    ≥ {n} citas
                  </option>
                ))}
              </select>
            </label>

            {periodLabel && (
              <p className={`${typography.caption} pb-2 text-charcoal-muted`}>
                {periodLabel}
              </p>
            )}

            {loading && (
              <p className={`${typography.caption} pb-2 text-charcoal-muted`}>Actualizando…</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className={`${typography.caption} text-[11px] text-charcoal-muted`}>
              Horquillas (inicio de cada tramo):
            </span>
            {bracketStarts.map((start, index) => (
              <div key={`${start}-${index}`} className="flex items-center gap-1">
                <input
                  type="number"
                  min={index === 0 ? 1 : 2}
                  max={100}
                  defaultValue={start}
                  key={`bracket-${index}-${start}`}
                  disabled={index === 0}
                  onBlur={(e) => updateBracketAt(index, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur()
                    }
                  }}
                  className={`${chipInputClass} disabled:cursor-default disabled:opacity-70`}
                  aria-label={`Umbral ${index + 1}`}
                />
                {index > 0 && bracketStarts.length > 2 && (
                  <button
                    type="button"
                    className={chipBtnClass}
                    onClick={() => removeBracketAt(index)}
                    aria-label={`Quitar umbral ${start}`}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            {bracketStarts.length < MAX_BRACKETS && (
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={2}
                  max={100}
                  value={newThreshold}
                  placeholder="+"
                  onChange={(e) => setNewThreshold(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addBracket()
                    }
                  }}
                  className={chipInputClass}
                  aria-label="Añadir umbral"
                />
                <button
                  type="button"
                  className={chipBtnClass}
                  onClick={addBracket}
                  aria-label="Añadir umbral"
                >
                  +
                </button>
              </div>
            )}
            <button
              type="button"
              className={`${customersWorkspaceLinkClass} text-xs`}
              onClick={resetBrackets}
            >
              Restablecer
            </button>
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-4 md:px-6">
        {error && (
          <div className="mb-4 border border-red-300 bg-red-50 p-3 text-xs text-red-700">{error}</div>
        )}

        {monthsInvalid ? (
          <div className="flex flex-1 items-center justify-center">
            <p className={typography.body}>El mes inicial no puede ser posterior al final.</p>
          </div>
        ) : !data ? (
          <div className="flex flex-1 items-center justify-center">
            <p className={typography.body}>Cargando estadísticas…</p>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
              {!data.period && data.appointmentsThisMonth != null && (
                <div className={kpiClass}>
                  <p className="text-2xl font-bold tabular-nums text-gold">{data.appointmentsThisMonth}</p>
                  <p className="text-xs text-charcoal-muted">Citas (este mes)</p>
                </div>
              )}
              <div className={kpiClass}>
                <p className="text-2xl font-bold tabular-nums text-gold">{data.appointmentCount}</p>
                <p className="text-xs text-charcoal-muted">
                  {data.period ? 'Citas en el periodo' : 'Total citas'}
                </p>
              </div>
              <div className={kpiClass}>
                <p className="text-2xl font-bold tabular-nums text-gold">{data.customersWhoBooked}</p>
                <p className="text-xs text-charcoal-muted">Clientes que reservaron</p>
              </div>
              <div className={kpiClass}>
                <p className="text-2xl font-bold tabular-nums text-gold">{data.habitualPercentage}%</p>
                <p className="text-xs text-charcoal-muted">
                  Habituales ≥{appliedHabitualMin} ({data.habitualCustomers})
                </p>
              </div>
              <div className={kpiClass}>
                <p className="text-2xl font-bold tabular-nums text-gold">{data.newCustomers}</p>
                <p className="text-xs text-charcoal-muted">
                  {data.period ? 'Nuevos clientes' : 'Nuevos clientes (30d)'}
                </p>
              </div>
              <div className={kpiClass}>
                <p className="text-2xl font-bold tabular-nums text-gold">
                  {data.originDistribution.find((o) => o.origin === 'booking_page')?.percentage ?? 0}%
                </p>
                <p className="text-xs text-charcoal-muted">Booking page</p>
              </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <div className={cardClass}>
                <h2 className={`${typography.label} mb-1`}>Frecuencia de visitas</h2>
                <p className={`${typography.caption} mb-3 text-charcoal-muted`}>
                  Horquillas sobre los {data.customersWhoBooked} clientes que reservaron
                  {data.period ? ' en el periodo' : ''}.
                </p>
                {data.customersWhoBooked === 0 ? (
                  <p className={`${typography.caption} text-charcoal-muted`}>Sin datos.</p>
                ) : (
                  <div className="space-y-2">
                    {data.visitBrackets.map((b) => (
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
                <h2 className={`${typography.label} mb-1`}>Servicios con mayor recurrencia</h2>
                <p className={`${typography.caption} mb-3 text-charcoal-muted`}>
                  % de clientes del servicio que lo han repetido (≥{appliedHabitualMin} visitas). Pulsa un servicio para ver clientes.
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
                          onClick={() => setSelectedService({ id: s.id, name: s.name })}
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

            <div className="grid gap-6 md:grid-cols-2">
              <div className={cardClass}>
                <h2 className={`${typography.label} mb-3`}>
                  {data.period ? 'Citas por día' : 'Citas por día (últimos 30 días)'}
                </h2>
                {data.appointmentsByDay.length === 0 ? (
                  <p className={`${typography.caption} text-charcoal-muted`}>Sin citas en este periodo.</p>
                ) : (
                  <div className="space-y-1">
                    {data.appointmentsByDay.map((d) => (
                      <Bar key={d.date} value={d.count} max={maxByDay} label={formatDate(d.date)} />
                    ))}
                  </div>
                )}
              </div>

              <div className={cardClass}>
                <h2 className={`${typography.label} mb-3`}>
                  {data.period ? 'Citas por mes (periodo)' : 'Citas por mes'}
                </h2>
                {data.appointmentsByMonth.length === 0 ? (
                  <p className={`${typography.caption} text-charcoal-muted`}>Sin citas en este periodo.</p>
                ) : (
                  <div className="space-y-1">
                    {data.appointmentsByMonth.map((m) => (
                      <Bar
                        key={m.month}
                        value={m.count}
                        max={maxByMonth}
                        label={formatMonthShort(m.month)}
                        color="bg-gold/70"
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <div className={cardClass}>
                <h2 className={`${typography.label} mb-1`}>Top servicios</h2>
                <p className={`${typography.caption} mb-3 text-charcoal-muted`}>
                  Pulsa un servicio para ver la lista de clientes.
                </p>
                {data.topServices.length === 0 ? (
                  <p className={`${typography.caption} text-charcoal-muted`}>Sin datos.</p>
                ) : (
                  <table className="w-full">
                    <thead>
                      <tr>
                        <th className={tableHeaderClass}>Servicio</th>
                        <th className={`${tableHeaderClass} text-right`}>Citas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.topServices.map((s) => (
                        <tr
                          key={s.id}
                          className="cursor-pointer hover:bg-cream/60"
                          onClick={() => setSelectedService({ id: s.id, name: s.name })}
                        >
                          <td className={`${tableCellClass} text-gold underline-offset-2 hover:underline`}>
                            {s.name}
                          </td>
                          <td className={`${tableCellClass} text-right tabular-nums`}>{s.count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className={cardClass}>
                <h2 className={`${typography.label} mb-3`}>Top miembros del personal</h2>
                {data.topStaff.length === 0 ? (
                  <p className={`${typography.caption} text-charcoal-muted`}>Sin datos.</p>
                ) : (
                  <table className="w-full">
                    <thead>
                      <tr>
                        <th className={tableHeaderClass}>Profesional</th>
                        <th className={`${tableHeaderClass} text-right`}>Citas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.topStaff.map((s) => (
                        <tr key={s.id}>
                          <td className={tableCellClass}>{s.name}</td>
                          <td className={`${tableCellClass} text-right tabular-nums`}>{s.count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className={cardClass}>
              <h2 className={`${typography.label} mb-3`}>Origen de la cita</h2>
              {data.originDistribution.length === 0 ? (
                <p className={`${typography.caption} text-charcoal-muted`}>Sin datos.</p>
              ) : (
                <div className="space-y-2">
                  {data.originDistribution.map((o) => (
                    <PercentBar
                      key={o.origin}
                      label={
                        o.origin === 'booking_page'
                          ? 'Booking Page'
                          : o.origin === 'backoffice'
                            ? 'Backoffice'
                            : 'Desconocido'
                      }
                      count={o.count}
                      percentage={o.percentage}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {selectedService && adminToken && (
        <StatsServiceCustomersPanel
          adminToken={adminToken}
          serviceId={selectedService.id}
          serviceName={selectedService.name}
          from={filterParams?.from}
          to={filterParams?.to}
          onClose={() => setSelectedService(null)}
        />
      )}
    </AgendaWorkspaceShell>
  )
}
