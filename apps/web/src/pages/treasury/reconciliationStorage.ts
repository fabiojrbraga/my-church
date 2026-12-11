import type { ReconciliationEntryItem } from './types'

const UNSAVED_DRAFTS_PREFIX = 'my_church_reconciliation_unsaved_v1'
const PREFS_PREFIX = 'my_church_reconciliation_prefs_v1'

export interface ReconciliationDraftState {
  unsavedRows: ReconciliationEntryItem[]
  editedByDbId: Record<string, ReconciliationEntryItem>
  hiddenDbIds: string[]
  unsavedSplitBackupByGroup: Record<string, ReconciliationEntryItem>
}

export interface ReconciliationPrefs {
  accountId?: string
  monthFilter?: string
  showSaved?: boolean
  showCommitted?: boolean
}

export function getDraftStorageKey(branchId: string, accountId: string) {
  return `${UNSAVED_DRAFTS_PREFIX}:${branchId}:${accountId}`
}

function getPrefsStorageKey(branchId: string) {
  return `${PREFS_PREFIX}:${branchId}`
}

function isBlankValue(value: unknown) {
  return value === null || value === undefined || String(value).trim() === ''
}

export function isCompletelyBlankRow(row: Partial<ReconciliationEntryItem>) {
  return (
    isBlankValue(row.description) &&
    isBlankValue(row.amount) &&
    isBlankValue(row.categoryId) &&
    isBlankValue(row.personId) &&
    isBlankValue(row.ministryId) &&
    isBlankValue(row.statementDescription) &&
    isBlankValue(row.statementDirection) &&
    isBlankValue(row.statementFitId) &&
    isBlankValue(row.notes)
  )
}

export function normalizeRowForStorage(
  row: Partial<ReconciliationEntryItem>,
  branchId: string,
  accountId: string,
): ReconciliationEntryItem {
  const rawAmount = row.amount
  const amount =
    rawAmount === '' || rawAmount === null || rawAmount === undefined
      ? ''
      : Number(rawAmount)

  return {
    clientRowId:
      typeof row.clientRowId === 'string' && row.clientRowId
        ? row.clientRowId
        : row.id
          ? `db-${row.id}`
          : `draft-${crypto.randomUUID()}`,
    id: typeof row.id === 'string' && row.id ? row.id : null,
    branchId: typeof row.branchId === 'string' && row.branchId ? row.branchId : branchId,
    accountId: typeof row.accountId === 'string' && row.accountId ? row.accountId : accountId,
    date: typeof row.date === 'string' && row.date ? row.date : new Date().toISOString().slice(0, 10),
    description: typeof row.description === 'string' ? row.description : '',
    amount: typeof amount === 'number' && Number.isFinite(amount) ? amount : '',
    categoryId: typeof row.categoryId === 'string' ? row.categoryId : '',
    personId: typeof row.personId === 'string' ? row.personId : '',
    ministryId: typeof row.ministryId === 'string' ? row.ministryId : '',
    notes: typeof row.notes === 'string' ? row.notes : '',
    statementDescription:
      typeof row.statementDescription === 'string' ? row.statementDescription : '',
    statementDirection:
      row.statementDirection === 'INCOME' || row.statementDirection === 'EXPENSE'
        ? row.statementDirection
        : '',
    statementFitId: typeof row.statementFitId === 'string' ? row.statementFitId : '',
    splitGroupId: typeof row.splitGroupId === 'string' && row.splitGroupId ? row.splitGroupId : null,
    originalFitId:
      typeof row.originalFitId === 'string' && row.originalFitId ? row.originalFitId : null,
    originalAmount:
      typeof row.originalAmount === 'number' && Number.isFinite(row.originalAmount)
        ? row.originalAmount
        : null,
    splitVersion:
      typeof row.splitVersion === 'number' && Number.isInteger(row.splitVersion)
        ? row.splitVersion
        : 0,
    status: row.status === 'READY' ? 'READY' : 'DRAFT',
    isSaved: false,
    isDirty: true,
    committedAt: null,
    committedTransactionId: null,
  }
}

export function loadReconciliationDrafts(
  branchId: string,
  accountId: string,
): ReconciliationDraftState {
  const empty: ReconciliationDraftState = {
    unsavedRows: [],
    editedByDbId: {},
    hiddenDbIds: [],
    unsavedSplitBackupByGroup: {},
  }

  if (typeof window === 'undefined' || !branchId || !accountId) {
    return empty
  }

  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(branchId, accountId))
    if (!raw) return empty

    const parsed = JSON.parse(raw) as Partial<ReconciliationDraftState> | null
    if (!parsed || typeof parsed !== 'object') return empty

    const unsavedRows = Array.isArray(parsed.unsavedRows)
      ? parsed.unsavedRows
          .filter((r) => r && typeof r === 'object')
          .map((r) => normalizeRowForStorage(r, branchId, accountId))
          .filter((r) => !isCompletelyBlankRow(r))
      : []

    const editedByDbId: Record<string, ReconciliationEntryItem> = {}
    if (parsed.editedByDbId && typeof parsed.editedByDbId === 'object') {
      for (const [id, row] of Object.entries(parsed.editedByDbId)) {
        if (id && row && typeof row === 'object') {
          editedByDbId[id] = normalizeRowForStorage({ ...row, id }, branchId, accountId)
        }
      }
    }

    const hiddenDbIds = Array.isArray(parsed.hiddenDbIds)
      ? parsed.hiddenDbIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : []

    const unsavedSplitBackupByGroup: Record<string, ReconciliationEntryItem> = {}
    if (
      parsed.unsavedSplitBackupByGroup &&
      typeof parsed.unsavedSplitBackupByGroup === 'object'
    ) {
      for (const [groupId, row] of Object.entries(parsed.unsavedSplitBackupByGroup)) {
        if (groupId && row && typeof row === 'object') {
          unsavedSplitBackupByGroup[groupId] = normalizeRowForStorage(row, branchId, accountId)
        }
      }
    }

    return {
      unsavedRows,
      editedByDbId,
      hiddenDbIds,
      unsavedSplitBackupByGroup,
    }
  } catch (error) {
    console.warn('Falha ao carregar rascunhos da conciliacao do localStorage.', error)
    return empty
  }
}

export function persistReconciliationDrafts(
  branchId: string,
  accountId: string,
  state: ReconciliationDraftState,
) {
  if (typeof window === 'undefined' || !branchId || !accountId) return

  const key = getDraftStorageKey(branchId, accountId)

  try {
    const cleanUnsavedRows = state.unsavedRows
      .filter((r) => !isCompletelyBlankRow(r))
      .map((r) => normalizeRowForStorage(r, branchId, accountId))

    const cleanEditedByDbId: Record<string, ReconciliationEntryItem> = {}
    for (const [id, row] of Object.entries(state.editedByDbId)) {
      if (row.status !== 'COMMITTED') {
        cleanEditedByDbId[id] = normalizeRowForStorage({ ...row, id }, branchId, accountId)
      }
    }

    const cleanBackups: Record<string, ReconciliationEntryItem> = {}
    for (const [groupId, row] of Object.entries(state.unsavedSplitBackupByGroup)) {
      cleanBackups[groupId] = normalizeRowForStorage(row, branchId, accountId)
    }

    const hasData =
      cleanUnsavedRows.length > 0 ||
      Object.keys(cleanEditedByDbId).length > 0 ||
      state.hiddenDbIds.length > 0 ||
      Object.keys(cleanBackups).length > 0

    if (!hasData) {
      window.localStorage.removeItem(key)
      return
    }

    window.localStorage.setItem(
      key,
      JSON.stringify({
        unsavedRows: cleanUnsavedRows,
        editedByDbId: cleanEditedByDbId,
        hiddenDbIds: state.hiddenDbIds,
        unsavedSplitBackupByGroup: cleanBackups,
      } satisfies ReconciliationDraftState),
    )
  } catch (error) {
    console.warn('Falha ao persistir rascunhos da conciliacao no localStorage.', error)
  }
}

export function clearReconciliationDrafts(branchId: string, accountId: string) {
  if (typeof window === 'undefined' || !branchId || !accountId) return
  try {
    window.localStorage.removeItem(getDraftStorageKey(branchId, accountId))
  } catch (error) {
    console.warn('Falha ao limpar rascunhos da conciliacao do localStorage.', error)
  }
}

export function loadReconciliationPrefs(branchId: string): ReconciliationPrefs {
  if (typeof window === 'undefined' || !branchId) return {}

  try {
    const raw = window.localStorage.getItem(getPrefsStorageKey(branchId))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as ReconciliationPrefs | null
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch (error) {
    console.warn('Falha ao carregar preferencias da conciliacao do localStorage.', error)
    return {}
  }
}

export function persistReconciliationPrefs(branchId: string, prefs: ReconciliationPrefs) {
  if (typeof window === 'undefined' || !branchId) return

  try {
    window.localStorage.setItem(getPrefsStorageKey(branchId), JSON.stringify(prefs))
  } catch (error) {
    console.warn('Falha ao persistir preferencias da conciliacao no localStorage.', error)
  }
}
