import axios from 'axios'
import { labels } from '@my-church/shared'

export type ScheduleStatusValue = keyof typeof labels.statusEscala
export type DayOfWeekValue = keyof typeof labels.diaDaSemana

export type FeedbackMessage = {
  type: 'success' | 'error'
  message: string
}

export interface BranchOption {
  id: string
  name: string
  type: keyof typeof labels.tipoFilial
  isActive: boolean
}

export interface ServiceTypeRecord {
  id: string
  branchId: string
  name: string
  isActive: boolean
  branch?: BranchOption
  schedulesCount: number
  canDelete: boolean
}

export interface ServiceRoleRecord {
  id: string
  name: string
  slotsCount: number
  canDelete: boolean
}

export interface SchedulePersonOption {
  id: string
  branchId: string
  fullName: string
  phone: string | null
  whatsapp: string | null
  category: keyof typeof labels.tipoPessoa
}

export interface MemberAvailabilityRecord {
  id: string
  personId: string
  dayOfWeek: number
  isAvailable: boolean
  notes: string | null
}

export interface ScheduleSlotRecord {
  id: string
  scheduleId: string
  roleId: string
  personId: string | null
  confirmed: boolean
  notes: string | null
  role: {
    id: string
    name: string
  }
  person: {
    id: string
    fullName: string
    phone: string | null
    whatsapp: string | null
    category: keyof typeof labels.tipoPessoa
  } | null
}

export interface ScheduleRecord {
  id: string
  branchId: string
  serviceTypeId: string
  date: string
  title: string | null
  notes: string | null
  status: ScheduleStatusValue
  createdAt: string
  updatedAt: string
  branch: BranchOption
  serviceType: {
    id: string
    name: string
    isActive: boolean
  }
  slots: ScheduleSlotRecord[]
  summary: {
    totalSlots: number
    filledSlots: number
    unfilledSlots: number
    confirmedSlots: number
    pendingConfirmationSlots: number
  }
}

export interface ScheduleLookupsResponse {
  branches: BranchOption[]
  activeBranchId: string
  canManageAllBranches: boolean
  canManageSchedules: boolean
  currentPersonId: string | null
  serviceTypes: ServiceTypeRecord[]
  serviceRoles: ServiceRoleRecord[]
  people: SchedulePersonOption[]
  availabilities: MemberAvailabilityRecord[]
}

export const SHORT_DAY_LABELS: Record<DayOfWeekValue, string> = {
  0: 'Dom',
  1: 'Seg',
  2: 'Ter',
  3: 'Qua',
  4: 'Qui',
  5: 'Sex',
  6: 'Sab',
}

export const DAYS_OF_WEEK: DayOfWeekValue[] = [0, 1, 2, 3, 4, 5, 6]

export function getErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message ?? 'Nao foi possivel concluir a operacao.'
  }
  return 'Nao foi possivel concluir a operacao.'
}

export function getCurrentMonthValue(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

export function toDateTimeLocalValue(dateInput: string | Date): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function getDefaultNewScheduleDateTime(): string {
  const date = new Date()
  // Proximo domingo as 19:00 por padrao
  const daysUntilSunday = (7 - date.getDay()) % 7
  date.setDate(date.getDate() + (daysUntilSunday === 0 ? 7 : daysUntilSunday))
  date.setHours(19, 0, 0, 0)
  return toDateTimeLocalValue(date)
}

export function addDaysToDateTimeLocal(isoOrDate: string | Date, days: number): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : new Date(isoOrDate.getTime())
  if (Number.isNaN(date.getTime())) return getDefaultNewScheduleDateTime()
  date.setDate(date.getDate() + days)
  return toDateTimeLocalValue(date)
}

export function getDayOfWeekFromDate(dateInput: string): DayOfWeekValue | null {
  if (!dateInput) return null
  const date = new Date(dateInput)
  if (Number.isNaN(date.getTime())) return null
  return date.getDay() as DayOfWeekValue
}

export function formatScheduleDateTime(isoDate: string): {
  weekday: string
  dateText: string
  timeText: string
  dayOfWeek: DayOfWeekValue
} {
  const date = new Date(isoDate)
  const dayOfWeek = date.getDay() as DayOfWeekValue
  const dateText = date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
  const timeText = date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  })

  return {
    weekday: labels.diaDaSemana[dayOfWeek],
    dateText,
    timeText,
    dayOfWeek,
  }
}

export function buildAvailabilityMap(
  availabilities: MemberAvailabilityRecord[],
): Map<string, MemberAvailabilityRecord> {
  const map = new Map<string, MemberAvailabilityRecord>()
  for (const item of availabilities) {
    map.set(`${item.personId}:${item.dayOfWeek}`, item)
  }
  return map
}

export function getUnavailabilityEntry(
  availabilityMap: Map<string, MemberAvailabilityRecord>,
  personId: string | null | undefined,
  dayOfWeek: DayOfWeekValue | null,
): MemberAvailabilityRecord | null {
  if (!personId || dayOfWeek === null) return null
  const entry = availabilityMap.get(`${personId}:${dayOfWeek}`)
  if (!entry || entry.isAvailable) return null
  return entry
}
