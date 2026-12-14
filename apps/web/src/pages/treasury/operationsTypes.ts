import axios from 'axios'
import type { labels } from '@my-church/shared'
import type { TransactionTypeKey } from './types'

export type RecurrencePeriodKey = keyof typeof labels.periodicidade

export interface AccountBalanceRecord {
  id: string
  name: string
  bank: string | null
  agency: string | null
  accountNumber: string | null
  isActive: boolean
  initialBalance: number
  incomeTotal: number
  expenseTotal: number
  currentBalance: number
}

export interface TransactionItem {
  id: string
  branchId: string
  accountId: string
  categoryId: string
  type: TransactionTypeKey
  amount: number
  date: string
  description: string
  personId: string | null
  ministryId: string | null
  contractId: string | null
  isReconciled: boolean
  receiptUrl: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
  account: { id: string; name: string; bank: string | null; isActive: boolean }
  category: { id: string; name: string; type: TransactionTypeKey }
  ministry: { id: string; name: string } | null
  contract: { id: string; description: string } | null
  person: { id: string; fullName: string } | null
  tithe: { id: string; monthRef: string } | null
  namedOffering: { id: string; offeringName: string } | null
  isLockedByReconciliation: boolean
}

export interface TransactionsListResponse {
  items: TransactionItem[]
  pagination: {
    page: number
    pageSize: number
    total: number
    totalPages: number
  }
  summary: {
    incomeTotal: number
    expenseTotal: number
    balance: number
    count: number
  }
  accountBalances: AccountBalanceRecord[]
  totalAccountsBalance: number
}

export interface TitheRecord {
  id: string
  branchId: string
  personId: string
  transactionId: string
  monthRef: string
  amount: number
  person: {
    id: string
    fullName: string
    category: keyof typeof labels.tipoPessoa
  }
  date: string
  description: string
  notes: string | null
  isReconciled: boolean
  account: { id: string; name: string }
  category: { id: string; name: string }
  isLockedByReconciliation: boolean
}

export interface TithesListResponse {
  items: TitheRecord[]
  summary: {
    totalAmount: number
    count: number
    distinctContributors: number
  }
}

export interface NamedOfferingRecord {
  id: string
  branchId: string
  personId: string
  transactionId: string
  offeringName: string
  amount: number
  person: {
    id: string
    fullName: string
    category: keyof typeof labels.tipoPessoa
  }
  date: string
  description: string
  notes: string | null
  isReconciled: boolean
  account: { id: string; name: string }
  category: { id: string; name: string }
  isLockedByReconciliation: boolean
}

export interface NamedOfferingsListResponse {
  items: NamedOfferingRecord[]
  summary: {
    totalAmount: number
    count: number
    distinctContributors: number
  }
}

export type ContractDueStatus = 'INACTIVE' | 'OVERDUE' | 'DUE_SOON' | 'UPCOMING'

export interface RecurringContractRecord {
  id: string
  branchId: string
  description: string
  supplier: string | null
  amount: number
  type: TransactionTypeKey
  recurrence: RecurrencePeriodKey
  startDate: string
  endDate: string | null
  nextDueDate: string
  isActive: boolean
  notes: string | null
  createdAt: string
  launchedCount: number
  lastLaunchedAt: string | null
  daysUntilDue: number
  dueStatus: ContractDueStatus
}

export interface ContractsListResponse {
  items: RecurringContractRecord[]
  summary: {
    total: number
    activeCount: number
    overdueCount: number
    dueSoonCount: number
    activeExpenseTotal: number
    activeIncomeTotal: number
  }
}

export type OpeningBalanceSource =
  | 'MANUAL_OVERRIDE'
  | 'CURRENT_CLOSURE'
  | 'PREVIOUS_CLOSURE'
  | 'ACCOUNTS_CALCULATION'

export interface MonthlyReportRecord {
  id: string
  branchId: string
  monthRef: string
  openingBalance: number
  incomeTotal: number
  expenseTotal: number
  balance: number
  closingBalance: number
  closedAt: string | null
  notes: string | null
  createdAt: string
}

export interface CategoryBreakdownItem {
  categoryId: string
  categoryName: string
  total: number
  count: number
  percentage: number
}

export interface MinistryBreakdownItem {
  ministryId: string | null
  ministryName: string
  total: number
  count: number
  percentage: number
}

export interface ReportsOverviewResponse {
  monthRef: string
  selectedMonth: {
    monthRef: string
    incomeTotal: number
    expenseTotal: number
    balance: number
    openingBalance: number
    openingBalanceSource: OpeningBalanceSource
    openingBalanceSourceMonthRef: string | null
    calculatedOpeningBalance: number
    accountsInitialBalanceSum: number
    officialIncomeTotal: number
    officialExpenseTotal: number
    closingBalance: number
    transactionCount: number
    reconciledCount: number
    pendingReconciliationCount: number
    closure: MonthlyReportRecord | null
  }
  monthlySeries: Array<{
    monthRef: string
    label: string
    incomeTotal: number
    expenseTotal: number
    balance: number
  }>
  byCategory: {
    income: CategoryBreakdownItem[]
    expense: CategoryBreakdownItem[]
  }
  expensesByMinistry: MinistryBreakdownItem[]
  closedMonths: MonthlyReportRecord[]
}

export interface OfficialReportIncomeItem {
  id: string
  kind: 'SYNTHETIC' | 'ANALYTICAL'
  categoryName: string
  description: string | null
  date: string | null
  amount: number
}

export interface OfficialReportExpenseItem {
  id: string
  categoryName: string
  date: string
  description: string
  ministryCode: number | null
  ministryName: string | null
  amount: number
}

export interface OfficialReportMinistrySummaryItem {
  ministryId: string | null
  ministryCode: number | null
  ministryName: string
  total: number
}

export interface OfficialReportSignatureItem {
  label: string
  name: string
}

export interface OfficialMonthlyReportResponse {
  monthRef: string
  periodStart: string
  periodEnd: string
  header: {
    organizationName: string
    branchName: string
    iconUrl: string | null
    logoUrl: string | null
    logoDarkUrl: string | null
    branchLogoUrl: string | null
  }
  openingBalance: number
  openingBalanceSource: OpeningBalanceSource
  openingBalanceSourceMonthRef: string | null
  incomes: OfficialReportIncomeItem[]
  incomeTotal: number
  eventualExpenses: OfficialReportExpenseItem[]
  eventualExpensesTotal: number
  regularExpenses: OfficialReportExpenseItem[]
  regularExpensesTotal: number
  expensesByMinistry: OfficialReportMinistrySummaryItem[]
  totalExpenses: number
  closingBalance: number
  signatures: {
    row1: OfficialReportSignatureItem[]
    row2: OfficialReportSignatureItem[]
  }
}

export const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

export function formatCurrency(value: number) {
  return currencyFormatter.format(value)
}

export function formatIsoDateBr(isoDate: string | null | undefined) {
  if (!isoDate) return '-'
  const parts = isoDate.slice(0, 10).split('-')
  if (parts.length !== 3) return isoDate
  return `${parts[2]}/${parts[1]}/${parts[0]}`
}

export function formatMonthRefLabel(monthRef: string) {
  const match = monthRef.match(/^(\d{4})-(\d{2})$/)
  if (!match) return monthRef
  const date = new Date(Number(match[1]), Number(match[2]) - 1, 1)
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(date)
}

export function getCurrentMonthRef() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export function getCurrentIsoDate() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export function shiftMonthRef(monthRef: string, offset: number) {
  const match = monthRef.match(/^(\d{4})-(\d{2})$/)
  const base = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, 1)
    : new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  base.setMonth(base.getMonth() + offset)
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}`
}

export function getMonthDateRange(monthRef: string) {
  const match = monthRef.match(/^(\d{4})-(\d{2})$/)
  if (!match) return { dateFrom: '', dateTo: '' }
  const year = Number(match[1])
  const monthIndex = Number(match[2]) - 1
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
  return {
    dateFrom: `${match[1]}-${match[2]}-01`,
    dateTo: `${match[1]}-${match[2]}-${String(lastDay).padStart(2, '0')}`,
  }
}

export function getApiErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: string } | undefined
    return data?.message ?? 'Nao foi possivel concluir a operacao.'
  }
  return error instanceof Error ? error.message : 'Nao foi possivel concluir a operacao.'
}
