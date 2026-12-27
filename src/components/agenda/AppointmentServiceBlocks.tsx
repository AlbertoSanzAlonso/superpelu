import { WashPhaseIcon } from '@/components/agenda/WashPhaseIcon'
import { COLOR_GROUP_ROLE, isColorGroupWashRow } from '@/lib/booking/occupancy'
import { appointmentBlockBarClass } from '@/lib/catalog/serviceCategoryColors'
import type { BookableService, DayScheduleAppointment } from '@/types/booking'

type Block = {
  startTime: string
  endTime: string
  serviceName: string
  serviceId: string
  categoryId: string | null
  colorGroupRole?: string | null
  staffLabel: string
  nameEn?: string
  attendeeLabel?: string
}

type Props = {
  appointment: DayScheduleAppointment
  /** Todos los tratamientos de la visita (mismo `bookingGroupId`), si hay varios. */
  groupAppointments?: DayScheduleAppointment[]
  staffName: string
  services: BookableService[]
}

function appendAppointmentBlocks(
  blocks: Block[],
  apt: DayScheduleAppointment,
  defaultStaffLabel: string,
  services: BookableService[],
  attendeeLabel?: string,
) {
  const linked = apt.colorGroupLinked
  const colorRole = apt.colorGroupRole === 'color'
  const washRole = apt.colorGroupRole === 'wash'
  const staffLabel = apt.staffName || defaultStaffLabel

  if (colorRole && linked) {
    const colorEn = services.find((s) => s.id === apt.serviceId)?.nameEn ?? ''
    const washEn = services.find((s) => s.id === linked.serviceId)?.nameEn ?? ''
    blocks.push({
      startTime: apt.startTime,
      endTime: apt.occupiedSlots[0]?.endTime ?? apt.endTime,
      serviceName: apt.serviceName,
      serviceId: apt.serviceId,
      categoryId: apt.categoryId,
      staffLabel,
      nameEn: colorEn,
      attendeeLabel,
    })
    blocks.push({
      startTime: linked.startTime,
      endTime: linked.endTime,
      serviceName: linked.serviceName,
      serviceId: linked.serviceId,
      categoryId: linked.categoryId,
      colorGroupRole: COLOR_GROUP_ROLE.wash,
      staffLabel: linked.staffName,
      nameEn: washEn,
      attendeeLabel,
    })
    return
  }

  if (washRole && linked) {
    const colorEn = services.find((s) => s.id === linked.serviceId)?.nameEn ?? ''
    const washEn = services.find((s) => s.id === apt.serviceId)?.nameEn ?? ''
    blocks.push({
      startTime: linked.startTime,
      endTime: linked.endTime,
      serviceName: linked.serviceName,
      serviceId: linked.serviceId,
      categoryId: linked.categoryId,
      staffLabel: linked.staffName,
      nameEn: colorEn,
      attendeeLabel,
    })
    blocks.push({
      startTime: apt.startTime,
      endTime: apt.occupiedSlots[0]?.endTime ?? apt.endTime,
      serviceName: apt.serviceName,
      serviceId: apt.serviceId,
      categoryId: apt.categoryId,
      colorGroupRole: COLOR_GROUP_ROLE.wash,
      staffLabel,
      nameEn: washEn,
      attendeeLabel,
    })
    return
  }

  const serviceEn = services.find((s) => s.id === apt.serviceId)?.nameEn ?? ''
  const slots =
    apt.occupiedSlots.length > 0
      ? apt.occupiedSlots
      : [{ startTime: apt.startTime, endTime: apt.endTime }]
  for (const slot of slots) {
    blocks.push({
      startTime: slot.startTime,
      endTime: slot.endTime,
      serviceName: apt.serviceName,
      serviceId: apt.serviceId,
      categoryId: apt.categoryId,
      staffLabel,
      nameEn: serviceEn,
      attendeeLabel,
    })
  }
}

export function AppointmentServiceBlocks({
  appointment,
  groupAppointments,
  staffName,
  services,
}: Props) {
  const sourceList =
    groupAppointments && groupAppointments.length > 1 ? groupAppointments : [appointment]
  const distinctAttendees = new Set(sourceList.map((a) => a.customerName.trim())).size > 1
  const hasAnyMember = sourceList.some((a) => Boolean(a.customerMemberId))
  const showAttendee = distinctAttendees || hasAnyMember

  const blocks: Block[] = []
  for (const item of sourceList) {
    appendAppointmentBlocks(
      blocks,
      item,
      staffName,
      services,
      showAttendee ? item.customerName : undefined,
    )
  }

  return (
    <ul className="space-y-2">
      {blocks.map((block, i) => (
        <li
          key={`${block.startTime}-${block.serviceId}-${i}`}
          className={`rounded px-3 py-2 text-sm font-medium leading-snug ${appointmentBlockBarClass(
            block.categoryId,
            block.serviceId,
            block.colorGroupRole,
          )}`}
        >
          <div>
            <span className="tabular-nums">
              {block.startTime}
              {block.endTime !== block.startTime ? ` – ${block.endTime}` : ''}
            </span>
            {' — '}
            {isColorGroupWashRow(block.colorGroupRole) && (
              <WashPhaseIcon className="mr-0.5 inline h-3.5 w-3.5 align-[-2px] opacity-90" title="Lavado" />
            )}
            {block.serviceName}
            {block.nameEn ? ` - ${block.nameEn}` : ''} ({block.staffLabel})
          </div>
          {block.attendeeLabel && (
            <div className="mt-0.5 text-xs font-normal opacity-85">
              Para: {block.attendeeLabel}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
