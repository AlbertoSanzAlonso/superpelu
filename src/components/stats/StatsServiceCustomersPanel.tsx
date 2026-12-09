import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { typography } from '@/styles/typography'
import {
  fetchServiceCustomers,
  type ServiceCustomerStats,
  type ServiceCustomersResponse,
} from '@/lib/api/admin'
import { formatPhoneDisplay } from '@/lib/customer/phone'

function formatDate(iso: string) {
  const [y, m, d] = iso.split('-')
  return `${parseInt(d)}/${parseInt(m)}/${y}`
}

type Props = {
  adminToken: string
  serviceId: string
  serviceName: string
  from?: string
  to?: string
  onClose: () => void
}

export function StatsServiceCustomersPanel({
  adminToken,
  serviceId,
  serviceName,
  from,
  to,
  onClose,
}: Props) {
  const [data, setData] = useState<ServiceCustomersResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [expandedPhone, setExpandedPhone] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setExpandedPhone(null)

    void fetchServiceCustomers(adminToken, serviceId, { from, to })
      .then((res) => {
        if (!cancelled) setData(res)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'No se pudo cargar la lista')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [adminToken, serviceId, from, to])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-charcoal/40 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stats-service-customers-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t border border-gold/20 bg-cream shadow-lg sm:rounded"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex shrink-0 items-start gap-3 border-b border-gold/15 bg-cream/80 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 id="stats-service-customers-title" className={`${typography.label} text-gold`}>
              {data?.service.name ?? serviceName}
            </h2>
            <p className={`${typography.caption} text-charcoal-muted`}>
              {loading
                ? 'Cargando clientes…'
                : `${data?.customers.length ?? 0} cliente${(data?.customers.length ?? 0) === 1 ? '' : 's'}`}
              {from && to ? ' en el periodo' : ''}
            </p>
          </div>
          <button
            type="button"
            className="cursor-pointer px-2 py-1 text-sm text-charcoal-muted outline-none hover:text-charcoal focus:ring-1 focus:ring-gold/40"
            onClick={onClose}
            aria-label="Cerrar"
          >
            ✕
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4">
          {error && (
            <div className="mb-3 border border-red-300 bg-red-50 p-3 text-xs text-red-700">{error}</div>
          )}

          {loading && !data ? (
            <p className={typography.body}>Cargando…</p>
          ) : data?.customers.length === 0 ? (
            <p className={`${typography.caption} text-charcoal-muted`}>
              Nadie ha reservado este servicio en el periodo.
            </p>
          ) : (
            <ul className="space-y-2">
              {data?.customers.map((customer) => (
                <CustomerRow
                  key={customer.phone}
                  customer={customer}
                  expanded={expandedPhone === customer.phone}
                  onToggle={() =>
                    setExpandedPhone((prev) =>
                      prev === customer.phone ? null : customer.phone,
                    )
                  }
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

function CustomerRow({
  customer,
  expanded,
  onToggle,
}: {
  customer: ServiceCustomerStats
  expanded: boolean
  onToggle: () => void
}) {
  return (
    <li className="rounded border border-gold/15 bg-white">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left outline-none hover:bg-cream/60 focus:ring-1 focus:ring-inset focus:ring-gold/40"
        onClick={onToggle}
        aria-expanded={expanded}
      >
        <span className="w-4 shrink-0 text-xs text-charcoal-muted" aria-hidden>
          {expanded ? '▾' : '▸'}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-charcoal">
            {customer.displayName}
          </span>
          <span className="block text-xs text-charcoal-muted">
            {formatPhoneDisplay(customer.phone)}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-medium tabular-nums text-gold">
            {customer.visitCount}
          </span>
          <span className="block text-[10px] uppercase tracking-wide text-charcoal-muted">
            {customer.visitCount === 1 ? 'visita' : 'visitas'}
          </span>
        </span>
      </button>

      {expanded && (
        <div className="space-y-3 border-t border-gold/10 px-3 py-3 sm:px-4">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Visitas servicio" value={String(customer.visitCount)} />
            <Stat label="Citas totales" value={String(customer.totalAppointments)} />
            <Stat
              label="Primera"
              value={customer.firstDate ? formatDate(customer.firstDate) : '—'}
            />
            <Stat
              label="Última"
              value={customer.lastDate ? formatDate(customer.lastDate) : '—'}
            />
            <Stat
              label="Media entre visitas"
              value={
                customer.avgDaysBetween != null
                  ? `${customer.avgDaysBetween} días`
                  : '—'
              }
            />
            <Stat
              label="Profesional habitual"
              value={customer.staff[0]?.name ?? '—'}
            />
          </dl>

          {customer.staff.length > 1 && (
            <div>
              <p className={`${typography.caption} mb-1 text-charcoal-muted`}>Con quién</p>
              <ul className="space-y-0.5 text-sm text-charcoal">
                {customer.staff.map((s) => (
                  <li key={`${s.id ?? s.name}`} className="flex justify-between gap-2">
                    <span>{s.name}</span>
                    <span className="tabular-nums text-charcoal-muted">{s.count}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {customer.otherServices.length > 0 && (
            <div>
              <p className={`${typography.caption} mb-1 text-charcoal-muted`}>
                Otros servicios en el periodo
              </p>
              <ul className="space-y-0.5 text-sm text-charcoal">
                {customer.otherServices.map((s) => (
                  <li key={s.id} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">{s.name}</span>
                    <span className="tabular-nums text-charcoal-muted">{s.count}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {customer.recentDates.length > 0 && (
            <div>
              <p className={`${typography.caption} mb-1 text-charcoal-muted`}>
                Fechas recientes (este servicio)
              </p>
              <p className="text-sm text-charcoal">
                {customer.recentDates.map(formatDate).join(' · ')}
              </p>
            </div>
          )}

          <Link
            to={`/clientes/${encodeURIComponent(customer.phone)}`}
            className="inline-flex cursor-pointer text-sm text-gold underline-offset-2 outline-none hover:underline focus:ring-1 focus:ring-gold/40"
          >
            Ver ficha del cliente →
          </Link>
        </div>
      )}
    </li>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded bg-cream/60 px-2 py-1.5">
      <dt className="text-[10px] uppercase tracking-wide text-charcoal-muted">{label}</dt>
      <dd className="text-sm tabular-nums text-charcoal">{value}</dd>
    </div>
  )
}
