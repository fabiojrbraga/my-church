import axios from 'axios'
import { labels } from '@my-church/shared'

export type UserRoleKey = keyof typeof labels.papelUsuario
export type BoardRoleKey = keyof typeof labels.cargoDiretoria
export type BranchTypeKey = keyof typeof labels.tipoFilial
export type PersonCategoryKey = keyof typeof labels.tipoPessoa

export interface BranchOption {
  id: string
  name: string
  type: BranchTypeKey
  isActive: boolean
}

export interface PersonLookupOption {
  id: string
  fullName: string
  email: string | null
  phone: string | null
  category: PersonCategoryKey
  branchId: string
  hasUser: boolean
  linkedUserId: string | null
}

export interface UsersLookupsResponse {
  branches: BranchOption[]
  activeBranchId: string
  canManageAllBranches: boolean
  assignableRoles: UserRoleKey[]
  people: PersonLookupOption[]
}

export interface UserRecord {
  id: string
  email: string
  role: UserRoleKey
  branchId: string
  personId: string | null
  isActive: boolean
  lastLoginAt: string | null
  createdAt: string
  updatedAt: string
  branch: {
    id: string
    name: string
    type: BranchTypeKey
    isActive: boolean
  }
  person: {
    id: string
    fullName: string
    email: string | null
    phone: string | null
    category: PersonCategoryKey
  } | null
}

export interface BoardMemberRecord {
  id: string
  personId: string
  branchId: string
  role: BoardRoleKey
  startDate: string
  endDate: string | null
  isActive: boolean
  createdAt: string
  person: {
    id: string
    fullName: string
    email: string | null
    phone: string | null
    category: PersonCategoryKey
  }
  branch: {
    id: string
    name: string
    type: BranchTypeKey
  }
}

export interface AuditLogRecord {
  id: string
  userId: string
  action: string
  resource: string
  resourceId: string
  oldData: Record<string, unknown> | null
  newData: Record<string, unknown> | null
  ipAddress: string | null
  createdAt: string
  user: {
    id: string
    email: string
    role: UserRoleKey
    branchId: string
    person: {
      fullName: string
    } | null
  }
}

export const ALL_USER_ROLES = Object.keys(labels.papelUsuario) as UserRoleKey[]
export const ALL_BOARD_ROLES = Object.keys(labels.cargoDiretoria) as BoardRoleKey[]

export function getApiErrorMessage(error: unknown, fallback = 'Nao foi possivel concluir a operacao.') {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: string } | undefined
    if (data?.message) return data.message
  }
  return fallback
}

export function formatDateTimeBr(value: string | null | undefined) {
  if (!value) return 'Nunca acessou'
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

export function formatDateBr(value: string | null | undefined) {
  if (!value) return 'Em aberto'
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value))
}

export function toInputDate(value: string | null | undefined) {
  if (!value) return ''
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return parsed.toISOString().slice(0, 10)
}

export function getUserRoleBadgeVariant(role: UserRoleKey) {
  switch (role) {
    case 'SUPER_ADMIN':
      return 'destructive' as const
    case 'BOARD_MEMBER':
      return 'info' as const
    case 'BRANCH_ADMIN':
      return 'default' as const
    case 'TREASURER':
      return 'warning' as const
    case 'SECRETARY':
    case 'MINISTRY_LEADER':
      return 'success' as const
    default:
      return 'secondary' as const
  }
}
