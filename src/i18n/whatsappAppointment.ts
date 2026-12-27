import { GOOGLE_REVIEW_WRITE_URL } from '@/data/googleReview'
import { isColorGroupWashRow } from '@/lib/booking/occupancy'
import { formatDisplayDate } from '@/lib/core/dates'
import { memberNameWithoutKinship } from '@/lib/customer/relationship'
import type { AppointmentRow } from '@server/pg/types'
import type { Locale } from './types'
import { getTranslation } from './translations'
import { appointmentLocale } from './localeHelpers'

const SALON_ADDRESS = 'Av. las Palmeras, 8, Local 18, 29630 Benalmádena'
const SALON_PHONE = '952 443 686'

type MessageKind = 'confirmation' | 'rescheduled' | 'updated' | 'reminder' | 'cancelled' | 'no_show'

function visibleBookingGroupRows(rows: AppointmentRow[]): AppointmentRow[] {
  return rows
    .filter((row) => !isColorGroupWashRow(row.color_group_role))
    .sort((a, b) => a.start_time.localeCompare(b.start_time) || a.id.localeCompare(b.id))
}

function resolveGroupRows(
  row: AppointmentRow,
  groupRows?: AppointmentRow[],
): AppointmentRow[] {
  const rows =
    groupRows && groupRows.length > 0
      ? visibleBookingGroupRows(groupRows)
      : visibleBookingGroupRows([row])
  return rows.length > 0 ? rows : [row]
}

function hasMultipleDistinctAttendees(rows: AppointmentRow[]): boolean {
  if (rows.length <= 1) return false
  const keys = new Set(
    rows.map((r) => (r.customer_member_id ? `member:${r.customer_member_id}` : `self:${r.customer_name}`)),
  )
  return keys.size > 1
}

function formatRowAttendeeShortName(apt: AppointmentRow, principalFirstName: string): string {
  if (!apt.customer_member_id) return principalFirstName
  const cleaned = memberNameWithoutKinship(apt.customer_name)
  return cleaned || apt.customer_name
}

function appendServiceLines(
  lines: string[],
  rows: AppointmentRow[],
  wa: ReturnType<typeof getTranslation>['whatsappAppointment'],
  principalFirstName: string,
): void {
  if (rows.length <= 1) {
    const apt = rows[0]
    lines.push(`💇 ${apt.service_name}`)
    return
  }

  const showAttendeePerRow = hasMultipleDistinctAttendees(rows)
  lines.push(`💇 ${wa.treatmentsHeading}`)
  for (const apt of rows) {
    if (showAttendeePerRow) {
      const who = formatRowAttendeeShortName(apt, principalFirstName)
      lines.push(`   • ${apt.service_name} — ${who}`)
    } else {
      lines.push(`   • ${apt.service_name}`)
    }
  }
}

export function buildWhatsAppAppointmentMessage(
  row: AppointmentRow,
  kind: MessageKind,
  options?: {
    manageUrl?: string | null
    bookingUrl?: string | null
    groupRows?: AppointmentRow[]
    /** Nombre del titular. Si falta, se usa el de la cita. */
    principalFirstName?: string | null
    /** Nombre del miembro, sin parentesco, si la cita no es para el titular. */
    memberName?: string | null
  },
): string {
  const locale = appointmentLocale(row)
  const wa = getTranslation(locale).whatsappAppointment
  const firstName =
    options?.principalFirstName?.trim() ||
    row.customer_name.trim().split(/\s+/)[0] ||
    row.customer_name
  const groupRows = resolveGroupRows(row, options?.groupRows)
  const multiAttendee = hasMultipleDistinctAttendees(groupRows)
  const memberName = multiAttendee ? null : (options?.memberName?.trim() || null)

  const heading =
    kind === 'confirmation'
      ? wa.confirmationHeading(memberName)
      : kind === 'rescheduled'
        ? wa.rescheduledHeading(memberName)
        : kind === 'updated'
          ? wa.visitUpdatedHeading(memberName)
          : kind === 'reminder'
            ? wa.reminderHeading(memberName)
            : kind === 'no_show'
              ? wa.noShowHeading(memberName)
              : wa.cancelledHeading(memberName)

  const dateLabel = formatDisplayDate(row.appointment_date, locale)
  const visitStart = groupRows[0]?.start_time ?? row.start_time

  const lines = [
    wa.greeting(firstName),
    '',
    heading,
    '',
    `📅 ${dateLabel}`,
    `🕐 ${visitStart}`,
  ]

  appendServiceLines(lines, groupRows, wa, firstName)

  if (kind === 'cancelled' || kind === 'no_show') {
    const rebookLabel = kind === 'no_show' ? wa.noShowRebookLabel : wa.bookAgainLabel
    if (options?.bookingUrl) {
      lines.push('', `${rebookLabel} ${options.bookingUrl}`)
    }
    const closing = kind === 'no_show' ? wa.closingNoShow : wa.closingThanks
    lines.push('', `📍 ${SALON_ADDRESS}`, `📞 ${SALON_PHONE}`, '', closing)
    return lines.join('\n')
  }

  if (options?.manageUrl) {
    lines.push('', wa.manageLinkLabel, options.manageUrl)
  }

  lines.push('', `📍 ${SALON_ADDRESS}`, `📞 ${SALON_PHONE}`, '', wa.closingConfirmed)
  return lines.join('\n')
}

export function buildGoogleReviewRequestMessage(locale: Locale, firstName: string): string {
  const wa = getTranslation(locale).whatsappAppointment
  const name = firstName.trim() || firstName
  return [
    wa.greeting(name),
    '',
    wa.reviewRequestHeading,
    '',
    `${wa.reviewRequestLinkLabel}`,
    GOOGLE_REVIEW_WRITE_URL,
    '',
    wa.reviewRequestClosing,
    '',
    `📍 ${SALON_ADDRESS}`,
    `📞 ${SALON_PHONE}`,
  ].join('\n')
}

/** Filas visibles de un grupo de reserva (sin lavados enlazados). */
export function filterWhatsAppBookingGroupRows(rows: AppointmentRow[]): AppointmentRow[] {
  return visibleBookingGroupRows(rows)
}
