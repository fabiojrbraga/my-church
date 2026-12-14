import axios from 'axios'
import { labels } from '@my-church/shared'

export type FeedbackMessage = {
  type: 'success' | 'error'
  message: string
}

export type ScheduleStatusKey = keyof typeof labels.statusEscala

export interface WorshipBranchOption {
  id: string
  name: string
  type: keyof typeof labels.tipoFilial
  isActive: boolean
}

export interface WorshipServiceType {
  id: string
  branchId: string
  name: string
  isActive: boolean
}

export interface WorshipServiceRole {
  id: string
  name: string
}

export interface WorshipPersonOption {
  id: string
  fullName: string
  preferredName: string | null
  whatsapp: string | null
  phone: string | null
  email: string | null
  category: keyof typeof labels.tipoPessoa
}

export interface WorshipSongRecord {
  id: string
  branchId: string
  title: string
  artist: string | null
  musicalKey: string | null
  bpm: number | null
  category: string | null
  youtubeUrl: string | null
  chordChartUrl: string | null
  lyrics: string | null
  notes: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
  usageCount: number
  canDelete: boolean
}

export interface WorshipScheduleSlotRecord {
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
    preferredName: string | null
    whatsapp: string | null
    phone: string | null
  } | null
}

export interface WorshipSetlistItemRecord {
  id: string
  scheduleId: string
  songId: string
  order: number
  keyOverride: string | null
  leaderPersonId: string | null
  notes: string | null
  createdAt: string
  song: {
    id: string
    title: string
    artist: string | null
    musicalKey: string | null
    bpm: number | null
    category: string | null
    youtubeUrl: string | null
    chordChartUrl: string | null
    lyrics: string | null
    notes: string | null
    isActive: boolean
  }
  leaderPerson: {
    id: string
    fullName: string
    preferredName: string | null
  } | null
}

export interface WorshipScheduleRecord {
  id: string
  branchId: string
  serviceTypeId: string
  date: string
  title: string | null
  notes: string | null
  status: ScheduleStatusKey
  createdAt: string
  updatedAt: string
  branch: {
    id: string
    name: string
    type: keyof typeof labels.tipoFilial
  }
  serviceType: {
    id: string
    name: string
    isActive: boolean
  }
  slots: WorshipScheduleSlotRecord[]
  setlistItems: WorshipSetlistItemRecord[]
}

export interface WorshipLookupsResponse {
  branches: WorshipBranchOption[]
  activeBranchId: string
  canManageAllBranches: boolean
  canManage: boolean
  currentPersonId: string | null
  serviceTypes: WorshipServiceType[]
  serviceRoles: WorshipServiceRole[]
  people: WorshipPersonOption[]
  songs: WorshipSongRecord[]
}

export const COMMON_MUSICAL_KEYS = [
  'C',
  'C#',
  'Db',
  'D',
  'Eb',
  'E',
  'F',
  'F#',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
  'Cm',
  'Dm',
  'Em',
  'Fm',
  'F#m',
  'Gm',
  'Am',
  'Bm',
] as const

export const COMMON_SONG_CATEGORIES = [
  'Adoração',
  'Celebração',
  'Ceia',
  'Oferta',
  'Comunhão',
  'Consagração',
  'Clamor',
  'Encerramento',
] as const

export function getErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.message
    if (typeof message === 'string' && message.trim()) return message
  }
  return 'Não foi possível concluir a operação.'
}

export function getPersonDisplayName(
  person: { fullName: string; preferredName?: string | null } | null | undefined,
) {
  if (!person) return 'Em aberto'
  return person.preferredName ? `${person.preferredName} (${person.fullName})` : person.fullName
}

export function getPersonShortName(
  person: { fullName: string; preferredName?: string | null } | null | undefined,
) {
  if (!person) return 'Em aberto'
  return person.preferredName || person.fullName
}

export function formatScheduleDateTime(isoDate: string) {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return isoDate
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function formatScheduleDateOnly(isoDate: string) {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return isoDate
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

export function toDateTimeLocalValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function getEffectiveKey(item: {
  keyOverride: string | null
  song: { musicalKey: string | null }
}) {
  return item.keyOverride || item.song.musicalKey || null
}

export function getScheduleStatusBadgeVariant(status: ScheduleStatusKey) {
  if (status === 'PUBLISHED') return 'success' as const
  if (status === 'ARCHIVED') return 'secondary' as const
  return 'warning' as const
}
