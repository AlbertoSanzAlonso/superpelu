import { useCallback, useRef, useState } from 'react'
import {
  ApiError,
  createAdminAppointment,
  previewSeriesConflicts,
  updateAdminAppointment,
} from '@/lib/api'
import {
  appointmentMemberBooking,
  buildServiceMembersPayload,
  draftHasAnyOtherMember,
  type AppointmentDraft,
} from '@/components/agenda/staff/types'
import type { StaffDaySchedule } from '@/types/booking'
import type {
  SeriesPreviewResult,
  SeriesConflictResolution,
} from '@/lib/api'
import type { Locale } from '@/i18n/types'
import { shouldAskForeignPhoneLocaleInAgenda } from '@/hooks/useForeignPhoneLocalePrompt'
import { suppressForeignPhoneLocalePrompt } from '@/lib/agenda/foreignPhoneLocalePrompt'
import { shouldPromptGuestCustomer, shouldPromptGuestToCustomerConversion } from '@/hooks/useGuestCustomerPrompt'
import {
  customerNotesNeedWarning,
  markCustomerNotesAcknowledged,
} from '@/lib/agenda/customerNotesWarning'
import { isGuestCustomerPhone } from '@/lib/customer/guestPhone'
import type { EditingScheduleBaseline } from './types'
import { appointmentScheduleChanged } from './types'
import type { ConfirmDialogState } from '@/components/ui/ConfirmDialog'
import {
  incompleteAppointmentMessage,
  missingStaffAppointmentFields,
} from '@/lib/agenda/appointmentDraftValidation'

function shouldAskCreateWhatsAppNotify(phone: string): boolean {
  const trimmed = phone.trim()
  return Boolean(trimmed) && !isGuestCustomerPhone(trimmed)
}

type PersistDeps = {
  adminToken: string
  date: string
  activeStaffId: string | null
  aptDraft: AppointmentDraft
  editingId: string | null
  editingGuestPhone: string | null
  editingScheduleBaseline: EditingScheduleBaseline | null
  closeAppointmentDetail: () => void
  resetAppointmentForm: () => void
  clearSelection: () => void
  load: () => Promise<StaffDaySchedule[] | null>
  setError: (message: string) => void
  setConfirmDialog: (dialog: ConfirmDialogState | null) => void
  setWhatsAppNotifyDialogOpen: (open: boolean) => void
  setWhatsAppNotifyContext: (context: 'create' | 'edit' | 'move' | 'cancel') => void
  setAppointmentFormOpen: (open: boolean) => void
  resyncAppointmentSnapshots?: (options?: { notify?: boolean }) => Promise<void>
}

export function useAdminAppointmentPersist({
  adminToken,
  date,
  activeStaffId,
  aptDraft,
  editingId,
  editingGuestPhone,
  editingScheduleBaseline,
  closeAppointmentDetail,
  resetAppointmentForm,
  clearSelection,
  load,
  setError,
  setConfirmDialog,
  setWhatsAppNotifyDialogOpen,
  setWhatsAppNotifyContext,
  setAppointmentFormOpen,
  resyncAppointmentSnapshots,
}: PersistDeps) {
  const showIncompleteAlert = useCallback(
    (missing: string[], message?: string) => {
      setConfirmDialog({
        title: 'Datos incompletos',
        message: message ?? incompleteAppointmentMessage(missing),
        confirmLabel: 'Aceptar',
        alert: true,
        onConfirm: () => undefined,
      })
    },
    [setConfirmDialog],
  )
  const [seriesConflictOpen, setSeriesConflictOpen] = useState(false)
  const [seriesConflictPreview, setSeriesConflictPreview] = useState<SeriesPreviewResult | null>(null)
  const [seriesConflictBusy, setSeriesConflictBusy] = useState(false)
  const [foreignPhoneLocalePromptOpen, setForeignPhoneLocalePromptOpen] = useState(false)
  const [guestCustomerPromptOpen, setGuestCustomerPromptOpen] = useState(false)
  const [guestToCustomerPromptOpen, setGuestToCustomerPromptOpen] = useState(false)
  const [customerNotesWarningOpen, setCustomerNotesWarningOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const createLocaleRef = useRef<Locale>(aptDraft.customerLocale)
  /** Idioma tocado a propósito (selector o aviso de número extranjero). */
  const updateCustomerLocaleRef = useRef(false)
  const pendingNotifyWhatsAppRef = useRef<boolean | undefined>(undefined)

  const markCustomerLocaleTouched = useCallback(() => {
    updateCustomerLocaleRef.current = true
  }, [])

  const resetCustomerLocaleTouched = useCallback(() => {
    updateCustomerLocaleRef.current = false
  }, [])

  function buildAlignedServiceFields(filteredServiceIds: string[]) {
    const keptIndexes = aptDraft.serviceIds
      .map((id, index) => (id !== '' ? index : -1))
      .filter((index) => index >= 0)
    const staffAssignments =
      aptDraft.staffAssignments.length === aptDraft.serviceIds.length
        ? keptIndexes.map((index) => aptDraft.staffAssignments[index] || activeStaffId!)
        : filteredServiceIds.map(() => activeStaffId!)
    const serviceDurations =
      aptDraft.serviceDurations.length === aptDraft.serviceIds.length
        ? keptIndexes.map((index) => aptDraft.serviceDurations[index] ?? null)
        : aptDraft.serviceDurations.length === filteredServiceIds.length
          ? aptDraft.serviceDurations
          : undefined
    const rawStartTimes =
      aptDraft.serviceStartTimes.length === aptDraft.serviceIds.length
        ? keptIndexes.map((index) => aptDraft.serviceStartTimes[index] ?? '')
        : aptDraft.serviceStartTimes.length === filteredServiceIds.length
          ? aptDraft.serviceStartTimes
          : []
    const serviceStartTimes =
      rawStartTimes.length === filteredServiceIds.length && rawStartTimes.some((t) => t !== '')
        ? rawStartTimes.map((t, i) => (i === 0 && !t ? aptDraft.startTime : t))
        : undefined
    const visitStartTime =
      serviceStartTimes?.[0] || aptDraft.startTime
    const serviceMembers = buildServiceMembersPayload(aptDraft, keptIndexes)
    return { staffAssignments, serviceDurations, serviceStartTimes, visitStartTime, serviceMembers }
  }

  const doPersistAppointment = useCallback(
    async (
      notifyCustomerWhatsApp?: boolean,
      customerLocaleOverride?: Locale,
      guestCustomer = false,
    ): Promise<boolean> => {
      if (!activeStaffId || !adminToken) return false
      if (isSubmitting) return false
      setIsSubmitting(true)
      const customerLocale = customerLocaleOverride ?? aptDraft.customerLocale
      createLocaleRef.current = customerLocale
      if (customerLocaleOverride != null) {
        updateCustomerLocaleRef.current = true
      }
      const updateCustomerLocale = updateCustomerLocaleRef.current
      setError('')
      try {
        const filteredServiceIds = aptDraft.serviceIds.filter((s) => s !== '')
        const {
          staffAssignments,
          serviceDurations,
          serviceStartTimes,
          visitStartTime,
          serviceMembers,
        } = buildAlignedServiceFields(filteredServiceIds)
        if (editingId) {
          const editDate = aptDraft.date || date
          await updateAdminAppointment(editingId, adminToken, {
            staffId: activeStaffId,
            staffAssignments,
            serviceIds: filteredServiceIds,
            serviceStartTimes,
            serviceDurations,
            serviceId: filteredServiceIds[0] || '',
            date: editDate,
            startTime: visitStartTime,
            customerFirstName: aptDraft.customerFirstName,
            customerLastName: aptDraft.customerLastName,
            customerPhone: aptDraft.customerPhone,
            customerEmail: aptDraft.customerEmail || undefined,
            customerNotes: aptDraft.customerNotes || undefined,
            notes: aptDraft.notes || undefined,
            customerLocale,
            ...(updateCustomerLocale ? { updateCustomerLocale: true } : {}),
            notifyCustomerWhatsApp,
            forceSchedule: true,
            ...(guestCustomer || (editingGuestPhone && !aptDraft.customerPhone.trim())
              ? { guestCustomer: true }
              : {}),
            ...(filteredServiceIds.length <= 1
              ? appointmentMemberBooking(aptDraft.householdMembers ?? [], { explicitSelf: true })
              : {}),
            serviceMembers,
          })
          await resyncAppointmentSnapshots?.({ notify: true })
        } else {
          const isMultiTreatmentSeries =
            filteredServiceIds.length > 1 && aptDraft.recurrenceScope === 'weekly'

          if (isMultiTreatmentSeries) {
            const preview = await previewSeriesConflicts(
              {
                staffId: activeStaffId,
                staffAssignments,
                serviceIds: filteredServiceIds,
                serviceStartTimes,
                serviceDurations,
                date,
                startTime: visitStartTime,
                customerFirstName: aptDraft.customerFirstName,
                customerLastName: aptDraft.customerLastName,
                customerPhone: guestCustomer ? '' : aptDraft.customerPhone,
                customerEmail: aptDraft.customerEmail || undefined,
                customerNotes: aptDraft.customerNotes || undefined,
                notes: aptDraft.notes || undefined,
                customerLocale,
                ...(updateCustomerLocale ? { updateCustomerLocale: true } : {}),
                scope: 'weekly',
                endDate: aptDraft.recurrenceEndDate || undefined,
                ...(guestCustomer ? { guestCustomer: true } : {}),
                serviceMembers,
              },
              adminToken,
            )

            if (preview.conflicts.length > 0) {
              pendingNotifyWhatsAppRef.current = notifyCustomerWhatsApp
              setSeriesConflictPreview(preview)
              setSeriesConflictOpen(true)
              return false
            }
          }

          await createAdminAppointment(
            {
              staffId: activeStaffId,
              staffAssignments,
              serviceIds: filteredServiceIds,
              serviceStartTimes,
              serviceDurations,
              date,
              startTime: visitStartTime,
              customerFirstName: aptDraft.customerFirstName,
              customerLastName: aptDraft.customerLastName,
              customerPhone: guestCustomer ? '' : aptDraft.customerPhone,
              customerEmail: aptDraft.customerEmail || undefined,
              customerNotes: aptDraft.customerNotes || undefined,
              notes: aptDraft.notes || undefined,
              customerLocale,
              ...(updateCustomerLocale ? { updateCustomerLocale: true } : {}),
              scope: aptDraft.recurrenceScope === 'weekly' ? 'weekly' : undefined,
              endDate:
                aptDraft.recurrenceScope === 'weekly' && aptDraft.recurrenceEndDate
                  ? aptDraft.recurrenceEndDate
                  : undefined,
              forceSchedule: true,
              ...(guestCustomer ? { guestCustomer: true } : {}),
              ...(notifyCustomerWhatsApp === true ? { notifyCustomerWhatsApp: true } : {}),
              ...(filteredServiceIds.length <= 1
                ? appointmentMemberBooking(aptDraft.householdMembers ?? [])
                : {}),
              serviceMembers,
            },
            adminToken,
          )
          await resyncAppointmentSnapshots?.({ notify: true })
        }
        setWhatsAppNotifyDialogOpen(false)
        setAppointmentFormOpen(false)
        closeAppointmentDetail()
        resetAppointmentForm()
        clearSelection()
        updateCustomerLocaleRef.current = false
        await load()
        return true
      } catch (err) {
        const message = err instanceof ApiError ? err.message : 'No se pudo guardar la cita'
        if (err instanceof ApiError && /falta|incompleto/i.test(message)) {
          showIncompleteAlert([], message)
        } else {
          setError(message)
        }
        return false
      } finally {
        setIsSubmitting(false)
      }
    },
    [
      activeStaffId,
      adminToken,
      editingId,
      editingGuestPhone,
      isSubmitting,
      aptDraft,
      date,
      resetAppointmentForm,
      closeAppointmentDetail,
      clearSelection,
      load,
      setError,
      showIncompleteAlert,
      resyncAppointmentSnapshots,
      setWhatsAppNotifyDialogOpen,
      setAppointmentFormOpen,
    ],
  )

  const persistAppointment = useCallback(
    async (notifyCustomerWhatsApp?: boolean): Promise<boolean> => {
      if (notifyCustomerWhatsApp !== undefined) {
        pendingNotifyWhatsAppRef.current = notifyCustomerWhatsApp
      }
      // No pasar createLocaleRef como override: eso marcaba updateCustomerLocale
      // y podía reaplicar un idioma viejo (p. ej. English) al confirmar WhatsApp.
      return doPersistAppointment(notifyCustomerWhatsApp)
    },
    [doPersistAppointment],
  )

  const saveAppointment = useCallback(
    async (e: React.FormEvent): Promise<boolean> => {
      e.preventDefault()
      if (!activeStaffId || !adminToken) return false
      const missing = missingStaffAppointmentFields({
        draft: aptDraft,
        staffId: activeStaffId,
        agendaDate: date,
        requirePhone: Boolean(editingId && !editingGuestPhone),
      })
      if (missing.length > 0) {
        showIncompleteAlert(missing)
        return false
      }
      if (draftHasAnyOtherMember(aptDraft) && !aptDraft.customerPhone.trim()) {
        showIncompleteAlert(['teléfono'], 'Indica un teléfono para guardar el miembro.')
        return false
      }
      if (
        editingId &&
        shouldPromptGuestToCustomerConversion(editingGuestPhone, aptDraft.customerPhone)
      ) {
        setGuestToCustomerPromptOpen(true)
        return false
      }
      if (editingId) {
        const scheduleChanged =
          editingScheduleBaseline !== null &&
          appointmentScheduleChanged(editingScheduleBaseline, {
            staffId: activeStaffId,
            date: aptDraft.date || date,
            startTime: aptDraft.startTime,
          })
        if (scheduleChanged) {
          setWhatsAppNotifyContext('edit')
          setWhatsAppNotifyDialogOpen(true)
          return false
        }
        return persistAppointment()
      }
      if (
        customerNotesNeedWarning(aptDraft.customerPhone, aptDraft.customerNotes)
      ) {
        setCustomerNotesWarningOpen(true)
        return false
      }
      if (
        shouldPromptGuestCustomer({
          phone: aptDraft.customerPhone,
          firstName: aptDraft.customerFirstName,
        })
      ) {
        setGuestCustomerPromptOpen(true)
        return false
      }
      if (shouldAskForeignPhoneLocaleInAgenda(aptDraft.customerPhone, aptDraft.customerLocale)) {
        setForeignPhoneLocalePromptOpen(true)
        return false
      }
      if (shouldAskCreateWhatsAppNotify(aptDraft.customerPhone)) {
        createLocaleRef.current = aptDraft.customerLocale
        setWhatsAppNotifyContext('create')
        setWhatsAppNotifyDialogOpen(true)
        return false
      }
      return persistAppointment()
    },
    [
      activeStaffId,
      adminToken,
      editingId,
      editingGuestPhone,
      editingScheduleBaseline,
      date,
      aptDraft,
      persistAppointment,
      showIncompleteAlert,
      setWhatsAppNotifyDialogOpen,
      setWhatsAppNotifyContext,
    ],
  )

  const acceptCustomerNotesWarning = useCallback(async () => {
    markCustomerNotesAcknowledged(aptDraft.customerPhone, aptDraft.customerNotes)
    setCustomerNotesWarningOpen(false)
    if (
      shouldPromptGuestCustomer({
        phone: aptDraft.customerPhone,
        firstName: aptDraft.customerFirstName,
      })
    ) {
      setGuestCustomerPromptOpen(true)
      return
    }
    if (shouldAskForeignPhoneLocaleInAgenda(aptDraft.customerPhone, aptDraft.customerLocale)) {
      setForeignPhoneLocalePromptOpen(true)
      return
    }
    if (shouldAskCreateWhatsAppNotify(aptDraft.customerPhone)) {
      createLocaleRef.current = aptDraft.customerLocale
      setWhatsAppNotifyContext('create')
      setWhatsAppNotifyDialogOpen(true)
      return
    }
    await persistAppointment()
  }, [
    aptDraft.customerPhone,
    aptDraft.customerNotes,
    aptDraft.customerFirstName,
    aptDraft.customerLocale,
    persistAppointment,
    setWhatsAppNotifyContext,
    setWhatsAppNotifyDialogOpen,
  ])

  const acceptGuestCustomer = useCallback(async () => {
    setGuestCustomerPromptOpen(false)
    pendingNotifyWhatsAppRef.current = false
    await doPersistAppointment(false, undefined, true)
  }, [doPersistAppointment])

  const declineGuestCustomer = useCallback(() => {
    setGuestCustomerPromptOpen(false)
  }, [])

  const acceptGuestToCustomer = useCallback(async () => {
    setGuestToCustomerPromptOpen(false)
    if (
      editingId &&
      editingScheduleBaseline !== null &&
      appointmentScheduleChanged(editingScheduleBaseline, {
        staffId: activeStaffId!,
        date: aptDraft.date || date,
        startTime: aptDraft.startTime,
      })
    ) {
      setWhatsAppNotifyContext('edit')
      setWhatsAppNotifyDialogOpen(true)
      return
    }
    await doPersistAppointment()
  }, [
    doPersistAppointment,
    editingId,
    editingScheduleBaseline,
    activeStaffId,
    aptDraft.date,
    aptDraft.startTime,
    date,
    setWhatsAppNotifyContext,
    setWhatsAppNotifyDialogOpen,
  ])

  const declineGuestToCustomer = useCallback(() => {
    setGuestToCustomerPromptOpen(false)
  }, [])

  const continueCreateAfterLocale = useCallback(
    async (locale: Locale) => {
      setForeignPhoneLocalePromptOpen(false)
      createLocaleRef.current = locale
      updateCustomerLocaleRef.current = true
      if (shouldAskCreateWhatsAppNotify(aptDraft.customerPhone)) {
        setWhatsAppNotifyContext('create')
        setWhatsAppNotifyDialogOpen(true)
        return
      }
      await doPersistAppointment(undefined, locale)
    },
    [
      aptDraft.customerPhone,
      doPersistAppointment,
      setWhatsAppNotifyContext,
      setWhatsAppNotifyDialogOpen,
    ],
  )

  const acceptForeignPhoneLocale = useCallback(
    async (dontAskAgain?: boolean) => {
      if (dontAskAgain) suppressForeignPhoneLocalePrompt()
      await continueCreateAfterLocale('en')
    },
    [continueCreateAfterLocale],
  )

  const declineForeignPhoneLocale = useCallback(
    async (dontAskAgain?: boolean) => {
      if (dontAskAgain) suppressForeignPhoneLocalePrompt()
      await continueCreateAfterLocale('es')
    },
    [continueCreateAfterLocale],
  )

  const closeForeignPhoneLocalePrompt = useCallback(() => {
    setForeignPhoneLocalePromptOpen(false)
  }, [])

  const closeSeriesConflictModal = useCallback(() => {
    if (seriesConflictBusy) return
    setSeriesConflictOpen(false)
    setSeriesConflictPreview(null)
  }, [seriesConflictBusy])

  const resolveSeriesConflicts = useCallback(
    async (resolutions: SeriesConflictResolution[]): Promise<boolean> => {
      if (!activeStaffId || !adminToken) return false
      setError('')
      setSeriesConflictBusy(true)
      try {
        const filteredServiceIds = aptDraft.serviceIds.filter((s) => s !== '')
        const {
          staffAssignments,
          serviceDurations,
          serviceStartTimes,
          visitStartTime,
          serviceMembers,
        } = buildAlignedServiceFields(filteredServiceIds)
        await createAdminAppointment(
          {
            staffId: activeStaffId,
            staffAssignments,
            serviceIds: filteredServiceIds,
            serviceStartTimes,
            serviceDurations,
            date,
            startTime: visitStartTime,
            customerFirstName: aptDraft.customerFirstName,
            customerLastName: aptDraft.customerLastName,
            customerPhone: aptDraft.customerPhone,
            customerEmail: aptDraft.customerEmail || undefined,
            customerNotes: aptDraft.customerNotes || undefined,
            notes: aptDraft.notes || undefined,
            customerLocale: aptDraft.customerLocale,
            ...(updateCustomerLocaleRef.current ? { updateCustomerLocale: true } : {}),
            scope: 'weekly',
            endDate: aptDraft.recurrenceEndDate || undefined,
            forceSchedule: true,
            conflictResolutions: resolutions,
            ...(pendingNotifyWhatsAppRef.current === true
              ? { notifyCustomerWhatsApp: true }
              : {}),
            ...(filteredServiceIds.length <= 1
              ? appointmentMemberBooking(aptDraft.householdMembers ?? [])
              : {}),
            serviceMembers,
          },
          adminToken,
        )
        await resyncAppointmentSnapshots?.({ notify: true })
        setSeriesConflictOpen(false)
        setSeriesConflictPreview(null)
        setWhatsAppNotifyDialogOpen(false)
        setAppointmentFormOpen(false)
        closeAppointmentDetail()
        resetAppointmentForm()
        clearSelection()
        updateCustomerLocaleRef.current = false
        await load()
        return true
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'No se pudo crear la serie')
        return false
      } finally {
        setSeriesConflictBusy(false)
      }
    },
    [
      activeStaffId,
      adminToken,
      aptDraft,
      date,
      resetAppointmentForm,
      closeAppointmentDetail,
      clearSelection,
      load,
      setError,
      resyncAppointmentSnapshots,
      setWhatsAppNotifyDialogOpen,
      setAppointmentFormOpen,
    ],
  )

  return {
    persistAppointment,
    saveAppointment,
    isSubmitting,
    customerNotesWarningOpen,
    acceptCustomerNotesWarning,
    foreignPhoneLocalePromptOpen,
    acceptForeignPhoneLocale,
    declineForeignPhoneLocale,
    closeForeignPhoneLocalePrompt,
    guestCustomerPromptOpen,
    acceptGuestCustomer,
    declineGuestCustomer,
    guestToCustomerPromptOpen,
    acceptGuestToCustomer,
    declineGuestToCustomer,
    seriesConflictOpen,
    seriesConflictPreview,
    seriesConflictBusy,
    closeSeriesConflictModal,
    resolveSeriesConflicts,
    markCustomerLocaleTouched,
    resetCustomerLocaleTouched,
  }
}
