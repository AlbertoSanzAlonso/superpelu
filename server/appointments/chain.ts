import { randomUUID } from "node:crypto"
import { sql, type AppointmentRow } from "@server/db.js"
import { serviceDisplayName } from "@/i18n/localeHelpers"
import { normalizeLocale } from "@/i18n/types"
import { getStaff, listStaffForService, type PublicStaff } from "@server/staff/index.js"
import { buildFlexibleServiceStartTimes } from "@/lib/booking/combo"
import { getColorWashReplacementIndex, findColorIndexReplacedByService, getOccupiedSegmentsForChainService } from "@/lib/booking/colorCombo"
import { getReplaceableTrailingPolicy } from "@/lib/booking/servicePattern"
import { upsertCustomerForBooking } from "@server/customers/index.js"
import {
  ensureMemberIdInTx,
  planServiceBookingMembers,
  resolveServiceAttendeeKeys,
} from "@server/customers/members.js"
import { afterAppointmentCreated } from "@server/appointments/createNotify.js"
import { reminderSentAtForCreate } from "@server/appointments/reminderAtCreate.js"
import { resolveAppointmentLocaleForCreate } from "@server/appointments/bookingLocale.js"
import { getBookingSpanMinutes, serviceUsesLinkedWorkSegments } from "@/lib/booking/occupancy"
import { lockStaffDaysForBooking } from "@server/appointments/lock.js"
import {
  insertColorBookingGroup,
  insertTrailingWorkAfterReplacement,
  prepareColorBookingGroupIds,
  resolveWashServiceName,
} from "@server/appointments/color.js"
import { getAppointmentById } from "@server/appointments/queries.js"
import type { CreateAppointmentInput } from "@server/appointments/types.js"
import {
  getServiceDaySlots,
  isBookingUnavailable,
  isStaffFreeForServiceAt,
  resolveBookingServices,
  type ResolvedBookingService,
  type SlotOptions,
} from "@server/appointments/booking.js"
import { timeToMinutes, minutesToTime } from "@server/appointments/time.js"

export type BookingChainSegmentPlan = {
  serviceIndex: number
  serviceId: string
  startTime: string
  staffId: string
  staffName: string
}

export type ChainContinuationResult =
  | { complete: true; segments: BookingChainSegmentPlan[] }
  | {
      complete: false
      needsTimeChange: boolean
      segments: BookingChainSegmentPlan[]
      next?: {
        serviceIndex: number
        startTime: string
        staff: PublicStaff[]
        /** Profesionales libres a la hora ideal del tratamiento. */
        availableStaffIds: string[]
      }
      conflict?: {
        serviceIndex: number
        staffId: string
      }
      postpone?: {
        serviceIndex: number
        idealStartTime: string
        slots: string[]
      }
    }

export function parseServiceStartOverrides(
  raw: string | undefined,
  length: number,
): (string | undefined)[] {
  if (!raw?.trim()) return Array.from({ length }, () => undefined)
  const parts = raw.split(',').map((part) => {
    const trimmed = part.trim()
    return trimmed === '_' || trimmed === '' ? undefined : trimmed
  })
  while (parts.length < length) parts.push(undefined)
  return parts.slice(0, length)
}

function resolveVisitServiceStartTimes(
  services: ResolvedBookingService[],
  visitStartTime: string,
  serviceStartOverrides: readonly (string | undefined)[],
  staffAssignments?: readonly string[],
  attendeeKeys?: readonly string[],
): string[] {
  return buildFlexibleServiceStartTimes(
    services,
    visitStartTime,
    serviceStartOverrides,
    staffAssignments,
    attendeeKeys,
  )
}

function buildPartialChainSegments(
  services: ResolvedBookingService[],
  visitStartTime: string,
  assignments: readonly string[],
  serviceStartOverrides: readonly (string | undefined)[],
  attendeeKeys?: readonly string[],
): BookingChainSegmentPlan[] {
  const serviceStartTimes = resolveVisitServiceStartTimes(
    services,
    visitStartTime,
    serviceStartOverrides,
    assignments,
    attendeeKeys,
  )
  return assignments.map((staffId, serviceIndex) => ({
    serviceIndex,
    serviceId: services[serviceIndex].id,
    startTime: serviceStartTimes[serviceIndex],
    staffId,
    staffName: '',
  }))
}

async function getPostponeSlotsForService(
  date: string,
  serviceId: string,
  notBeforeTime: string,
  options: SlotOptions,
): Promise<string[]> {
  const notBefore = timeToMinutes(notBeforeTime)
  const daySlots = await getServiceDaySlots(date, serviceId, options)
  return daySlots.filter((slot) => timeToMinutes(slot) >= notBefore)
}

export async function resolveChainContinuation(
  date: string,
  serviceIds: string[],
  visitStartTime: string,
  staffAssignments: string[],
  options: SlotOptions = {},
  serviceStartOverrides: (string | undefined)[] = [],
): Promise<ChainContinuationResult> {
  const rawServices = await resolveBookingServices(serviceIds, !options.forStaffPortal)
  if (rawServices.length < 2) {
    throw new Error('SERVICIO_INVALIDO')
  }

  const serviceDurations = options.serviceDurations ?? []
  const services = rawServices.map((s, i) => ({
    ...s,
    durationMinutes:
      serviceDurations[i] != null && serviceDurations[i] > 0
        ? serviceDurations[i]
        : s.durationMinutes,
  }))

  const overrides = serviceStartOverrides.length
    ? serviceStartOverrides
    : Array.from({ length: services.length }, () => undefined)
  const serviceStartTimes = resolveVisitServiceStartTimes(
    services,
    visitStartTime,
    overrides,
    staffAssignments,
    options.attendeeKeys,
  )
  const segments: BookingChainSegmentPlan[] = []

  for (let i = 0; i < staffAssignments.length; i++) {
    const staff = await getStaff(staffAssignments[i])
    if (!staff?.active) {
      return {
        complete: false,
        needsTimeChange: true,
        segments: buildPartialChainSegments(
          services,
          visitStartTime,
          staffAssignments,
          overrides,
          options.attendeeKeys,
        ),
      }
    }
    const service = services[i]
    const svcStart = serviceStartTimes[i]
    const chainOptions = {
      ...options,
      chainServices: services,
      chainServiceIndex: i,
    }
    if (!(await isStaffFreeForServiceAt(date, staff.id, service, svcStart, chainOptions))) {
      const staffList = await listStaffForService(service.id)
      const viable: PublicStaff[] = []
      for (const member of staffList) {
        if (await isStaffFreeForServiceAt(date, member.id, service, svcStart, chainOptions)) {
          viable.push(member)
        }
      }
      const earliestStart = resolveVisitServiceStartTimes(
        services,
        visitStartTime,
        Array.from({ length: services.length }, () => undefined),
        staffAssignments,
        options.attendeeKeys,
      )[i]
      const postponeSlots = await getPostponeSlotsForService(
        date,
        service.id,
        earliestStart,
        options,
      )

      if (i === staffAssignments.length - 1 && staffList.length > 0) {
        if (viable.length === 0 && postponeSlots.length > 0) {
          return {
            complete: false,
            needsTimeChange: false,
            segments,
            postpone: {
              serviceIndex: i,
              idealStartTime: svcStart,
              slots: postponeSlots,
            },
          }
        }
        return {
          complete: false,
          needsTimeChange: viable.length === 0 && postponeSlots.length === 0,
          segments,
          next: {
            serviceIndex: i,
            startTime: svcStart,
            staff: viable,
            availableStaffIds: viable.map((member) => member.id),
          },
          ...(postponeSlots.length > 0
            ? {
                postpone: {
                  serviceIndex: i,
                  idealStartTime: svcStart,
                  slots: postponeSlots,
                },
              }
            : {}),
        }
      }

      return {
        complete: false,
        needsTimeChange: true,
        segments: buildPartialChainSegments(
          services,
          visitStartTime,
          staffAssignments,
          overrides,
          options.attendeeKeys,
        ),
      }
    }
    segments.push({
      serviceIndex: i,
      serviceId: service.id,
      startTime: svcStart,
      staffId: staff.id,
      staffName: staff.name,
    })
  }

  if (staffAssignments.length >= services.length) {
    return { complete: true, segments }
  }

  const nextIndex = staffAssignments.length
  const nextService = services[nextIndex]
  const nextStart = serviceStartTimes[nextIndex]
  const staffList = await listStaffForService(nextService.id)
  if (staffList.length === 0) {
    return { complete: false, needsTimeChange: true, segments }
  }

  const nextChainOptions = {
    ...options,
    chainServices: services,
    chainServiceIndex: nextIndex,
  }

  const viable: PublicStaff[] = []
  for (const member of staffList) {
    if (
      await isStaffFreeForServiceAt(date, member.id, nextService, nextStart, nextChainOptions)
    ) {
      viable.push(member)
    }
  }

  // Siempre ofrecer horas para este tratamiento (también si hay profesionales
  // a la sugerida). Si nadie puede a esa hora, no listamos ocupadas: solo horas.
  const earliestStart = resolveVisitServiceStartTimes(
    services,
    visitStartTime,
    Array.from({ length: services.length }, () => undefined),
    staffAssignments,
    options.attendeeKeys,
  )[nextIndex]
  const postponeSlots = await getPostponeSlotsForService(
    date,
    nextService.id,
    earliestStart,
    options,
  )

  if (viable.length === 0 && postponeSlots.length > 0) {
    return {
      complete: false,
      needsTimeChange: false,
      segments,
      postpone: {
        serviceIndex: nextIndex,
        idealStartTime: nextStart,
        slots: postponeSlots,
      },
    }
  }

  return {
    complete: false,
    needsTimeChange: viable.length === 0 && postponeSlots.length === 0,
    segments,
    next: {
      serviceIndex: nextIndex,
      startTime: nextStart,
      // Solo profesionales libres a esa hora (no marcar al resto como ocupadas).
      staff: viable,
      availableStaffIds: viable.map((member) => member.id),
    },
    ...(postponeSlots.length > 0
      ? {
          postpone: {
            serviceIndex: nextIndex,
            idealStartTime: nextStart,
            slots: postponeSlots,
          },
        }
      : {}),
  }
}

export async function createChainedBookingAppointment(
  input: CreateAppointmentInput,
  serviceIds: string[],
  staffAssignments: string[],
): Promise<AppointmentRow> {
  const services = await resolveBookingServices(serviceIds, !input.forStaffPortal)
  const serviceDurations = input.serviceDurations ?? []
  const effectiveServices = services.map((s, i) => ({
    ...s,
    durationMinutes:
      serviceDurations[i] != null && serviceDurations[i] > 0
        ? serviceDurations[i]
        : s.durationMinutes,
  }))

  const hasPerServiceMembers = Boolean(input.serviceMembers?.length)
  const attendeeKeys = resolveServiceAttendeeKeys(
    effectiveServices.length,
    input.serviceMembers,
    input,
  )

  const { phone: customerPhone, nameSnapshot, profile, memberLink } = await upsertCustomerForBooking({
    customerFirstName: input.customerFirstName,
    customerLastName: input.customerLastName,
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    customerEmail: input.customerEmail,
    customerNotes: input.customerNotes,
    locale: input.forStaffPortal ? input.customerLocale : normalizeLocale(input.locale),
    updateCustomerLocale: input.updateCustomerLocale,
    birthdate: input.birthdate,
    returningCustomer: input.returningCustomer,
    forStaffPortal: input.forStaffPortal,
    guestCustomer: input.guestCustomer,
    appointmentFor: hasPerServiceMembers ? 'self' : input.appointmentFor,
    memberId: hasPerServiceMembers ? undefined : input.memberId,
    memberName: hasPerServiceMembers ? undefined : input.memberName,
    memberRelationship: hasPerServiceMembers ? undefined : input.memberRelationship,
  })
  const memberPlans =
    profile != null
      ? await planServiceBookingMembers({
          phone: profile.phone,
          primaryFirstName: profile.first_name,
          primaryLastName: profile.last_name ?? '',
          count: effectiveServices.length,
          serviceMembers: input.serviceMembers,
          fallback: {
            appointmentFor: input.appointmentFor,
            memberId: input.memberId,
            memberName: input.memberName,
            memberRelationship: input.memberRelationship,
          },
        })
      : Array.from({ length: effectiveServices.length }, () => ({
          nameSnapshot,
          memberLink: null,
        }))
  // Los miembros se enlazan fila a fila dentro de la transacción para soportar varios miembros por visita.
  input.memberLink = profile == null ? memberLink : null
  const createdAt = new Date().toISOString()
  const locale = resolveAppointmentLocaleForCreate(input, profile)
  const reminderSentAt = reminderSentAtForCreate(input.date, input.startTime)
  const bookingGroupId = randomUUID()
  // Si hay horas manuales, calcular el encadenado con esos overrides para que los índices
  // vacíos tomen la hora correcta según el contexto real (no el default sin overrides).
  const rawServiceStartTimes =
    input.serviceStartTimes?.length === effectiveServices.length
      ? input.serviceStartTimes
      : []
  const serviceStartTimes = buildFlexibleServiceStartTimes(
    effectiveServices,
    input.startTime,
    rawServiceStartTimes,
    staffAssignments,
    attendeeKeys,
  )

  const primaryId = await sql.begin(async (tx) => {
    await lockStaffDaysForBooking(
      tx,
      staffAssignments.map((staffId) => ({ staffId, date: input.date })),
    )

    const allStartMinutes = serviceStartTimes.map(timeToMinutes)
    for (let i = 0; i < effectiveServices.length; i++) {
      const staffId = staffAssignments[i]
      if (!input.forceSchedule) {
        const segments = getOccupiedSegmentsForChainService(
          effectiveServices,
          i,
          allStartMinutes[i],
          staffAssignments,
          attendeeKeys,
        )
        if (
          await isBookingUnavailable(
            tx,
            staffId,
            input.date,
            segments,
            input.excludeAppointmentId,
            false,
            input.allowAppointmentOverlap,
          )
        ) {
          throw new Error('HORARIO_ENCADENADO_NO_DISPONIBLE')
        }
      }
    }

    let firstId: string | null = null
    const origin = input.forStaffPortal ? 'backoffice' : 'booking_page'
    const colorGroupIdByIndex = new Map<number, string>()
    const createdNewMembers = new Map<string, string>()
    const resolvedRowCustomer = new Map<number, { name: string; memberId: string | null }>()

    for (let i = 0; i < effectiveServices.length; i++) {
      const service = effectiveServices[i]
      const staffId = staffAssignments[i]
      const staff = await getStaff(staffId)
      if (!staff?.active) throw new Error('STAFF_INVALIDO')
      const serviceStartTime = serviceStartTimes[i]
      const serviceName = serviceDisplayName(service, locale)
      const plan = memberPlans[i]!
      const rowMemberId = await ensureMemberIdInTx(
        tx,
        customerPhone,
        plan.memberLink,
        createdNewMembers,
      )
      const rowCustomerName = plan.nameSnapshot
      resolvedRowCustomer.set(i, { name: rowCustomerName, memberId: rowMemberId })

      if (serviceUsesLinkedWorkSegments(service)) {
        const colorGroup = await prepareColorBookingGroupIds(service)
        if (!colorGroup) throw new Error('SERVICIO_INVALIDO')
        const skipWash =
          getColorWashReplacementIndex(effectiveServices, i, staffAssignments, attendeeKeys) != null
        const washServiceName = skipWash
          ? ''
          : await resolveWashServiceName(locale, service.bookingPattern)
        await insertColorBookingGroup(
          {
            groupId: colorGroup.groupId,
            colorId: colorGroup.colorId,
            washId: colorGroup.washId,
            staffId: staff.id,
            staffName: staff.name,
            colorServiceId: service.id,
            colorServiceName: serviceName,
            washServiceName,
            date: input.date,
            colorStartTime: serviceStartTime,
            durationMinutes: service.durationMinutes,
            customerName: rowCustomerName,
            customerPhone: customerPhone,
            customerMemberId: rowMemberId,
            customerEmail: input.customerEmail?.trim() || null,
            notes: input.notes?.trim() || null,
            createdAt,
            reminderSentAt,
            locale,
            bookingGroupId,
            skipWash,
            origin,
            bookingPattern: service.bookingPattern,
          },
          tx,
        )
        colorGroupIdByIndex.set(i, colorGroup.groupId)
        if (!firstId) firstId = colorGroup.colorId
      } else {
        const id = randomUUID()
        const storedDuration = getBookingSpanMinutes(
          service.id,
          service.durationMinutes,
          service.bookingPattern,
        )
        await tx`
          INSERT INTO appointments (
            id, staff_id, staff_name, service_id, service_name, duration_minutes,
            appointment_date, start_time,
            customer_name, customer_phone, customer_member_id, customer_email, notes,
            status, created_at, reminder_sent_at, locale, booking_group_id, origin
          ) VALUES (
            ${id}, ${staff.id}, ${staff.name}, ${service.id}, ${serviceName}, ${storedDuration},
            ${input.date}, ${serviceStartTime},
            ${rowCustomerName}, ${customerPhone}, ${rowMemberId}, ${input.customerEmail?.trim() || null},
            ${input.notes?.trim() || null}, 'confirmed', ${createdAt}, ${reminderSentAt}, ${locale},
            ${bookingGroupId}, ${origin}
          )
        `
        if (!firstId) firstId = id
      }

      // Si este servicio sustituyó el tramo de uno anterior con política afterReplacement,
      // crear los tramos posteriores justo después de este.
      const replacedIndex = findColorIndexReplacedByService(
        effectiveServices,
        i,
        staffAssignments,
        attendeeKeys,
      )
      if (replacedIndex != null) {
        const prior = effectiveServices[replacedIndex]!
        if (
          prior.bookingPattern &&
          getReplaceableTrailingPolicy(prior.bookingPattern) === 'afterReplacement'
        ) {
          const priorStaffId = staffAssignments[replacedIndex]
          const priorStaff = await getStaff(priorStaffId)
          const groupId = colorGroupIdByIndex.get(replacedIndex)
          const priorCustomer = resolvedRowCustomer.get(replacedIndex)
          if (priorStaff?.active && groupId) {
            const segs = getOccupiedSegmentsForChainService(
              effectiveServices,
              i,
              timeToMinutes(serviceStartTime),
              staffAssignments,
              attendeeKeys,
            )
            const endMin = Math.max(
              ...segs.map((seg) => seg.startMinutes + seg.durationMinutes),
            )
            await insertTrailingWorkAfterReplacement(
              {
                groupId,
                staffId: priorStaff.id,
                staffName: priorStaff.name,
                serviceId: prior.id,
                serviceNameFallback: serviceDisplayName(prior, locale),
                bookingPattern: prior.bookingPattern,
                date: input.date,
                startTime: minutesToTime(endMin),
                customerName: priorCustomer?.name ?? rowCustomerName,
                customerPhone: customerPhone,
                customerMemberId: priorCustomer?.memberId ?? rowMemberId,
                customerEmail: input.customerEmail?.trim() || null,
                notes: input.notes?.trim() || null,
                createdAt,
                reminderSentAt,
                locale,
                bookingGroupId,
                origin,
              },
              tx,
            )
          }
        }
      }
    }

    if (!firstId) throw new Error('SERVICIO_INVALIDO')
    return firstId
  })

  const row = (await getAppointmentById(primaryId))!
  await afterAppointmentCreated(input, row)
  return row
}
