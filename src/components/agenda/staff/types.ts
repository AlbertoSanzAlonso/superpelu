import { splitCustomerName } from '@/lib/customer/name'
import {
  formatMemberAppointmentName,
  formatMemberLabel,
  memberNameWithoutKinship,
} from '@/lib/customer/relationship'
import { isGuestCustomerPhone } from '@/lib/customer/guestPhone'
import { normalizeLocale, type Locale } from '@/i18n/types'
import type { DayScheduleAppointment, ServiceMemberPayload } from '@/types/booking'
import type { AppointmentRecurrenceScope } from '@/types/appointmentSeries'

export type HouseholdMemberDraft = {
  id: string
  firstName: string
  relationship: string
  /** Esta cita es para esta persona, no para el titular. */
  attendee: boolean
}

export type AppointmentDraft = {
  serviceIds: string[]
  /** Hora de inicio individual por tratamiento (misma longitud que serviceIds); si vacío, se encadenan desde startTime. */
  serviceStartTimes: string[]
  /** Duración personalizada por tratamiento (minutos). Si es null/undefined, se usa la del catálogo. */
  serviceDurations: (number | null)[]
  /** Profesional asignado por tratamiento (misma longitud que serviceIds). Si vacío en posición i, usa el profesional activo. */
  staffAssignments: string[]
  /**
   * Miembro asignado por tratamiento (misma longitud que `serviceIds`).
   * `''` = titular; otro valor = `id` en `householdMembers` (guardado o `new:...`).
   */
  serviceMemberIds: string[]
  startTime: string
  /** Fecha de la cita (YYYY-MM-DD). Al editar, permite cambiarla a un día distinto al de la agenda. */
  date: string
  customerFirstName: string
  customerLastName: string
  customerPhone: string
  customerEmail: string
  /** Notas en la ficha del cliente (`customers.notes`). */
  customerNotes: string
  /** Notas de esta cita (`appointments.notes`). */
  notes: string
  /** Idioma en ficha del cliente (`customers.locale`). */
  customerLocale: Locale
  /** Personas del mismo teléfono. `attendee` es quien viene a esta cita. */
  householdMembers: HouseholdMemberDraft[]
  recurrenceScope: AppointmentRecurrenceScope
  recurrenceEndDate: string
}

export const EMPTY_APPOINTMENT_DRAFT: AppointmentDraft = {
  serviceIds: [],
  serviceStartTimes: [],
  serviceDurations: [],
  staffAssignments: [],
  serviceMemberIds: [],
  startTime: '',
  date: '',
  customerFirstName: '',
  customerLastName: '',
  customerPhone: '',
  customerEmail: '',
  customerNotes: '',
  notes: '',
  customerLocale: 'es',
  householdMembers: [],
  recurrenceScope: 'single',
  recurrenceEndDate: '',
}

export function householdMembersForAppointment(
  members: { id: string; firstName: string; relationship: string }[],
  attendeeId: string | null | undefined,
  attendeeNameFallback = '',
  siblings?: ReadonlyArray<{ customerMemberId?: string | null; customerName?: string }>,
): HouseholdMemberDraft[] {
  const attendeeIds = new Set<string>()
  if (attendeeId) attendeeIds.add(attendeeId)
  if (siblings) {
    for (const sibling of siblings) {
      if (sibling.customerMemberId) attendeeIds.add(sibling.customerMemberId)
    }
  }

  const list = members.map((member) => ({
    id: member.id,
    firstName: member.firstName,
    relationship: member.relationship,
    attendee: attendeeIds.has(member.id),
  }))

  const ensureFallback = (id: string | null | undefined, rawName: string | undefined) => {
    if (!id || list.some((m) => m.id === id)) return
    const cleaned = memberNameWithoutKinship(rawName ?? '').trim()
    if (!cleaned) return
    list.push({
      id,
      firstName: cleaned,
      relationship: '',
      attendee: true,
    })
  }

  ensureFallback(attendeeId, attendeeNameFallback)
  if (siblings) {
    for (const sibling of siblings) {
      ensureFallback(sibling.customerMemberId, sibling.customerName)
    }
  }
  return list
}

export const NEW_MEMBER_ID_PREFIX = 'new:'

/** Sincroniza `attendee` en `householdMembers` a partir de `serviceMemberIds`. */
export function syncHouseholdMembersAttendees(
  members: HouseholdMemberDraft[],
  serviceMemberIds: readonly string[],
): HouseholdMemberDraft[] {
  const active = new Set(serviceMemberIds.filter(Boolean))
  return members.map((member) => ({
    ...member,
    attendee: active.has(member.id),
  }))
}

/**
 * ID del miembro para el tratamiento en `index` (`''` = titular).
 * Si `serviceMemberIds` aún está vacío (p. ej. 1 tratamiento o antes de añadir servicio),
 * toma el miembro marcado con `attendee` si existe.
 */
export function effectiveServiceMemberId(
  draft: Pick<AppointmentDraft, 'serviceIds' | 'serviceMemberIds' | 'householdMembers'>,
  index: number,
): string {
  const validIds = new Set(draft.householdMembers.map((m) => m.id))
  if (index < draft.serviceMemberIds.length) {
    const raw = draft.serviceMemberIds[index] ?? ''
    return raw && validIds.has(raw) ? raw : ''
  }
  if (draft.serviceMemberIds.length === 0 && index === 0) {
    const fallback = draft.householdMembers.find((m) => m.attendee)?.id ?? ''
    return fallback && validIds.has(fallback) ? fallback : ''
  }
  return ''
}

/** Construye el array `serviceMembers` alineado con `keptIndexes` de `draft.serviceIds`. */
export function buildServiceMembersPayload(
  draft: Pick<AppointmentDraft, 'serviceIds' | 'serviceMemberIds' | 'householdMembers'>,
  keptIndexes: readonly number[],
): ServiceMemberPayload[] {
  return keptIndexes.map((formIndex) => {
    const memberId = effectiveServiceMemberId(draft, formIndex)
    const member = memberId
      ? draft.householdMembers.find((m) => m.id === memberId)
      : undefined
    const name = member?.firstName.trim() ?? ''
    if (!member || !name) {
      return { appointmentFor: 'self' }
    }
    if (member.id.startsWith(NEW_MEMBER_ID_PREFIX)) {
      return {
        appointmentFor: 'other',
        draftMemberKey: member.id,
        memberName: name,
        memberRelationship: member.relationship,
      }
    }
    return {
      appointmentFor: 'other',
      memberId: member.id,
    }
  })
}

export function draftHasAnyOtherMember(
  draft: Pick<AppointmentDraft, 'serviceIds' | 'serviceMemberIds' | 'householdMembers'>,
): boolean {
  const keptIndexes = draft.serviceIds
    .map((id, i) => (id ? i : -1))
    .filter((i) => i >= 0)
  if (keptIndexes.length > 0) {
    return buildServiceMembersPayload(draft, keptIndexes).some(
      (item) => item.appointmentFor === 'other',
    )
  }
  return draft.householdMembers.some((m) => m.attendee && Boolean(m.firstName.trim()))
}

/** Datos de miembro para la cita. Vacío si es del titular, salvo `explicitSelf`. */
export function appointmentMemberBooking(
  members: HouseholdMemberDraft[],
  options?: { explicitSelf?: boolean },
): {
  appointmentFor?: 'self' | 'other'
  memberId?: string
  memberName?: string
  memberRelationship?: string
} {
  const attendee = members.find((member) => member.attendee)
  if (!attendee) return options?.explicitSelf ? { appointmentFor: 'self' } : {}
  const name = attendee.firstName.trim()
  if (!name) return options?.explicitSelf ? { appointmentFor: 'self' } : {}
  if (attendee.id.startsWith(NEW_MEMBER_ID_PREFIX)) {
    return {
      appointmentFor: 'other',
      memberName: name,
      memberRelationship: attendee.relationship,
    }
  }
  return { appointmentFor: 'other', memberId: attendee.id }
}

export function formatHouseholdMembersField(
  members: HouseholdMemberDraft[],
  titularFirstName = '',
): string {
  return members
    .map((member) => {
      const name = titularFirstName.trim()
        ? formatMemberAppointmentName(member.firstName, member.relationship, titularFirstName)
        : formatMemberLabel(member.firstName, member.relationship)
      if (!name) return ''
      return member.attendee ? `${name} (esta cita)` : name
    })
    .filter(Boolean)
    .join(', ')
}

export function appointmentToDraft(
  apt: DayScheduleAppointment,
  customerProfile?: {
    email: string | null
    notes: string | null
    locale?: string | null
  },
  /** Hermanos del mismo booking_group_id ordenados por startTime (incluye apt). */
  siblings?: DayScheduleAppointment[],
  /** Fecha de la cita (YYYY-MM-DD). Se usa para permitir cambiarla al editar. */
  appointmentDate?: string,
): AppointmentDraft {
  const profileFirstName = apt.profileFirstName?.trim() ?? ''
  const profileLastName = apt.profileLastName?.trim() ?? ''
  const hasProfile = profileFirstName.length > 0
  const snapshot = hasProfile
    ? { firstName: profileFirstName, lastName: profileLastName }
    : splitCustomerName(apt.customerName)
  const base = {
    customerFirstName: snapshot.firstName,
    customerLastName: snapshot.lastName,
    customerPhone: isGuestCustomerPhone(apt.customerPhone) ? '' : apt.customerPhone,
    customerEmail: apt.customerEmail ?? customerProfile?.email ?? '',
    customerNotes: customerProfile?.notes ?? apt.customerNotes ?? '',
    notes: apt.notes ?? '',
    customerLocale: normalizeLocale(customerProfile?.locale ?? apt.customerLocale),
    householdMembers: householdMembersForAppointment(
      apt.householdMembers ?? [],
      apt.customerMemberId,
      apt.customerName,
      siblings,
    ),
    recurrenceScope: 'single' as AppointmentRecurrenceScope,
    recurrenceEndDate: '',
    date: appointmentDate ?? '',
  }

  if (siblings && siblings.length > 1) {
    // Ordenar por hora de inicio y poblar el grupo completo
    const sorted = [...siblings].sort((a, b) => (a.startTime < b.startTime ? -1 : 1))
    return {
      ...base,
      serviceIds: sorted.map((s) => s.serviceId),
      serviceStartTimes: sorted.map((s) => s.startTime),
      serviceDurations: sorted.map((s) => s.durationMinutes),
      staffAssignments: sorted.map((s) => s.staffId ?? ''),
      serviceMemberIds: sorted.map((s) => s.customerMemberId ?? ''),
      startTime: sorted[0]!.startTime,
    }
  }

  return {
    ...base,
    serviceIds: [apt.serviceId],
    serviceStartTimes: [],
    serviceDurations: [apt.durationMinutes],
    staffAssignments: [apt.staffId ?? ''],
    serviceMemberIds: [apt.customerMemberId ?? ''],
    startTime: apt.startTime,
  }
}
