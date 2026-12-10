import type { labels } from '@my-church/shared'

export type EventStatusKey = keyof typeof labels.statusEvento
export type RegistrationStatusKey = keyof typeof labels.statusInscricao
export type PaymentStatusKey = keyof typeof labels.statusPagamento
export type PaymentMethodKey = keyof typeof labels.formaPagamento

export interface EventImageRecord {
  id: string
  url: string
  caption: string | null
  order: number
  createdAt: string
}

export interface EventRecord {
  id: string
  branchId: string
  title: string
  description: string | null
  location: string | null
  startDate: string
  endDate: string | null
  coverImageUrl: string | null
  status: EventStatusKey
  maxCapacity: number | null
  registrationFee: number | null
  requiresRegistration: boolean
  registrationDeadline: string | null
  pixAddressId: string | null
  isPublic: boolean
  createdAt: string
  updatedAt: string
  branch: {
    id: string
    name: string
    type: keyof typeof labels.tipoFilial
    isActive: boolean
  }
  pixAddress: {
    id: string
    identifier: string
    purpose: string
    isActive: boolean
    expiresAt: string | null
  } | null
  images: EventImageRecord[]
  counts: {
    total: number
    confirmed: number
    pending: number
    waitlisted: number
    cancelled: number
    occupied: number
    paid: number
  }
  financialSummary: {
    expectedAmount: number
    paidAmount: number
    pendingAmount: number
    exemptCount: number
    paidCount: number
  }
  canDelete: boolean
}

export interface EventOptionsResponse {
  branches: Array<{
    id: string
    name: string
    type: keyof typeof labels.tipoFilial
    isActive: boolean
  }>
  pixAddresses: Array<{
    id: string
    branchId: string
    identifier: string
    purpose: string
    expiresAt: string | null
  }>
  canManageAllBranches: boolean
  currentBranchId: string
}

export interface EventRegistrationRecord {
  id: string
  eventId: string
  personId: string
  status: RegistrationStatusKey
  paymentStatus: PaymentStatusKey
  paymentMethod: PaymentMethodKey | null
  amount: number | null
  notes: string | null
  registeredAt: string
  updatedAt: string
  person: {
    id: string
    fullName: string
    preferredName: string | null
    email: string | null
    phone: string | null
    whatsapp: string | null
    cpf: string | null
    category: keyof typeof labels.tipoPessoa
  }
}

export interface EventRegistrationsResponse {
  items: EventRegistrationRecord[]
  summary: {
    total: number
    confirmed: number
    pending: number
    waitlisted: number
    cancelled: number
    occupied: number
    maxCapacity: number | null
    expectedAmount: number
    paidAmount: number
    pendingAmount: number
    exemptCount: number
    paidCount: number
  }
}

export interface PersonOption {
  id: string
  branchId: string
  fullName: string
  email: string | null
  whatsapp: string | null
  phone: string | null
  cpf: string | null
  category: keyof typeof labels.tipoPessoa
}
