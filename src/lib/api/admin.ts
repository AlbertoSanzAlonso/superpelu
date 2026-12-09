import type { Appointment, BookableService, StaffDaySchedule } from '@/types/booking'
import type { Customer, CustomerDetail } from '@/types/customers'
import type { BlockScope, BlockSeriesMeta } from '@/types/blocks'
import type { AppointmentSeriesMeta, AppointmentSeriesMode } from '@/types/appointmentSeries'
import type { FullScheduleData, SalonScheduleData, ScheduleTimeRange, SpecialDaysMap } from '@/types/schedule'
import { request, adminHeaders, encodeServiceStartOverrides } from './request'

export function verifyAdminToken(adminToken: string) {
  return request<{ ok: true }>('/auth/verify', {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
}

export function fetchDaySchedule(date: string, adminToken: string) {
  const params = new URLSearchParams({ date })
  return request<{
    date: string
    schedules?: StaffDaySchedule[]
    salonWindows?: { startTime: string; endTime: string }[]
  }>(`/schedule/day?${params}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  }).then((res) => ({
    date: res.date,
    schedules: Array.isArray(res.schedules) ? res.schedules : [],
    salonWindows: Array.isArray(res.salonWindows) ? res.salonWindows : [],
  }))
}

export function fetchAppointments(from: string, to: string, adminToken: string) {
  const params = new URLSearchParams({ from, to })
  return request<{ appointments?: Appointment[] }>(`/appointments?${params}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  }).then((res) => ({
    appointments: Array.isArray(res.appointments) ? res.appointments : [],
  }))
}

export function cancelAppointment(
  id: string,
  adminToken: string,
  options?: { notifyCustomerWhatsApp?: boolean; mode?: AppointmentSeriesMode },
) {
  return request<{ appointment: Appointment }>(`/appointments/${id}/cancel`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      notifyCustomerWhatsApp: options?.notifyCustomerWhatsApp === true,
      mode: options?.mode,
    }),
  })
}

export function markAppointmentNoShow(
  id: string,
  adminToken: string,
  options?: { sendWhatsApp?: boolean },
) {
  return request<{ appointment: Appointment }>(`/appointments/${id}/no-show`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      sendWhatsApp: options?.sendWhatsApp === true,
    }),
  })
}

export function deleteAppointment(
  id: string,
  adminToken: string,
  mode: AppointmentSeriesMode = 'single',
) {
  const params = mode === 'series' ? '?mode=series' : ''
  return request<{ ok: true }>(`/appointments/${id}${params}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  })
}

export function fetchAdminAppointmentSeries(adminToken: string, appointmentId: string) {
  return request<{ series: AppointmentSeriesMeta }>(
    `/schedule/appointments/${appointmentId}/series`,
    { headers: adminHeaders(adminToken) },
  ).then((res) => res.series)
}

export function fetchStaffServicesForAdmin(staffId: string, adminToken: string) {
  const params = new URLSearchParams({ staffId })
  return request<{ services?: BookableService[] }>(`/schedule/services?${params}`, {
    headers: adminHeaders(adminToken),
  }).then((res) => ({ services: res.services ?? [] }))
}

export function fetchAdminSlots(
  date: string,
  serviceId: string,
  staffId: string,
  adminToken: string,
  excludeAppointmentId?: string,
) {
  const params = new URLSearchParams({ date, serviceId, staffId })
  if (excludeAppointmentId) params.set('excludeAppointmentId', excludeAppointmentId)
  return request<{ slots?: string[]; slotsOverHours?: string[] }>(`/schedule/slots?${params}`, {
    headers: adminHeaders(adminToken),
  }).then((res) => ({ slots: res.slots ?? [], slotsOverHours: res.slotsOverHours ?? [] }))
}

export type AdminAppointmentPayload = {
  staffId: string
  staffAssignments?: string[]
  serviceIds: string[]
  serviceId?: string
  /** Hora de inicio individual por tratamiento (misma longitud que serviceIds); si falta, se encadenan desde startTime. */
  serviceStartTimes?: string[]
  /** Duración personalizada por tratamiento (minutos). Si no se envía, se usa la del catálogo. */
  serviceDurations?: (number | null)[]
  date: string
  startTime: string
  customerFirstName: string
  customerLastName?: string
  customerPhone: string
  customerEmail?: string
  customerNotes?: string
  notes?: string
  customerLocale?: 'es' | 'en'
  /** Solo actualizar idioma de ficha si el personal lo cambió a propósito. */
  updateCustomerLocale?: boolean
  notifyCustomerWhatsApp?: boolean
  scope?: BlockScope
  endDate?: string
  conflictResolutions?: SeriesConflictResolution[]
  forceSchedule?: boolean
  guestCustomer?: boolean
  /** Cita para el titular o para un miembro del teléfono. */
  appointmentFor?: 'self' | 'other'
  memberId?: string
  memberName?: string
  memberRelationship?: string
}

export type SeriesConflictResolution = {
  date: string
  action: 'skip' | 'reassign' | 'reschedule'
  staffId?: string
  startTime?: string
}

export type SeriesDateConflict = {
  date: string
  serviceIndex: number
  serviceName: string
  staffId: string
  staffName: string
  idealStartTime: string
  availableSlots: string[]
  availableStaff: { id: string; name: string; freeSlots: string[] }[]
}

export type SeriesPreviewResult = {
  dates: string[]
  conflicts: SeriesDateConflict[]
  okDates: string[]
}

export function createAdminAppointment(payload: AdminAppointmentPayload, adminToken: string) {
  return request<{ appointment: Appointment }>('/schedule/appointments', {
    method: 'POST',
    headers: adminHeaders(adminToken),
    body: JSON.stringify(payload),
  })
}

export function previewSeriesConflicts(
  payload: Omit<AdminAppointmentPayload, 'conflictResolutions'>,
  adminToken: string,
) {
  return request<SeriesPreviewResult>('/schedule/appointments/preview-series', {
    method: 'POST',
    headers: adminHeaders(adminToken),
    body: JSON.stringify(payload),
  })
}

export function updateAdminAppointment(
  id: string,
  adminToken: string,
  patch: Partial<AdminAppointmentPayload>,
) {
  return request<{ appointment: Appointment }>(`/schedule/appointments/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(adminToken),
    body: JSON.stringify(patch),
  })
}

function appendServiceDurations(
  params: URLSearchParams,
  serviceDurations?: (number | null)[],
) {
  if (!serviceDurations?.length) return
  params.set(
    'serviceDurations',
    serviceDurations.map((duration) =>
      duration != null && duration > 0 ? String(duration) : '',
    ).join(','),
  )
}

export function fetchAdminMultiSlots(
  date: string,
  serviceIds: string[],
  staffId: string,
  adminToken: string,
  excludeAppointmentId?: string,
  serviceDurations?: (number | null)[],
  staffAssignments?: string[],
) {
  const params = new URLSearchParams({ date, serviceIds: serviceIds.join(','), staffId })
  if (excludeAppointmentId) params.set('excludeAppointmentId', excludeAppointmentId)
  if (staffAssignments?.length) params.set('staffAssignments', staffAssignments.join(','))
  appendServiceDurations(params, serviceDurations)
  return request<{ slots?: string[]; slotsOverHours?: string[] }>(`/schedule/slots?${params}`, {
    headers: adminHeaders(adminToken),
  }).then((res) => ({ slots: res.slots ?? [], slotsOverHours: res.slotsOverHours ?? [] }))
}

export function fetchAdminDaySlots(
  date: string,
  serviceIds: string[],
  adminToken: string,
  excludeAppointmentId?: string,
  serviceDurations?: (number | null)[],
) {
  const params = new URLSearchParams({ date, serviceIds: serviceIds.join(',') })
  if (excludeAppointmentId) params.set('excludeAppointmentId', excludeAppointmentId)
  appendServiceDurations(params, serviceDurations)
  return request<{ slots?: string[] }>(`/schedule/day-slots?${params}`, {
    headers: adminHeaders(adminToken),
  }).then((res) => res.slots ?? [])
}

export function fetchAdminChainContinuation(
  date: string,
  serviceIds: string[],
  startTime: string,
  staffAssignments: string[],
  adminToken: string,
  options: {
    excludeAppointmentId?: string
    serviceDurations?: (number | null)[]
    serviceStartOverrides?: (string | undefined)[]
  } = {},
) {
  const params = new URLSearchParams({
    date,
    serviceIds: serviceIds.join(','),
    startTime,
    staffAssignments: staffAssignments.join(','),
  })
  if (options.excludeAppointmentId) {
    params.set('excludeAppointmentId', options.excludeAppointmentId)
  }
  appendServiceDurations(params, options.serviceDurations)
  if (options.serviceStartOverrides?.length) {
    params.set(
      'serviceStartOverrides',
      encodeServiceStartOverrides(options.serviceStartOverrides),
    )
  }
  return request<import('@/types/booking').BookingChainContinuation>(`/schedule/chain?${params}`, {
    headers: adminHeaders(adminToken),
  })
}

export function fetchStaffAtSlotAdmin(
  date: string,
  serviceId: string,
  startTime: string,
  adminToken: string,
) {
  const params = new URLSearchParams({ date, serviceId, startTime })
  return request<{ staff: { id: string; name: string; role: string | null }[] }>(
    `/schedule/staff-at-slot?${params}`,
    { headers: adminHeaders(adminToken) },
  ).then((res) => ({ staff: res.staff ?? [] }))
}

export function fetchAdminBlockSeries(adminToken: string, blockId: string) {
  return request<{ series: BlockSeriesMeta }>(`/schedule/blocks/${blockId}/series`, {
    headers: adminHeaders(adminToken),
  }).then((res) => res.series)
}

export function createAdminBlock(
  adminToken: string,
  payload: {
    staffId: string
    date: string
    startTime: string
    endTime: string
    note?: string
    scope?: BlockScope
    endDate?: string
  },
) {
  return request<{ block: { id: string }; series?: BlockSeriesMeta }>('/schedule/blocks', {
    method: 'POST',
    headers: adminHeaders(adminToken),
    body: JSON.stringify(payload),
  })
}

export function updateAdminBlock(
  adminToken: string,
  blockId: string,
  payload: {
    note?: string | null
    startTime?: string
    endTime?: string
    mode?: 'single' | 'series'
  },
) {
  return request<{
    block: { id: string; note: string | null; startTime?: string; endTime?: string }
  }>(`/schedule/blocks/${blockId}`, {
    method: 'PATCH',
    headers: adminHeaders(adminToken),
    body: JSON.stringify(payload),
  })
}

export function deleteAdminBlock(
  id: string,
  adminToken: string,
  mode: 'single' | 'series' = 'single',
) {
  const params = new URLSearchParams({ mode })
  return request<{ ok: true }>(`/schedule/blocks/${id}?${params}`, {
    method: 'DELETE',
    headers: adminHeaders(adminToken),
  })
}

export function fetchCustomers(adminToken: string, q?: string) {
  const params = new URLSearchParams()
  if (q?.trim()) params.set('q', q.trim())
  const qs = params.toString()
  return request<{ customers: Customer[] }>(`/customers${qs ? `?${qs}` : ''}`, {
    headers: adminHeaders(adminToken),
  }).then((res) => ({ customers: res.customers ?? [] }))
}

export function fetchCustomerDetail(adminToken: string, phone: string) {
  return request<CustomerDetail>(`/customers/${encodeURIComponent(phone)}`, {
    headers: adminHeaders(adminToken),
  })
}

export function sendCustomerReviewRequest(
  adminToken: string,
  phone: string,
  options?: { appointmentId?: string },
) {
  return request<{ reviewRequestSentAt: string }>(
    `/customers/${encodeURIComponent(phone)}/review-request`,
    {
      method: 'POST',
      headers: adminHeaders(adminToken),
      body: JSON.stringify(options ?? {}),
    },
  )
}

export function updateCustomer(
  adminToken: string,
  phone: string,
  payload: {
    phone?: string
    firstName: string
    lastName?: string
    email?: string | null
    notes?: string | null
    locale?: 'es' | 'en'
    birthdate?: string | null
    replaceExisting?: boolean
    members?: { id?: string; firstName: string; relationship?: string }[]
  },
) {
  return request<{ customer: CustomerDetail['customer'] }>(
    `/customers/${encodeURIComponent(phone)}`,
    {
      method: 'PATCH',
      headers: adminHeaders(adminToken),
      body: JSON.stringify(payload),
    },
  )
}

export function createCustomer(
  adminToken: string,
  payload: {
    phone: string
    firstName: string
    lastName?: string
    email?: string | null
    notes?: string | null
    locale?: 'es' | 'en'
    birthdate?: string | null
    replaceExisting?: boolean
    members?: { id?: string; firstName: string; relationship?: string }[]
  },
) {
  return request<{ customer: CustomerDetail['customer'] }>('/customers', {
    method: 'POST',
    headers: adminHeaders(adminToken),
    body: JSON.stringify(payload),
  })
}

export function fetchBirthdayMessageTemplates(adminToken: string) {
  return request<{ templates: { es: string; en: string } }>('/admin/birthday-message', {
    headers: adminHeaders(adminToken),
  })
}

export function updateBirthdayMessageTemplates(
  adminToken: string,
  templates: { es?: string; en?: string },
) {
  return request<{ templates: { es: string; en: string } }>('/admin/birthday-message', {
    method: 'PUT',
    headers: adminHeaders(adminToken),
    body: JSON.stringify(templates),
  })
}

export type PendingMemberAppointment = {
  id: string
  date: string
  startTime: string
  serviceName: string
  staffName: string | null
}

export function fetchPendingMemberAppointments(
  adminToken: string,
  phone: string,
  memberId: string,
) {
  return request<{ appointments: PendingMemberAppointment[] }>(
    `/customers/${encodeURIComponent(phone)}/members/${encodeURIComponent(memberId)}/appointments`,
    { headers: adminHeaders(adminToken) },
  )
}

export function removeCustomerMember(
  adminToken: string,
  phone: string,
  memberId: string,
  action: 'cancel' | 'titular' | 'member',
  options?: { targetMemberId?: string; titularName?: string },
) {
  return request<{ ok: true }>(
    `/customers/${encodeURIComponent(phone)}/members/${encodeURIComponent(memberId)}/remove`,
    {
      method: 'POST',
      headers: adminHeaders(adminToken),
      body: JSON.stringify({
        action,
        targetMemberId: options?.targetMemberId,
        titularName: options?.titularName,
      }),
    },
  )
}

export function deleteCustomerMember(adminToken: string, phone: string, memberId: string) {
  return request<{ ok: true }>(
    `/customers/${encodeURIComponent(phone)}/members/${encodeURIComponent(memberId)}`,
    {
      method: 'DELETE',
      headers: adminHeaders(adminToken),
    },
  )
}

export function deleteCustomer(adminToken: string, phone: string) {
  return request<{ ok: true }>(`/customers/${encodeURIComponent(phone)}`, {
    method: 'DELETE',
    headers: adminHeaders(adminToken),
  })
}

export function fetchFullSchedule(adminToken: string) {
  return request<FullScheduleData>('/admin/schedule', {
    headers: adminHeaders(adminToken),
  })
}

export function updateSalonSchedule(
  adminToken: string,
  weeklyWindows: Record<number, ScheduleTimeRange[]>,
) {
  return request<SalonScheduleData>('/admin/schedule/salon', {
    method: 'PUT',
    headers: adminHeaders(adminToken),
    body: JSON.stringify({ weeklyWindows }),
  })
}

export function fetchStaffSpecialSchedule(
  adminToken: string,
  staffId: string,
  dateFrom?: string,
  dateTo?: string,
) {
  const params = new URLSearchParams()
  if (dateFrom) params.set('from', dateFrom)
  if (dateTo) params.set('to', dateTo)
  const qs = params.toString()
  return request<{ staffId: string; specialDays: SpecialDaysMap }>(
    `/admin/schedule/special/${encodeURIComponent(staffId)}${qs ? `?${qs}` : ''}`,
    { headers: adminHeaders(adminToken) },
  )
}

export function updateStaffSpecialSchedule(
  adminToken: string,
  staffId: string,
  specialDays: SpecialDaysMap,
) {
  return request<{ staffId: string; specialDays: SpecialDaysMap }>(
    `/admin/schedule/special/${encodeURIComponent(staffId)}`,
    {
      method: 'PUT',
      headers: adminHeaders(adminToken),
      body: JSON.stringify({ specialDays }),
    },
  )
}

export type SpecialAppointmentConflict = {
  appointmentId: string
  date: string
  startTime: string
  endTime: string
  customerName: string
  serviceId: string
  serviceName: string
  canAutoReassign: boolean
  suggestedStaffId: string | null
  suggestedStaffName: string | null
}

export function previewStaffSpecialAppointmentConflicts(
  adminToken: string,
  staffId: string,
  specialDays: SpecialDaysMap,
  dates: string[],
) {
  return request<{ conflicts: SpecialAppointmentConflict[] }>(
    `/admin/schedule/special/${encodeURIComponent(staffId)}/appointment-conflicts`,
    {
      method: 'POST',
      headers: adminHeaders(adminToken),
      body: JSON.stringify({ specialDays, dates }),
    },
  )
}

export function reassignStaffSpecialAppointmentConflicts(
  adminToken: string,
  staffId: string,
  appointmentIds: string[],
) {
  return request<{
    reassigned: { appointmentId: string; staffId: string; staffName: string }[]
    failed: { appointmentId: string; reason: string }[]
  }>(`/admin/schedule/special/${encodeURIComponent(staffId)}/reassign-conflicts`, {
    method: 'POST',
    headers: adminHeaders(adminToken),
    body: JSON.stringify({ appointmentIds }),
  })
}

export function deleteStaffSpecialDate(
  adminToken: string,
  staffId: string,
  date: string,
) {
  const params = new URLSearchParams({ date })
  return request<{ ok: true }>(
    `/admin/schedule/special/${encodeURIComponent(staffId)}?${params}`,
    { method: 'DELETE', headers: adminHeaders(adminToken) },
  )
}

export function fetchSalonSpecialSchedule(
  adminToken: string,
  dateFrom?: string,
  dateTo?: string,
) {
  const params = new URLSearchParams()
  if (dateFrom) params.set('from', dateFrom)
  if (dateTo) params.set('to', dateTo)
  const qs = params.toString()
  return request<{ specialDays: SpecialDaysMap }>(
    `/admin/schedule/salon/special${qs ? `?${qs}` : ''}`,
    { headers: adminHeaders(adminToken) },
  )
}

export function updateSalonSpecialSchedule(
  adminToken: string,
  specialDays: SpecialDaysMap,
) {
  return request<{ specialDays: SpecialDaysMap }>(
    '/admin/schedule/salon/special',
    {
      method: 'PUT',
      headers: adminHeaders(adminToken),
      body: JSON.stringify({ specialDays }),
    },
  )
}

export function deleteSalonSpecialDate(adminToken: string, date: string) {
  const params = new URLSearchParams({ date })
  return request<{ ok: true }>(`/admin/schedule/salon/special?${params}`, {
    method: 'DELETE',
    headers: adminHeaders(adminToken),
  })
}

export function updateStaffSchedule(
  adminToken: string,
  staffId: string,
  weeklyWindows: Record<number, ScheduleTimeRange[]>,
) {
  return request<{ staffId: string; weeklyWindows: Record<number, ScheduleTimeRange[]> }>(
    `/admin/schedule/staff/${encodeURIComponent(staffId)}`,
    {
      method: 'PUT',
      headers: adminHeaders(adminToken),
      body: JSON.stringify({ weeklyWindows }),
    },
  )
}

export type StatsVisitBracket = {
  id: string
  label: string
  min: number
  max: number | null
  count: number
  percentage: number
}

export type StatsResponse = {
  period: { from: string; to: string } | null
  appointmentCount: number
  appointmentsThisMonth: number | null
  newCustomers: number
  /** Clientes distintos que reservaron en el periodo. */
  customersWhoBooked: number
  /** Clientes con ≥ habitualMin citas en el periodo. */
  habitualCustomers: number
  /** % de clientes habituales sobre quienes reservaron. */
  habitualPercentage: number
  habitualMin: number
  bracketStarts: number[]
  /** Distribución por horquillas de visitas. */
  visitBrackets: StatsVisitBracket[]
  topServices: { id: string; name: string; count: number }[]
  /** Servicios con mayor % de clientes que los repiten. */
  recurringServices: {
    id: string
    name: string
    totalCustomers: number
    repeatingCustomers: number
    repeatVisits: number
    percentage: number
  }[]
  topStaff: { id: string; name: string; count: number }[]
  appointmentsByDay: { date: string; count: number }[]
  appointmentsByMonth: { month: string; count: number }[]
  originDistribution: { origin: string; count: number; percentage: number }[]
}

export type FetchStatsOptions = {
  from?: string
  to?: string
  /** Inicios de horquilla, p. ej. [1, 2, 4, 6, 10]. */
  bracketStarts?: number[]
  /** Mínimo de visitas para considerar cliente habitual. */
  habitualMin?: number
}

export function fetchStats(adminToken: string, options: FetchStatsOptions = {}) {
  const params = new URLSearchParams()
  if (options.from) params.set('from', options.from)
  if (options.to) params.set('to', options.to)
  if (options.bracketStarts?.length) {
    params.set('brackets', options.bracketStarts.join(','))
  }
  if (options.habitualMin != null) {
    params.set('habitualMin', String(options.habitualMin))
  }
  const qs = params.toString()
  return request<StatsResponse>(`/admin/stats${qs ? `?${qs}` : ''}`, {
    headers: adminHeaders(adminToken),
  })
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

export type ServiceCustomersResponse = {
  service: { id: string; name: string }
  period: { from: string; to: string } | null
  customers: ServiceCustomerStats[]
}

export function fetchServiceCustomers(
  adminToken: string,
  serviceId: string,
  options: { from?: string; to?: string } = {},
) {
  const params = new URLSearchParams()
  if (options.from) params.set('from', options.from)
  if (options.to) params.set('to', options.to)
  const qs = params.toString()
  return request<ServiceCustomersResponse>(
    `/admin/stats/services/${encodeURIComponent(serviceId)}/customers${qs ? `?${qs}` : ''}`,
    { headers: adminHeaders(adminToken) },
  )
}

// ── Staff CRUD ──────────────────────────────────────────────────────

export type AdminStaffMember = {
  id: string
  name: string
  role: string | null
  phone: string | null
  email: string | null
  active: boolean
  sortOrder: number
  categoryIds: string[]
  createdAt: string
  updatedAt: string
}

export function fetchAdminStaff(adminToken: string) {
  return request<{ staff: AdminStaffMember[] }>('/admin/staff', {
    headers: adminHeaders(adminToken),
  })
}

export function createAdminStaff(
  adminToken: string,
  data: {
    id?: string
    name: string
    role: string | null
    phone: string | null
    email: string | null
    sortOrder: number
    categoryIds: string[]
  },
) {
  return request<{ staff: AdminStaffMember }>('/admin/staff', {
    method: 'POST',
    headers: adminHeaders(adminToken),
    body: JSON.stringify(data),
  })
}

export function updateAdminStaff(
  adminToken: string,
  id: string,
  data: {
    name?: string
    role?: string | null
    phone?: string | null
    email?: string | null
    active?: boolean
    sortOrder?: number
    categoryIds?: string[]
  },
) {
  return request<{ ok: true }>(`/admin/staff/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(adminToken),
    body: JSON.stringify(data),
  })
}

export function deleteAdminStaff(adminToken: string, id: string) {
  return request<{ ok: true }>(`/admin/staff/${id}`, {
    method: 'DELETE',
    headers: adminHeaders(adminToken),
  })
}
