import { randomUUID } from 'node:crypto'
import { sql, type AppointmentRow } from '@server/db.js'
import { serviceDisplayName } from '@/i18n/localeHelpers'
import { getStaff, listStaffForService, staffCanPerformService } from '@server/staff/index.js'
import { buildFlexibleServiceStartTimes } from '@/lib/booking/combo'
import { getColorWashReplacementIndex, getOccupiedSegmentsForChainService } from '@/lib/booking/colorCombo'
import { upsertCustomerForBooking } from '@server/customers/index.js'
import {
  ensureMemberIdInTx,
  planServiceBookingMembers,
  resolveServiceAttendeeKeys,
} from '@server/customers/members.js'
import { resolveAppointmentLocaleForCreate } from '@server/appointments/bookingLocale.js'
import { getBookingSpanMinutes, serviceUsesLinkedWorkSegments } from '@/lib/booking/occupancy'
import { lockStaffDaysForBooking } from '@server/appointments/lock.js'
import {
  insertColorBookingGroup,
  prepareColorBookingGroupIds,
  resolveWashServiceName,
} from '@server/appointments/color.js'
import { getAppointmentById } from '@server/appointments/queries.js'
import type { CreateAppointmentInput } from '@server/appointments/types.js'
import {
  getAvailableSlotsForServices,
  isBookingUnavailable,
  isStaffFreeForServiceAt,
  resolveBookingServices,
} from '@server/appointments/booking.js'
import { reminderSentAtForCreate } from '@server/appointments/reminderAtCreate.js'
import { collectDatesForSeriesScope } from '@server/appointments/seriesDates.js'
import { timeToMinutes, minutesToTime } from '@server/appointments/time.js'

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

export async function previewRecurringChainConflicts(
  input: CreateAppointmentInput,
  serviceIds: string[],
): Promise<SeriesPreviewResult> {
  const scope = input.scope ?? 'weekly'
  if (scope !== 'weekly') throw new Error('ALCANCE_INVALIDO')

  const staffAssignments =
    input.staffAssignments?.length === serviceIds.length
      ? input.staffAssignments
      : serviceIds.map(() => input.staffId)

  const dates = await collectDatesForSeriesScope(
    input.staffId,
    input.date,
    scope,
    input.endDate,
    true,
  )
  if (dates.length === 0) throw new Error('FECHA_INVALIDA')

  const rawServices = await resolveBookingServices(serviceIds, false)
  const serviceDurations = input.serviceDurations ?? []
  const effectiveServices = rawServices.map((s, i) => ({
    ...s,
    durationMinutes:
      serviceDurations[i] != null && serviceDurations[i] > 0
        ? serviceDurations[i]
        : s.durationMinutes,
  }))
  // Respetar los tiempos manuales que el usuario ha fijado para cada servicio
  const attendeeKeys = resolveServiceAttendeeKeys(serviceIds.length, input.serviceMembers, input)
  const rawStartTimeOverrides =
    input.serviceStartTimes?.length === serviceIds.length ? input.serviceStartTimes : []
  const serviceStartTimes = buildFlexibleServiceStartTimes(
    effectiveServices,
    input.startTime,
    rawStartTimeOverrides,
    staffAssignments,
    attendeeKeys,
  )

  const conflicts: SeriesDateConflict[] = []
  const okDates: string[] = []

  for (const day of dates) {
    let dayHasConflict = false

    for (let i = 0; i < effectiveServices.length; i++) {
      const staffId = staffAssignments[i]
      const staff = await getStaff(staffId)
      if (!staff?.active) continue

      const service = effectiveServices[i]
      const svcStart = serviceStartTimes[i]
      const chainOptions = {
        forStaffPortal: true,
        chainServices: effectiveServices,
        chainServiceIndex: i,
        staffAssignments,
        attendeeKeys,
      }

      const isFree = await isStaffFreeForServiceAt(day, staffId, service, svcStart, chainOptions)
      if (isFree) continue

      dayHasConflict = true

      const availableSlots = await getAvailableSlotsForServices(day, serviceIds, staffId, {
        forStaffPortal: true,
      })

      const staffList = await listStaffForService(service.id)
      const availableStaff: SeriesDateConflict['availableStaff'] = []
      for (const member of staffList) {
        const memberFree = await isStaffFreeForServiceAt(day, member.id, service, svcStart, chainOptions)
        if (memberFree) {
          const memberSlots = await getAvailableSlotsForServices(day, serviceIds, member.id, {
            forStaffPortal: true,
          })
          availableStaff.push({
            id: member.id,
            name: member.name,
            freeSlots: memberSlots,
          })
        }
      }

      conflicts.push({
        date: day,
        serviceIndex: i,
        serviceName: service.nameEs,
        staffId: staff.id,
        staffName: staff.name,
        idealStartTime: svcStart,
        availableSlots,
        availableStaff,
      })
    }

    if (!dayHasConflict) {
      okDates.push(day)
    }
  }

  return { dates, conflicts, okDates }
}

export async function createRecurringChainedAppointment(
  input: CreateAppointmentInput,
  serviceIds: string[],
  conflictResolutions: SeriesConflictResolution[],
): Promise<AppointmentRow> {
  const scope = input.scope ?? 'weekly'
  if (scope !== 'weekly') throw new Error('ALCANCE_INVALIDO')
  if (input.endDate && input.endDate < input.date) throw new Error('FECHA_FIN_INVALIDA')

  const staffAssignments =
    input.staffAssignments?.length === serviceIds.length
      ? input.staffAssignments
      : serviceIds.map(() => input.staffId)

  for (let i = 0; i < serviceIds.length; i++) {
    const staffId = staffAssignments[i]
    const staff = await getStaff(staffId)
    if (!staff?.active) throw new Error('STAFF_INVALIDO')
    if (!(await staffCanPerformService(staffId, serviceIds[i]))) {
      throw new Error('STAFF_NO_REALIZA_SERVICIO')
    }
  }

  const dates = await collectDatesForSeriesScope(
    input.staffId,
    input.date,
    scope,
    input.endDate,
    true,
  )
  if (dates.length === 0) throw new Error('FECHA_INVALIDA')

  const resolutionMap = new Map<string, SeriesConflictResolution>()
  for (const r of conflictResolutions) {
    resolutionMap.set(r.date, r)
  }

  const rawServices = await resolveBookingServices(serviceIds, false)
  const serviceDurations = input.serviceDurations ?? []
  const effectiveServices = rawServices.map((s, i) => ({
    ...s,
    durationMinutes:
      serviceDurations[i] != null && serviceDurations[i] > 0
        ? serviceDurations[i]
        : s.durationMinutes,
  }))
  const hasPerServiceMembers = Boolean(input.serviceMembers?.length)
  const attendeeKeys = resolveServiceAttendeeKeys(serviceIds.length, input.serviceMembers, input)
  // Respetar los tiempos manuales que el usuario ha fijado para cada servicio
  const rawStartTimeOverrides =
    input.serviceStartTimes?.length === serviceIds.length ? input.serviceStartTimes : []
  const defaultStartTimes = buildFlexibleServiceStartTimes(
    effectiveServices,
    input.startTime,
    rawStartTimeOverrides,
    staffAssignments,
    attendeeKeys,
  )

  const { phone: customerPhone, nameSnapshot, profile, memberLink } = await upsertCustomerForBooking({
    customerFirstName: input.customerFirstName,
    customerLastName: input.customerLastName,
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    customerEmail: input.customerEmail,
    customerNotes: input.customerNotes,
    locale: input.customerLocale,
    updateCustomerLocale: input.updateCustomerLocale,
    birthdate: input.birthdate,
    returningCustomer: input.returningCustomer,
    forStaffPortal: true,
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
  input.memberLink = profile == null ? memberLink : null
  const createdAt = new Date().toISOString()
  const locale = resolveAppointmentLocaleForCreate(
    { ...input, forStaffPortal: true },
    profile,
  )
  const seriesId = randomUUID()

  const datesToCreate: {
    date: string
    staffAssignments: string[]
    serviceStartTimes: string[]
  }[] = []

  for (const day of dates) {
    const resolution = resolutionMap.get(day)

    if (resolution?.action === 'skip') continue

    let dayStaffAssignments = [...staffAssignments]
    let dayStartTimes = [...defaultStartTimes]

    if (resolution?.action === 'reassign' && resolution.staffId) {
      dayStaffAssignments = dayStaffAssignments.map((s) => s)
      const conflictIdx = effectiveServices.findIndex((_, i) => {
        const conflictStaff = staffAssignments[i]
        return conflictStaff !== resolution.staffId
      })
      if (conflictIdx >= 0) {
        dayStaffAssignments[conflictIdx] = resolution.staffId
      }
    }

    if (resolution?.action === 'reschedule' && resolution.startTime) {
      // Desplazar todos los tiempos en función del offset respecto al inicio original,
      // preservando los gaps manuales entre servicios
      const shiftMinutes = timeToMinutes(resolution.startTime) - timeToMinutes(input.startTime)
      const shiftedOverrides = defaultStartTimes.map((t) =>
        t ? minutesToTime(timeToMinutes(t) + shiftMinutes) : '',
      )
      dayStartTimes = buildFlexibleServiceStartTimes(
        effectiveServices,
        resolution.startTime,
        shiftedOverrides,
        dayStaffAssignments,
        attendeeKeys,
      )
    }

    datesToCreate.push({
      date: day,
      staffAssignments: dayStaffAssignments,
      serviceStartTimes: dayStartTimes,
    })
  }

  if (datesToCreate.length === 0) throw new Error('FECHA_INVALIDA')

  const allLockKeys = datesToCreate.flatMap((d) =>
    d.staffAssignments.map((staffId) => ({ staffId, date: d.date })),
  )
  const uniqueLockKeys = allLockKeys.filter(
    (key, i, arr) => arr.findIndex((k) => k.staffId === key.staffId && k.date === key.date) === i,
  )

  let firstId = ''

  await sql.begin(async (tx) => {
    await lockStaffDaysForBooking(tx, uniqueLockKeys)
    const createdNewMembers = new Map<string, string>()
    const resolvedRowCustomer: Array<{ name: string; memberId: string | null }> = []
    for (let i = 0; i < effectiveServices.length; i++) {
      const plan = memberPlans[i]!
      const memberId = await ensureMemberIdInTx(
        tx,
        customerPhone,
        plan.memberLink,
        createdNewMembers,
      )
      resolvedRowCustomer.push({ name: plan.nameSnapshot, memberId })
    }

    for (const dayPlan of datesToCreate) {
      const bookingGroupId = randomUUID()

      for (let i = 0; i < effectiveServices.length; i++) {
        const staffId = dayPlan.staffAssignments[i]
        const serviceStartTime = dayPlan.serviceStartTimes[i]
        const segments = getOccupiedSegmentsForChainService(
          effectiveServices,
          i,
          timeToMinutes(serviceStartTime),
          dayPlan.staffAssignments,
          attendeeKeys,
        )
        if (await isBookingUnavailable(tx, staffId, dayPlan.date, segments)) {
          throw new Error('HORARIO_ENCADENADO_NO_DISPONIBLE')
        }
      }

      for (let i = 0; i < effectiveServices.length; i++) {
        const service = effectiveServices[i]
        const staffId = dayPlan.staffAssignments[i]
        const staff = await getStaff(staffId)
        if (!staff?.active) throw new Error('STAFF_INVALIDO')
        const serviceStartTime = dayPlan.serviceStartTimes[i]
        const serviceName = serviceDisplayName(service, locale)
        const reminderSentAt = reminderSentAtForCreate(dayPlan.date, dayPlan.serviceStartTimes[0]!)
        const rowCustomer = resolvedRowCustomer[i]!

        if (serviceUsesLinkedWorkSegments(service)) {
          const colorGroup = await prepareColorBookingGroupIds(service)
          if (!colorGroup) throw new Error('SERVICIO_INVALIDO')
          const skipWash =
            getColorWashReplacementIndex(
              effectiveServices,
              i,
              dayPlan.staffAssignments,
              attendeeKeys,
            ) != null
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
              date: dayPlan.date,
              colorStartTime: serviceStartTime,
              durationMinutes: service.durationMinutes,
              customerName: rowCustomer.name,
              customerPhone: customerPhone,
              customerMemberId: rowCustomer.memberId,
              customerEmail: input.customerEmail?.trim() || null,
              notes: input.notes?.trim() || null,
              createdAt,
              reminderSentAt,
              locale,
              bookingGroupId,
              seriesId,
              scope,
              skipWash,
              bookingPattern: service.bookingPattern,
            },
            tx,
          )
          if (!firstId) firstId = colorGroup.colorId
          continue
        }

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
            status, created_at, reminder_sent_at, locale, booking_group_id, series_id, scope
          ) VALUES (
            ${id}, ${staff.id}, ${staff.name}, ${service.id}, ${serviceName}, ${storedDuration},
            ${dayPlan.date}, ${serviceStartTime},
            ${rowCustomer.name}, ${customerPhone}, ${rowCustomer.memberId}, ${input.customerEmail?.trim() || null},
            ${input.notes?.trim() || null}, 'confirmed', ${createdAt}, ${reminderSentAt}, ${locale},
            ${bookingGroupId}, ${seriesId}, ${scope}
          )
        `
        if (!firstId) firstId = id
      }
    }
  })

  if (!firstId) throw new Error('SERVICIO_INVALIDO')

  return (await getAppointmentById(firstId))!
}
