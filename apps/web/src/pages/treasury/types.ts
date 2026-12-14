import type { labels } from '@my-church/shared'

export type TransactionTypeKey = 'INCOME' | 'EXPENSE'
export type ExpenseReportGroupKey = 'EVENTUAL' | 'REGULAR'
export type ReconciliationEntryStatusKey = keyof typeof labels.statusLancamentoConciliacao

export interface BranchOption {
  id: string
  name: string
  type: keyof typeof labels.tipoFilial
  isActive: boolean
}

export interface FinancialAccountRecord {
  id: string
  branchId: string
  name: string
  bank: string | null
  agency: string | null
  accountNumber: string | null
  initialBalance: number
  isActive: boolean
  createdAt: string
  counts?: {
    transactions: number
    reconciliations: number
    reconciliationEntries: number
    reconciliationFiles: number
    total: number
  }
  canDelete?: boolean
}

export interface TransactionCategoryRecord {
  id: string
  branchId: string
  name: string
  type: TransactionTypeKey
  expenseGroup?: ExpenseReportGroupKey
  showInOfficialReport?: boolean
  isAnalyticalInReport?: boolean
  parentId: string | null
  counts?: {
    transactions: number
    reconciliationEntries: number
    children: number
    total: number
  }
  canDelete?: boolean
}

export interface TreasuryAiStatus {
  enabled: boolean
  model: string | null
  message: string
  limits: {
    maxRowsPerRequest: number
    maxExamplesPerRow: number
  }
}

export interface TreasuryLookupsResponse {
  branches: BranchOption[]
  accounts: Array<{
    id: string
    branchId: string
    name: string
    bank: string | null
    agency: string | null
    accountNumber: string | null
  }>
  categories: Array<{
    id: string
    branchId: string
    name: string
    type: TransactionTypeKey
    expenseGroup?: ExpenseReportGroupKey
    showInOfficialReport?: boolean
    isAnalyticalInReport?: boolean
    parentId: string | null
  }>
  members: Array<{
    id: string
    fullName: string
    category: keyof typeof labels.tipoPessoa
  }>
  ministries: Array<{
    id: string
    code?: number | null
    name: string
  }>
  config: {
    ofxDescriptionsToIgnore: string[]
    ai: TreasuryAiStatus
  }
  canManageAllBranches: boolean
  currentBranchId: string
  activeBranchId: string
}

export interface ReconciliationEntryItem {
  clientRowId: string
  id: string | null
  branchId: string
  accountId: string
  date: string
  description: string
  amount: number | ''
  categoryId: string
  personId: string
  ministryId: string
  notes: string
  statementDescription: string
  statementDirection: TransactionTypeKey | ''
  statementFitId: string
  splitGroupId: string | null
  originalFitId: string | null
  originalAmount: number | null
  splitVersion: number
  status: ReconciliationEntryStatusKey
  isSaved: boolean
  isDirty: boolean
  committedAt: string | null
  committedTransactionId: string | null
}

export interface ApiReconciliationEntry {
  id: string
  branchId: string
  accountId: string
  personId: string | null
  categoryId: string | null
  ministryId: string | null
  description: string
  amount: number
  date: string
  notes: string | null
  statementDescription: string | null
  statementDirection: TransactionTypeKey | null
  statementFitId: string | null
  splitGroupId: string | null
  originalFitId: string | null
  originalAmount: number | null
  splitVersion: number
  status: ReconciliationEntryStatusKey
  committedAt: string | null
  committedTransactionId: string | null
}

export interface ReconciliationEntriesSummary {
  total: number
  draftCount: number
  readyCount: number
  committedCount: number
  incomeTotal: number
  expenseTotal: number
  netTotal: number
}

export interface AiSuggestionItem {
  clientRowId: string
  suggestedFields: {
    description: string | null
    categoryId: string | null
    ministryId: string | null
  }
  confidence: number
  reason: string
  warnings: string[]
  supportingExamples: Array<{
    id: string
    statementDescription: string
    description: string
    categoryId: string
    ministryId: string | null
    similarity: number
  }>
}
