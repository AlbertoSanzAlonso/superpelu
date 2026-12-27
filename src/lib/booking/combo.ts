import {
  findColorIndexReplacedByService,
  getOccupiedSegmentsForChainService,
  type BookingServiceWithCategory,
} from '@/lib/booking/colorCombo'
import { getWashPhaseStartMinutes, type OccupiedSegment } from '@/lib/booking/occupancy'
import {
  getReplaceableTrailingPolicy,
  patternAfterReplaceable,
  patternToOccupiedSegments,
} from '@/lib/booking/servicePattern'

export type { BookingServiceLine } from '@/lib/booking/colorCombo'

/** Tramos ocupados encadenando varios servicios en el mismo hueco (misma visita). */
export function getChainedBookingSegments(
  services: readonly BookingServiceWithCategory[],
  startMinutes: number,
  overrides: ReadonlyArray<number | undefined> = [],
  staffAssignments?: readonly (string | null | undefined)[],
  attendeeKeys?: readonly (string | null | undefined)[],
): OccupiedSegment[] {
  const startTimes = buildChainStartMinutes(
    services,
    startMinutes,
    overrides,
    staffAssignments,
    attendeeKeys,
  )
  const all: OccupiedSegment[] = []
  for (let i = 0; i < services.length; i++) {
    all.push(
      ...getOccupiedSegmentsForChainService(
        services,
        i,
        startTimes[i]!,
        staffAssignments,
        attendeeKeys,
      ),
    )

    const replacedIndex = findColorIndexReplacedByService(
      services,
      i,
      staffAssignments,
      attendeeKeys,
    )
    if (replacedIndex == null) continue
    const prior = services[replacedIndex]!
    if (
      !prior.bookingPattern ||
      getReplaceableTrailingPolicy(prior.bookingPattern) !== 'afterReplacement'
    ) {
      continue
    }
    const trailing = patternAfterReplaceable(prior.bookingPattern)
    if (trailing.length === 0) continue
    const segs = getOccupiedSegmentsForChainService(
      services,
      i,
      startTimes[i]!,
      staffAssignments,
      attendeeKeys,
    )
    const endMin = Math.max(...segs.map((seg) => seg.startMinutes + seg.durationMinutes))
    all.push(...patternToOccupiedSegments(trailing, endMin))
  }
  return all
}

export function getChainedBookingSpanMinutes(
  services: readonly BookingServiceWithCategory[],
  staffAssignments?: readonly (string | null | undefined)[],
  attendeeKeys?: readonly (string | null | undefined)[],
): number {
  if (services.length === 0) return 0
  const segments = getChainedBookingSegments(services, 0, [], staffAssignments, attendeeKeys)
  return Math.max(...segments.map((segment) => segment.startMinutes + segment.durationMinutes))
}

function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** Hora de inicio de cada servicio al encadenarlos desde `startTime`. */
export function getChainedServiceStartTimes(
  services: readonly BookingServiceWithCategory[],
  startTime: string,
  staffAssignments?: readonly (string | null | undefined)[],
  attendeeKeys?: readonly (string | null | undefined)[],
): string[] {
  return buildFlexibleServiceStartTimes(services, startTime, [], staffAssignments, attendeeKeys)
}

/**
 * Horas de inicio por tratamiento: encadenado desde `visitStartTime`, con aplazamientos
 * puntuales en `overrides[i]` (el resto sigue en cadena desde el anterior).
 *
 * - Con `attendeeKeys`: si un tratamiento es para otro miembro de la familia y tiene
 *   otro especialista libre, arranca a la misma hora (en paralelo); si comparte especialista
 *   o miembro, se encadena tras finalizar el anterior de ese especialista/miembro.
 * - Sin `attendeeKeys`: si el mismo tratamiento se elige otra vez seguido y no es el mismo
 *   profesional, arrancan a la misma hora en paralelo.
 */
function endMinutesAfterChainService(
  services: readonly BookingServiceWithCategory[],
  serviceIndex: number,
  startMinutes: number,
  staffAssignments?: readonly (string | null | undefined)[],
  attendeeKeys?: readonly (string | null | undefined)[],
): number {
  const segments = getOccupiedSegmentsForChainService(
    services,
    serviceIndex,
    startMinutes,
    staffAssignments,
    attendeeKeys,
  )
  return Math.max(...segments.map((segment) => segment.startMinutes + segment.durationMinutes))
}

/** Cuántas instancias del primer servicio van en paralelo al inicio de la visita. */
export function countLeadingParallelInstances(
  services: readonly { id: string }[],
  staffAssignments?: readonly (string | null | undefined)[],
): number {
  if (services.length === 0) return 0
  const firstId = services[0]!.id
  const firstStaff = staffAssignments?.[0] || ''
  let count = 1
  while (count < services.length && services[count]!.id === firstId) {
    const currStaff = staffAssignments?.[count] || ''
    if (firstStaff && currStaff && currStaff === firstStaff) break
    count += 1
  }
  return count
}

/**
 * Mismo tratamiento seguido → cita simultánea con otra profesional.
 * Si el mismo profesional quedara en ambos (agenda), se encadena para no solapar.
 */
function shouldStartInParallelWithPrevious(
  services: readonly BookingServiceWithCategory[],
  index: number,
  staffAssignments?: readonly (string | null | undefined)[],
): boolean {
  if (index <= 0) return false
  if (services[index]!.id !== services[index - 1]!.id) return false
  if (!staffAssignments?.length) return true
  const prevStaff = staffAssignments[index - 1]
  const currStaff = staffAssignments[index]
  if (!currStaff) return true
  if (prevStaff && currStaff === prevStaff) return false
  return true
}

function buildChainStartMinutes(
  services: readonly BookingServiceWithCategory[],
  visitStartMinutes: number,
  overrides: ReadonlyArray<number | undefined>,
  staffAssignments?: readonly (string | null | undefined)[],
  attendeeKeys?: readonly (string | null | undefined)[],
): number[] {
  const starts: number[] = []
  const hasAttendees = Boolean(attendeeKeys?.length)

  for (let i = 0; i < services.length; i++) {
    let start: number

    if (overrides[i] !== undefined) {
      start = overrides[i]!
    } else if (i === 0) {
      start = visitStartMinutes
    } else if (hasAttendees) {
      const currAttendee = attendeeKeys![i] ?? ''
      const currStaff = staffAssignments?.[i] ?? ''
      const hasStaffList = Boolean(staffAssignments?.length)

      let staffReady = visitStartMinutes
      if (currStaff) {
        for (let j = 0; j < i; j++) {
          if ((staffAssignments?.[j] ?? '') === currStaff) {
            staffReady = Math.max(
              staffReady,
              endMinutesAfterChainService(services, j, starts[j]!, staffAssignments, attendeeKeys),
            )
          }
        }
      } else if (!hasStaffList) {
        // Sin asignación de profesionales explícita, asumir un único profesional (secuencial).
        staffReady = endMinutesAfterChainService(
          services,
          i - 1,
          starts[i - 1]!,
          staffAssignments,
          attendeeKeys,
        )
      }

      const replacedColorIdx = findColorIndexReplacedByService(
        services,
        i,
        staffAssignments,
        attendeeKeys,
      )
      if (replacedColorIdx != null) {
        start = Math.max(getWashPhaseStartMinutes(starts[replacedColorIdx]!), staffReady)
      } else {
        let personReady = visitStartMinutes
        for (let j = 0; j < i; j++) {
          if ((attendeeKeys![j] ?? '') === currAttendee) {
            personReady = Math.max(
              personReady,
              endMinutesAfterChainService(services, j, starts[j]!, staffAssignments, attendeeKeys),
            )
          }
        }
        start = Math.max(personReady, staffReady)
      }
    } else if (shouldStartInParallelWithPrevious(services, i, staffAssignments)) {
      start = starts[i - 1]!
    } else {
      const replacedColorIdx = findColorIndexReplacedByService(services, i, staffAssignments)
      if (replacedColorIdx != null) {
        // Sustituye el aclarado de esa coloración (mismo profesional).
        start = getWashPhaseStartMinutes(starts[replacedColorIdx]!)
      } else {
        // Encadenar justo al terminar el tratamiento anterior.
        start = endMinutesAfterChainService(services, i - 1, starts[i - 1]!, staffAssignments)
      }
    }

    starts.push(start)
  }

  return starts
}

export function buildFlexibleServiceStartTimes(
  services: readonly BookingServiceWithCategory[],
  visitStartTime: string,
  overrides: ReadonlyArray<string | undefined> = [],
  staffAssignments?: readonly (string | null | undefined)[],
  attendeeKeys?: readonly (string | null | undefined)[],
): string[] {
  const numericOverrides = overrides.map((override) =>
    override !== undefined && override !== '' ? timeToMinutes(override) : undefined,
  )
  return buildChainStartMinutes(
    services,
    timeToMinutes(visitStartTime),
    numericOverrides,
    staffAssignments,
    attendeeKeys,
  ).map(minutesToTime)
}

/**
 * Hora mínima editable de cada tratamiento: encadena desde la visita y los
 * aplazamientos de los demás, pero ignora el override del propio índice.
 * Así, un peinado fijado a las 15:00 sigue pudiendo atrasarse a las 12:00
 * si el anterior termina antes.
 */
export function buildEarliestEditableServiceStartTimes(
  services: readonly BookingServiceWithCategory[],
  visitStartTime: string,
  overrides: ReadonlyArray<string | undefined> = [],
  staffAssignments?: readonly (string | null | undefined)[],
  attendeeKeys?: readonly (string | null | undefined)[],
): string[] {
  return services.map((_, index) => {
    const cleared = overrides.map((override, j) => (j === index ? undefined : override))
    return buildFlexibleServiceStartTimes(
      services,
      visitStartTime,
      cleared,
      staffAssignments,
      attendeeKeys,
    )[index]!
  })
}

export function formatChainedAppointmentTimeRange(
  services: readonly BookingServiceWithCategory[],
  startTime: string,
  locale: 'es' | 'en' = 'es',
  staffAssignments?: readonly (string | null | undefined)[],
  attendeeKeys?: readonly (string | null | undefined)[],
): string {
  if (services.length === 0) return startTime
  const endMinutes =
    timeToMinutes(startTime) +
    getChainedBookingSpanMinutes(services, staffAssignments, attendeeKeys)
  const connector = locale === 'en' ? ' to ' : ' a '
  return `${startTime}${connector}${minutesToTime(endMinutes)}`
}
