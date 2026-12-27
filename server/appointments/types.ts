import type { Locale } from '@/i18n/types'
import type { SeriesScope } from '@server/appointments/seriesDates.js'
import type { SeriesConflictResolution } from '@server/appointments/recurringChain.js'
import type { MemberLink, ServiceMemberInput } from '@server/customers/members.js'

export type CreateAppointmentInput = {
  serviceId?: string
  serviceIds?: string[]
  staffId: string
  /** Un profesional por tratamiento (reserva multi); si falta, se repite staffId. */
  staffAssignments?: string[]
  /** Horas de inicio por tratamiento (misma longitud que serviceIds); si falta, se encadenan. */
  serviceStartTimes?: string[]
  /** Duración personalizada por tratamiento (minutos). Si no se envía, se usa la del catálogo. */
  serviceDurations?: (number | null)[]
  date: string
  startTime: string
  customerName?: string
  customerFirstName?: string
  customerLastName?: string
  customerPhone: string
  customerEmail?: string
  customerNotes?: string
  notes?: string
  /** YYYY-MM-DD — obligatorio en reserva pública de cliente nuevo. */
  birthdate?: string | null
  /** Reserva pública: cliente habitual (solo móvil); usa ficha existente. */
  returningCustomer?: boolean
  forStaffPortal?: boolean
  locale?: Locale
  /**
   * Confirma actualizar `customers.locale`.
   * - Reserva pública (cliente habitual): tras el aviso de cambio de idioma.
   * - Agenda: solo si el personal cambia el selector a propósito.
   * Sin esto, ficha existente conserva su idioma.
   */
  updateCustomerLocale?: boolean
  /** Idioma en ficha del cliente (agenda); si no se envía, se usa el guardado o español. */
  customerLocale?: Locale
  /** Repetición periódica (agenda, uno o varios tratamientos). */
  scope?: SeriesScope
  endDate?: string
  /** Resoluciones de conflictos para series con múltiples tratamientos. */
  conflictResolutions?: SeriesConflictResolution[]
  /** Agenda fuera de horario / salta comprobación de disponibilidad (solo backoffice). */
  forceSchedule?: boolean
  /** Agenda admin: permite solapar con otras citas del mismo profesional. */
  allowAppointmentOverlap?: boolean
  /** Al editar, excluye esta cita de la comprobación de disponibilidad. */
  excludeAppointmentId?: string
  /**
   * No enviar avisos de «cita nueva» (email admin ni WhatsApp de confirmación).
   * Usado al recrear una visita tras editarla en agenda; el update ya manda
   * «modificada» por WhatsApp si corresponde.
   */
  skipCustomerWhatsApp?: boolean
  /**
   * Agenda staff/admin: si true, envía el WhatsApp de confirmación al cliente.
   * En /reservar la confirmación se envía siempre (no hace falta este flag).
   */
  notifyCustomerWhatsApp?: boolean
  /** Agenda: cita sin ficha de cliente (teléfono temporal interno). */
  guestCustomer?: boolean
  /** Reserva pública: cita para el titular (`self`) o para otra persona (`other`). */
  appointmentFor?: 'self' | 'other'
  /** Miembro ya guardado en la ficha, si `appointmentFor` es `other`. */
  memberId?: string
  /** Nombre de un miembro nuevo, si `appointmentFor` es `other` y no hay `memberId`. */
  memberName?: string
  /** Parentesco del miembro nuevo respecto al titular. */
  memberRelationship?: string
  /** Destinatario por tratamiento (misma longitud que `serviceIds`). */
  serviceMembers?: ServiceMemberInput[]
  /** Lo rellena el servidor al preparar la ficha; no lo envía el cliente. */
  memberLink?: MemberLink | null
}

export type UpdateAppointmentInput = {
  serviceId?: string
  /** Varios tratamientos; si tiene más de uno, se reemplaza la cita entera. */
  serviceIds?: string[]
  /** Hora de inicio por tratamiento (misma longitud que serviceIds). */
  serviceStartTimes?: string[]
  /** Duración personalizada por tratamiento (minutos). Si no se envía, se usa la del catálogo. */
  serviceDurations?: (number | null)[]
  /** Profesional por tratamiento (misma longitud que serviceIds). Si falta en posición i, usa staffId. */
  staffAssignments?: string[]
  staffId?: string
  date?: string
  startTime?: string
  customerName?: string
  customerFirstName?: string
  customerLastName?: string
  customerPhone?: string
  customerEmail?: string | null
  customerNotes?: string | null
  notes?: string | null
  customerLocale?: Locale
  /** Solo actualizar idioma de ficha si el personal lo cambió a propósito. */
  updateCustomerLocale?: boolean
  /** Si es `false`, no se envía WhatsApp de reprogramación (p. ej. elección del admin). */
  notifyCustomerWhatsApp?: boolean
  /** Agenda fuera de horario / salta comprobación de disponibilidad (solo backoffice). */
  forceSchedule?: boolean
  /** Agenda: cita sin ficha de cliente (teléfono temporal interno). */
  guestCustomer?: boolean
  /** Si se envía, cambia para quién es la cita. Si falta, se conserva el miembro actual. */
  appointmentFor?: 'self' | 'other'
  memberId?: string
  memberName?: string
  memberRelationship?: string
  /** Destinatario por tratamiento (misma longitud que `serviceIds`). */
  serviceMembers?: ServiceMemberInput[]
}
