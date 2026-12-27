import type { AppointmentRow } from '@server/db.js'
import { isGuestCustomerPhone } from '@/lib/customer/guestPhone'
import { memberNameWithoutKinship } from '@/lib/customer/relationship'
import { getCustomer } from '@server/customers/index.js'
import { getCustomerMember } from '@server/customers/members.js'
import {
  localizeAppointmentsForCustomer,
  resolveCustomerFacingLocale,
} from '@server/appointments/bookingLocale.js'
import { getAppointmentById, getAppointmentsByBookingGroup } from '@server/appointments/queries.js'
import { isColorGroupWashRow } from '@/lib/booking/occupancy'
import {
  buildWhatsAppAppointmentMessage,
  filterWhatsAppBookingGroupRows,
} from '@/i18n/whatsappAppointment'
import {
  getOpenWaConfig,
  openWaEnsureStarted,
  phoneToWhatsAppChatId,
} from '@server/notifications/openwa.js'
import { sendWhatsAppWithLogoHeader } from '@server/notifications/branding.js'
import { buildBookingUrl, buildManageUrl } from '@server/appointments/links.js'

async function localizeWhatsAppRows(
  row: AppointmentRow,
  groupRows?: AppointmentRow[],
): Promise<{ row: AppointmentRow; groupRows?: AppointmentRow[] }> {
  const locale = await resolveCustomerFacingLocale(row.customer_phone, row.locale)
  const [localizedRow] = await localizeAppointmentsForCustomer([row], locale)
  const localizedGroup = groupRows
    ? await localizeAppointmentsForCustomer(groupRows, locale)
    : undefined
  return { row: localizedRow!, groupRows: localizedGroup }
}

async function resolveWhatsAppAddressee(
  row: AppointmentRow,
  groupRows?: AppointmentRow[],
): Promise<{
  principalFirstName: string
  memberName: string | null
}> {
  const customer = isGuestCustomerPhone(row.customer_phone)
    ? undefined
    : await getCustomer(row.customer_phone)
  const principalFirstName =
    customer?.first_name.trim() ||
    row.customer_name.trim().split(/\s+/)[0] ||
    row.customer_name

  const effectiveRows = groupRows && groupRows.length > 0 ? groupRows : [row]
  const distinctKeys = new Set(
    effectiveRows.map((r) => (r.customer_member_id ? `member:${r.customer_member_id}` : '__self__')),
  )
  if (distinctKeys.size > 1) {
    return { principalFirstName, memberName: null }
  }

  const targetRow = effectiveRows[0] ?? row
  if (!targetRow.customer_member_id) {
    return { principalFirstName, memberName: null }
  }

  const member = await getCustomerMember(targetRow.customer_phone, targetRow.customer_member_id)
  const memberName = member?.firstName.trim() || memberNameWithoutKinship(targetRow.customer_name)
  return { principalFirstName, memberName: memberName || null }
}

async function sendCustomerWhatsApp(
  row: AppointmentRow,
  text: string,
): Promise<string | undefined> {
  if (isGuestCustomerPhone(row.customer_phone)) return undefined
  await openWaEnsureStarted()
  const chatId = phoneToWhatsAppChatId(row.customer_phone)
  const locale = await resolveCustomerFacingLocale(row.customer_phone, row.locale)
  return sendWhatsAppWithLogoHeader(chatId, text, locale)
}

export async function buildAppointmentReminderMessage(row: AppointmentRow): Promise<string> {
  const groupRows = row.booking_group_id
    ? filterWhatsAppBookingGroupRows(await getAppointmentsByBookingGroup(row.booking_group_id))
    : undefined
  const localized = await localizeWhatsAppRows(row, groupRows)
  const addressee = await resolveWhatsAppAddressee(localized.row, localized.groupRows)
  return buildWhatsAppAppointmentMessage(localized.row, 'reminder', {
    manageUrl: buildManageUrl(localized.row),
    groupRows: localized.groupRows,
    ...addressee,
  })
}

export async function buildAppointmentCancelledMessage(
  row: AppointmentRow,
  groupRows?: AppointmentRow[],
): Promise<string> {
  const localized = await localizeWhatsAppRows(row, groupRows)
  const addressee = await resolveWhatsAppAddressee(localized.row, localized.groupRows)
  return buildWhatsAppAppointmentMessage(localized.row, 'cancelled', {
    bookingUrl: buildBookingUrl(),
    groupRows: localized.groupRows,
    ...addressee,
  })
}

export async function buildAppointmentVisitUpdatedMessage(
  row: AppointmentRow,
): Promise<string> {
  const groupRows = row.booking_group_id
    ? filterWhatsAppBookingGroupRows(
        (await getAppointmentsByBookingGroup(row.booking_group_id)).filter(
          (apt) => apt.status === 'confirmed',
        ),
      )
    : undefined
  const localized = await localizeWhatsAppRows(row, groupRows)
  const addressee = await resolveWhatsAppAddressee(localized.row, localized.groupRows)
  return buildWhatsAppAppointmentMessage(localized.row, 'updated', {
    manageUrl: buildManageUrl(localized.row),
    groupRows: localized.groupRows,
    ...addressee,
  })
}

export async function buildAppointmentNoShowMessage(row: AppointmentRow): Promise<string> {
  const localized = await localizeWhatsAppRows(row)
  const addressee = await resolveWhatsAppAddressee(localized.row)
  return buildWhatsAppAppointmentMessage(localized.row, 'no_show', {
    bookingUrl: buildBookingUrl(),
    ...addressee,
  })
}

export async function buildAppointmentConfirmationMessage(
  row: AppointmentRow,
): Promise<string> {
  const groupRows = row.booking_group_id
    ? filterWhatsAppBookingGroupRows(await getAppointmentsByBookingGroup(row.booking_group_id))
    : undefined
  const localized = await localizeWhatsAppRows(row, groupRows)
  const addressee = await resolveWhatsAppAddressee(localized.row, localized.groupRows)
  return buildWhatsAppAppointmentMessage(localized.row, 'confirmation', {
    manageUrl: buildManageUrl(localized.row),
    groupRows: localized.groupRows,
    ...addressee,
  })
}

export async function notifyAppointmentUpdated(row: AppointmentRow): Promise<void> {
  const config = getOpenWaConfig()
  if (!config) return
  if (row.status === 'cancelled' || row.status === 'no_show') return
  // El lavado enlazado se gestiona en agenda; el cliente solo recibe aviso si cambia la coloración.
  if (isColorGroupWashRow(row.color_group_role)) return

  const text = await buildAppointmentVisitUpdatedMessage(row)
  const messageId = await sendCustomerWhatsApp(row, text)
  console.log(
    `Superpelu WhatsApp: modificación confirmada a ${row.customer_phone}${messageId ? ` (${messageId})` : ''}`,
  )
}

/**
 * WhatsApp de confirmación al crear la cita.
 * /reservar lo envía siempre; en agenda solo si el staff elige avisar.
 * El recordatorio ~24h lo gestiona el scheduler por separado.
 */
export async function notifyAppointmentCreated(row: AppointmentRow): Promise<void> {
  const config = getOpenWaConfig()
  if (!config) return
  if (row.status === 'cancelled' || row.status === 'no_show') return
  if (isColorGroupWashRow(row.color_group_role)) return
  if (isGuestCustomerPhone(row.customer_phone)) return

  const fresh = (await getAppointmentById(row.id)) ?? row
  const text = await buildAppointmentConfirmationMessage(fresh)
  const messageId = await sendCustomerWhatsApp(fresh, text)
  console.log(
    `Superpelu WhatsApp: confirmación de reserva a ${row.customer_phone}${messageId ? ` (${messageId})` : ''}`,
  )
}

/** @deprecated Usar notifyAppointmentUpdated (mismo mensaje: cita modificada). */
export async function notifyAppointmentRescheduled(row: AppointmentRow): Promise<void> {
  return notifyAppointmentUpdated(row)
}

/** Envía el recordatorio de 24h. Devuelve true si se envió (para marcar la cita). */
export async function sendAppointmentReminder(row: AppointmentRow): Promise<boolean> {
  const config = getOpenWaConfig()
  if (!config) return false
  if (row.status === 'cancelled' || row.status === 'no_show') return false

  const text = await buildAppointmentReminderMessage(row)
  const messageId = await sendCustomerWhatsApp(row, text)
  console.log(
    `Superpelu WhatsApp: recordatorio enviado a ${row.customer_phone}${messageId ? ` (${messageId})` : ''}`,
  )
  return true
}

/** Seguimiento tras marcar inasistencia desde la agenda. */
export async function notifyAppointmentNoShow(row: AppointmentRow): Promise<void> {
  const config = getOpenWaConfig()
  if (!config) return
  if (isColorGroupWashRow(row.color_group_role)) return

  const text = await buildAppointmentNoShowMessage(row)
  const messageId = await sendCustomerWhatsApp(row, text)
  console.log(
    `Superpelu WhatsApp: inasistencia enviada a ${row.customer_phone}${messageId ? ` (${messageId})` : ''}`,
  )
}

/** Confirmación tras cancelar una cita (agenda o cuando se pide avisar al cliente). */
export async function notifyAppointmentCancelled(
  row: AppointmentRow,
  groupRows?: AppointmentRow[],
): Promise<void> {
  const config = getOpenWaConfig()
  if (!config) return

  const resolvedGroupRows =
    groupRows ??
    (row.booking_group_id
      ? filterWhatsAppBookingGroupRows(await getAppointmentsByBookingGroup(row.booking_group_id))
      : undefined)

  const text = await buildAppointmentCancelledMessage(row, resolvedGroupRows)
  const messageId = await sendCustomerWhatsApp(row, text)
  console.log(
    `Superpelu WhatsApp: cancelación confirmada a ${row.customer_phone}${messageId ? ` (${messageId})` : ''}`,
  )
}

/** Evita reenvíos si el cliente pulsa dos veces seguidas mientras OpenWA responde. */
const visitFinishInFlight = new Set<string>()
const visitFinishSentAt = new Map<string, number>()
/** Solo anti doble-clic; no bloquear un segundo resumen tras otro cambio real. */
const VISIT_FINISH_DEDUP_MS = 8_000

/** Resumen de visita multi-tratamiento tras guardar cambios (cliente o agenda). */
export async function notifyCustomerBookingVisitFinished(linkId: string): Promise<void> {
  const config = getOpenWaConfig()
  if (!config) return

  // Bloqueo síncrono por linkId (antes de cualquier await) para clics paralelos.
  if (visitFinishInFlight.has(linkId)) {
    console.log(`Superpelu WhatsApp: resumen de visita en curso (${linkId}), omitido`)
    return
  }
  visitFinishInFlight.add(linkId)

  try {
    const anchor = await getAppointmentById(linkId)
    if (!anchor) return

    const dedupeKey = anchor.booking_group_id ?? anchor.id
    const now = Date.now()
    const lastSent = visitFinishSentAt.get(dedupeKey)
    if (lastSent && now - lastSent < VISIT_FINISH_DEDUP_MS) {
      console.log(`Superpelu WhatsApp: resumen de visita ya enviado (${dedupeKey}), omitido`)
      return
    }

    if (!anchor.booking_group_id) {
      if (anchor.status === 'confirmed') {
        const text = await buildAppointmentVisitUpdatedMessage(anchor)
        await sendCustomerWhatsApp(anchor, text)
      } else if (anchor.status === 'cancelled') {
        await notifyAppointmentCancelled(anchor)
      }
      visitFinishSentAt.set(dedupeKey, Date.now())
      return
    }

    const allRows = await getAppointmentsByBookingGroup(anchor.booking_group_id)
    const activeRows = filterWhatsAppBookingGroupRows(
      allRows.filter((row) => row.status === 'confirmed'),
    )

    if (activeRows.length === 0) {
      const visibleRows = filterWhatsAppBookingGroupRows(allRows)
      await notifyAppointmentCancelled(anchor, visibleRows)
      visitFinishSentAt.set(dedupeKey, Date.now())
      return
    }

    const text = await buildAppointmentVisitUpdatedMessage(activeRows[0]!)
    const messageId = await sendCustomerWhatsApp(activeRows[0]!, text)
    visitFinishSentAt.set(dedupeKey, Date.now())
    console.log(
      `Superpelu WhatsApp: visita actualizada a ${anchor.customer_phone}${messageId ? ` (${messageId})` : ''}`,
    )
  } finally {
    visitFinishInFlight.delete(linkId)
  }
}
