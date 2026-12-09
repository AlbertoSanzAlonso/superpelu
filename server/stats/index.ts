import { sql } from '@server/db.js'
import { addDaysToDateString, todaySalon } from '@/lib/core/dates'

export type StatsFilter = {
  from: string
  to: string
}

export type VisitBracketDef = {
  id: string
  label: string
  min: number
  max: number | null
}

export type StatsOptions = {
  /** Inicios de horquilla (p. ej. [1,2,4,6,10] → 1 | 2–3 | 4–5 | 6–9 | 10+). */
  bracketStarts?: number[]
  /** Mínimo de citas para contar como cliente habitual / recurrencia. */
  habitualMin?: number
}

const DEFAULT_BRACKET_STARTS = [1, 2, 4, 6, 10]
const DEFAULT_HABITUAL_MIN = 2
const MAX_BRACKETS = 8
const MAX_VISIT_THRESHOLD = 100

function pct(part: number, total: number) {
  return total > 0 ? Math.round((part / total) * 100) : 0
}

/** Normaliza umbrales: enteros ≥1, únicos, ordenados; el primero siempre es 1. */
export function normalizeBracketStarts(raw: number[] | undefined): number[] {
  const cleaned = [...new Set(
    (raw ?? DEFAULT_BRACKET_STARTS)
      .map((n) => Math.floor(Number(n)))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= MAX_VISIT_THRESHOLD),
  )].sort((a, b) => a - b)

  if (cleaned.length === 0) return [...DEFAULT_BRACKET_STARTS]
  if (cleaned[0] !== 1) cleaned.unshift(1)
  return cleaned.slice(0, MAX_BRACKETS)
}

export function normalizeHabitualMin(raw: number | undefined): number {
  const n = Math.floor(Number(raw ?? DEFAULT_HABITUAL_MIN))
  if (!Number.isFinite(n) || n < 2) return DEFAULT_HABITUAL_MIN
  return Math.min(n, MAX_VISIT_THRESHOLD)
}

export function buildVisitBrackets(starts: number[]): VisitBracketDef[] {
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

function countInBracket(
  histogram: Map<number, number>,
  min: number,
  max: number | null,
): number {
  let total = 0
  for (const [visits, count] of histogram) {
    if (visits < min) continue
    if (max != null && visits > max) continue
    total += count
  }
  return total
}

export async function getStats(filter?: StatsFilter, options?: StatsOptions) {
  const today = todaySalon()
  const firstDayMonth = `${today.slice(0, 7)}-01`
  const thirtyDaysAgo = addDaysToDateString(today, -30)
  const sixMonthsAgo = new Date(
    Number(today.slice(0, 4)),
    Number(today.slice(5, 7)) - 1 - 5,
    1,
  )
    .toISOString()
    .slice(0, 10)

  const hasFilter = Boolean(filter?.from && filter?.to)
  const from = filter?.from ?? ''
  const to = filter?.to ?? ''

  const apptWhere = hasFilter
    ? sql`status != 'cancelled' AND appointment_date >= ${from} AND appointment_date <= ${to}`
    : sql`status != 'cancelled'`

  const dayFrom = hasFilter ? from : thirtyDaysAgo
  const dayTo = hasFilter ? to : today

  const bracketStarts = normalizeBracketStarts(options?.bracketStarts)
  const habitualMin = normalizeHabitualMin(options?.habitualMin)
  const bracketDefs = buildVisitBrackets(bracketStarts)

  const [
    appointmentCount,
    appointmentsThisMonth,
    newCustomers,
    visitHistogramRows,
    topServices,
    recurringServiceRows,
    topStaff,
    appointmentsByDay,
    appointmentsByMonth,
    originDistribution,
  ] = await Promise.all([
    sql`SELECT COUNT(*)::int AS count FROM appointments WHERE ${apptWhere}`
      .then((r) => r[0]?.count ?? 0),

    hasFilter
      ? Promise.resolve(null)
      : sql`SELECT COUNT(*)::int AS count FROM appointments
            WHERE status != 'cancelled' AND appointment_date >= ${firstDayMonth}
              AND appointment_date <= ${today}`
          .then((r) => r[0]?.count ?? 0),

    hasFilter
      ? sql`
          SELECT COUNT(*)::int AS count FROM customers
          WHERE (created_at AT TIME ZONE 'Europe/Madrid')::date >= ${from}
            AND (created_at AT TIME ZONE 'Europe/Madrid')::date <= ${to}
        `.then((r) => r[0]?.count ?? 0)
      : sql`SELECT COUNT(*)::int AS count FROM customers
            WHERE created_at >= ${thirtyDaysAgo}`
          .then((r) => r[0]?.count ?? 0),

    sql`
      SELECT visit_count AS visits, COUNT(*)::int AS count
      FROM (
        SELECT customer_phone, COUNT(*)::int AS visit_count
        FROM appointments
        WHERE ${apptWhere}
          AND customer_phone IS NOT NULL
          AND customer_phone <> ''
        GROUP BY customer_phone
      ) visits
      GROUP BY visit_count
      ORDER BY visit_count ASC
    `,

    sql`
      SELECT service_id AS id, service_name AS name, COUNT(*)::int AS count
      FROM appointments
      WHERE ${apptWhere}
      GROUP BY service_id, service_name
      ORDER BY count DESC
      LIMIT 10
    `,

    sql`
      SELECT
        service_id AS id,
        service_name AS name,
        COUNT(*)::int AS total_customers,
        COUNT(*) FILTER (WHERE visit_count >= ${habitualMin})::int AS repeating_customers,
        COALESCE(
          SUM(visit_count) FILTER (WHERE visit_count >= ${habitualMin}),
          0
        )::int AS repeat_visits
      FROM (
        SELECT
          service_id,
          service_name,
          customer_phone,
          COUNT(*)::int AS visit_count
        FROM appointments
        WHERE ${apptWhere}
          AND customer_phone IS NOT NULL
          AND customer_phone <> ''
        GROUP BY service_id, service_name, customer_phone
      ) per_customer
      GROUP BY service_id, service_name
      HAVING COUNT(*) FILTER (WHERE visit_count >= ${habitualMin}) > 0
      ORDER BY
        (COUNT(*) FILTER (WHERE visit_count >= ${habitualMin}))::float
          / NULLIF(COUNT(*), 0) DESC,
        COUNT(*) FILTER (WHERE visit_count >= ${habitualMin}) DESC
      LIMIT 10
    `,

    sql`
      SELECT staff_id AS id, staff_name AS name, COUNT(*)::int AS count
      FROM appointments
      WHERE ${apptWhere} AND staff_id IS NOT NULL
      GROUP BY staff_id, staff_name
      ORDER BY count DESC
      LIMIT 10
    `,

    sql`
      SELECT appointment_date AS date, COUNT(*)::int AS count
      FROM appointments
      WHERE status != 'cancelled'
        AND appointment_date >= ${dayFrom}
        AND appointment_date <= ${dayTo}
      GROUP BY appointment_date
      ORDER BY appointment_date ASC
    `,

    hasFilter
      ? sql`
          SELECT
            to_char(date_trunc('month', appointment_date::date), 'YYYY-MM') AS month,
            COUNT(*)::int AS count
          FROM appointments
          WHERE ${apptWhere}
          GROUP BY month
          ORDER BY month ASC
        `
      : sql`
          SELECT
            to_char(date_trunc('month', created_at::timestamptz AT TIME ZONE 'Europe/Madrid'), 'YYYY-MM') AS month,
            COUNT(*)::int AS count
          FROM appointments
          WHERE status != 'cancelled'
            AND created_at >= ${sixMonthsAgo}
          GROUP BY month
          ORDER BY month ASC
        `,

    sql`
      SELECT
        COALESCE(origin, 'unknown') AS origin,
        COUNT(*)::int AS count
      FROM appointments
      WHERE ${apptWhere}
      GROUP BY origin
      ORDER BY count DESC
    `,
  ])

  const histogram = new Map<number, number>()
  for (const row of visitHistogramRows as { visits: number; count: number }[]) {
    histogram.set(Number(row.visits), Number(row.count ?? 0))
  }

  const customersWhoBooked = [...histogram.values()].reduce((sum, n) => sum + n, 0)

  const visitBrackets = bracketDefs.map((b) => {
    const count = countInBracket(histogram, b.min, b.max)
    return {
      id: b.id,
      label: b.label,
      min: b.min,
      max: b.max,
      count,
      percentage: pct(count, customersWhoBooked),
    }
  })

  let habitualCustomers = 0
  for (const [visits, count] of histogram) {
    if (visits >= habitualMin) habitualCustomers += count
  }

  const recurringServices = (
    recurringServiceRows as {
      id: string
      name: string
      total_customers: number
      repeating_customers: number
      repeat_visits: number
    }[]
  ).map((r) => {
    const totalCustomers = Number(r.total_customers ?? 0)
    const repeatingCustomers = Number(r.repeating_customers ?? 0)
    return {
      id: String(r.id),
      name: String(r.name),
      totalCustomers,
      repeatingCustomers,
      repeatVisits: Number(r.repeat_visits ?? 0),
      percentage: pct(repeatingCustomers, totalCustomers),
    }
  })

  const originList = originDistribution as unknown as { origin: string; count: number }[]
  const totalOrigin = originList.reduce((sum, r) => sum + r.count, 0)

  return {
    period: hasFilter ? { from, to } : null,
    appointmentCount,
    appointmentsThisMonth,
    newCustomers,
    customersWhoBooked,
    habitualCustomers,
    habitualPercentage: pct(habitualCustomers, customersWhoBooked),
    habitualMin,
    bracketStarts,
    visitBrackets,
    topServices,
    recurringServices,
    topStaff,
    appointmentsByDay,
    appointmentsByMonth,
    originDistribution: originList.map((r) => ({
      origin: r.origin,
      count: r.count,
      percentage: pct(r.count, totalOrigin),
    })),
  }
}

export type StatsResponse = Awaited<ReturnType<typeof getStats>>

function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T12:00:00`)
  const b = Date.parse(`${to}T12:00:00`)
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0
  return Math.round((b - a) / (1000 * 60 * 60 * 24))
}

/**
 * Clientes que reservaron un servicio concreto (periodo opcional),
 * con estadísticas por cliente para el panel de stats.
 */
export async function getServiceCustomers(serviceId: string, filter?: StatsFilter) {
  const id = serviceId.trim()
  if (!id) throw new Error('SERVICIO_INVALIDO')

  const hasFilter = Boolean(filter?.from && filter?.to)
  const from = filter?.from ?? ''
  const to = filter?.to ?? ''

  const dateFilter = hasFilter
    ? sql`AND appointment_date >= ${from} AND appointment_date <= ${to}`
    : sql``
  const dateFilterAliased = hasFilter
    ? sql`AND a.appointment_date >= ${from} AND a.appointment_date <= ${to}`
    : sql``

  const serviceMeta = await sql`
    SELECT DISTINCT service_id AS id, service_name AS name
    FROM appointments
    WHERE service_id = ${id}
      AND status != 'cancelled'
      ${dateFilter}
    LIMIT 1
  `
  if (serviceMeta.length === 0) {
    const catalog = await sql`
      SELECT id, name FROM services WHERE id = ${id} LIMIT 1
    `
    if (catalog.length === 0) throw new Error('SERVICIO_INVALIDO')
    return {
      service: { id: String(catalog[0].id), name: String(catalog[0].name) },
      period: hasFilter ? { from, to } : null,
      customers: [] as ServiceCustomerStats[],
    }
  }

  const service = {
    id: String(serviceMeta[0].id),
    name: String(serviceMeta[0].name),
  }

  const serviceRows = await sql`
    SELECT
      a.customer_phone AS phone,
      a.customer_name AS snapshot_name,
      a.appointment_date AS date,
      a.staff_id,
      a.staff_name,
      c.first_name,
      c.last_name
    FROM appointments a
    LEFT JOIN customers c ON c.phone = a.customer_phone
    WHERE a.service_id = ${id}
      AND a.status != 'cancelled'
      AND a.customer_phone IS NOT NULL
      AND a.customer_phone <> ''
      ${dateFilterAliased}
    ORDER BY a.appointment_date ASC
  `

  const phones = [...new Set(
    (serviceRows as { phone: string }[]).map((r) => String(r.phone)),
  )]

  const otherRows = phones.length === 0
    ? []
    : await sql`
        SELECT
          customer_phone AS phone,
          service_id AS id,
          service_name AS name,
          COUNT(*)::int AS count
        FROM appointments
        WHERE customer_phone = ANY(${phones}::text[])
          AND service_id <> ${id}
          AND status != 'cancelled'
          ${dateFilter}
        GROUP BY customer_phone, service_id, service_name
        ORDER BY count DESC
      `

  type Agg = {
    phone: string
    firstName: string
    lastName: string
    displayName: string
    dates: string[]
    staffCounts: Map<string, { id: string | null; name: string; count: number }>
  }

  const byPhone = new Map<string, Agg>()

  for (const row of serviceRows as {
    phone: string
    snapshot_name: string
    date: string
    staff_id: string | null
    staff_name: string | null
    first_name: string | null
    last_name: string | null
  }[]) {
    const phone = String(row.phone)
    let agg = byPhone.get(phone)
    if (!agg) {
      const firstName = (row.first_name ?? '').trim()
      const lastName = (row.last_name ?? '').trim()
      const fromProfile = `${firstName} ${lastName}`.trim()
      agg = {
        phone,
        firstName,
        lastName,
        displayName: fromProfile || String(row.snapshot_name || phone),
        dates: [],
        staffCounts: new Map(),
      }
      byPhone.set(phone, agg)
    }
    const date = String(row.date).slice(0, 10)
    agg.dates.push(date)
    const staffKey = row.staff_id ?? row.staff_name ?? 'unknown'
    const prev = agg.staffCounts.get(staffKey)
    if (prev) {
      prev.count += 1
    } else {
      agg.staffCounts.set(staffKey, {
        id: row.staff_id,
        name: row.staff_name?.trim() || 'Sin asignar',
        count: 1,
      })
    }
  }

  const otherByPhone = new Map<string, { id: string; name: string; count: number }[]>()
  for (const row of otherRows as {
    phone: string
    id: string
    name: string
    count: number
  }[]) {
    const phone = String(row.phone)
    const list = otherByPhone.get(phone) ?? []
    if (list.length < 5) {
      list.push({
        id: String(row.id),
        name: String(row.name),
        count: Number(row.count ?? 0),
      })
    }
    otherByPhone.set(phone, list)
  }

  const customers: ServiceCustomerStats[] = [...byPhone.values()]
    .map((agg) => {
      const visitCount = agg.dates.length
      const firstDate = agg.dates[0] ?? null
      const lastDate = agg.dates[visitCount - 1] ?? null
      const avgDaysBetween =
        visitCount >= 2 && firstDate && lastDate
          ? Math.round(daysBetween(firstDate, lastDate) / (visitCount - 1))
          : null
      const staff = [...agg.staffCounts.values()].sort((a, b) => b.count - a.count)
      const otherAppointments = (otherByPhone.get(agg.phone) ?? []).reduce(
        (sum, s) => sum + s.count,
        0,
      )

      return {
        phone: agg.phone,
        firstName: agg.firstName,
        lastName: agg.lastName,
        displayName: agg.displayName,
        visitCount,
        firstDate,
        lastDate,
        avgDaysBetween,
        totalAppointments: visitCount + otherAppointments,
        staff,
        otherServices: otherByPhone.get(agg.phone) ?? [],
        recentDates: agg.dates.slice(-8).reverse(),
      }
    })
    .sort((a, b) => b.visitCount - a.visitCount || (b.lastDate ?? '').localeCompare(a.lastDate ?? ''))

  return {
    service,
    period: hasFilter ? { from, to } : null,
    customers,
  }
}

export type ServiceCustomerStats = {
  phone: string
  firstName: string
  lastName: string
  displayName: string
  visitCount: number
  firstDate: string | null
  lastDate: string | null
  avgDaysBetween: number | null
  totalAppointments: number
  staff: { id: string | null; name: string; count: number }[]
  otherServices: { id: string; name: string; count: number }[]
  recentDates: string[]
}

export type ServiceCustomersResponse = Awaited<ReturnType<typeof getServiceCustomers>>
