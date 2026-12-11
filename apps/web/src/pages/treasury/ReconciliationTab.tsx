import { useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { labels } from '@my-church/shared'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileUp,
  Plus,
  RefreshCcw,
  Save,
  Search,
  Sparkles,
  Split,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { parseOfxTransactions, readOfxFileWithEncodingFallback } from './ofxParser'
import { exportReconciliationCsv } from './reconciliationExport'
import {
  clearReconciliationDrafts,
  getDraftStorageKey,
  loadReconciliationDrafts,
  loadReconciliationPrefs,
  persistReconciliationDrafts,
  persistReconciliationPrefs,
} from './reconciliationStorage'
import type {
  AiSuggestionItem,
  ApiReconciliationEntry,
  ReconciliationEntriesSummary,
  ReconciliationEntryItem,
  TransactionTypeKey,
  TreasuryLookupsResponse,
} from './types'

interface ReconciliationTabProps {
  branchId: string
  lookups: TreasuryLookupsResponse | undefined
  onBranchChange: (branchId: string) => void
  onGoToConfig: () => void
}

type FeedbackMessage = { type: 'success' | 'error' | 'info'; message: string }

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

function formatMonthValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function getMonthRange(monthValue: string) {
  const match = monthValue.match(/^(\d{4})-(\d{2})$/)
  if (!match) return { dateFrom: '', dateTo: '' }
  const year = Number(match[1])
  const monthIndex = Number(match[2]) - 1
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
  const prefix = `${match[1]}-${match[2]}`
  return {
    dateFrom: `${prefix}-01`,
    dateTo: `${prefix}-${String(lastDay).padStart(2, '0')}`,
  }
}

function shiftMonth(monthValue: string, offset: number) {
  const match = monthValue.match(/^(\d{4})-(\d{2})$/)
  const base = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, 1)
    : new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  base.setMonth(base.getMonth() + offset)
  return formatMonthValue(base)
}

function mapApiEntryToItem(entry: ApiReconciliationEntry): ReconciliationEntryItem {
  return {
    clientRowId: `db-${entry.id}`,
    id: entry.id,
    branchId: entry.branchId,
    accountId: entry.accountId,
    date: entry.date,
    description: entry.description,
    amount: entry.amount,
    categoryId: entry.categoryId ?? '',
    personId: entry.personId ?? '',
    ministryId: entry.ministryId ?? '',
    notes: entry.notes ?? '',
    statementDescription: entry.statementDescription ?? '',
    statementDirection: entry.statementDirection ?? '',
    statementFitId: entry.statementFitId ?? '',
    splitGroupId: entry.splitGroupId,
    originalFitId: entry.originalFitId,
    originalAmount: entry.originalAmount,
    splitVersion: entry.splitVersion,
    status: entry.status,
    isSaved: true,
    isDirty: false,
    committedAt: entry.committedAt,
    committedTransactionId: entry.committedTransactionId,
  }
}

function getErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message ?? 'Nao foi possivel concluir a operacao.'
  }
  return error instanceof Error ? error.message : 'Nao foi possivel concluir a operacao.'
}

export function ReconciliationTab({
  branchId,
  lookups,
  onBranchChange,
  onGoToConfig,
}: ReconciliationTabProps) {
  const queryClient = useQueryClient()
  const ofxInputRef = useRef<HTMLInputElement | null>(null)
  const hydratedStorageKeyRef = useRef<string | null>(null)
  const hydratedPrefsBranchRef = useRef<string | null>(null)

  const [accountId, setAccountId] = useState('')
  const [monthFilter, setMonthFilter] = useState(() => formatMonthValue(new Date()))
  const [showCommitted, setShowCommitted] = useState(true)
  const [showSaved, setShowSaved] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

  const [unsavedRows, setUnsavedRows] = useState<ReconciliationEntryItem[]>([])
  const [editedByDbId, setEditedByDbId] = useState<Record<string, ReconciliationEntryItem>>({})
  const [hiddenDbIds, setHiddenDbIds] = useState<Set<string>>(new Set())
  const [unsavedSplitBackupByGroup, setUnsavedSplitBackupByGroup] = useState<
    Record<string, ReconciliationEntryItem>
  >({})
  const [selectedClientIds, setSelectedClientIds] = useState<Set<string>>(new Set())

  // Split modal state
  const [splitTargetRow, setSplitTargetRow] = useState<ReconciliationEntryItem | null>(null)
  const [splitCountInput, setSplitCountInput] = useState('2')

  // Commit confirm modal state
  const [showCommitModal, setShowCommitModal] = useState(false)

  // AI suggestion panel state
  const [showAiPanel, setShowAiPanel] = useState(false)
  const [aiScope, setAiScope] = useState<'pending' | 'selected'>('pending')
  const [aiOverwrite, setAiOverwrite] = useState(false)
  const [aiPrompt, setAiPrompt] = useState('')
  const [aiSuggestions, setAiSuggestions] = useState<AiSuggestionItem[]>([])

  const accounts = lookups?.accounts ?? []
  const categories = lookups?.categories ?? []
  const members = lookups?.members ?? []
  const ministries = lookups?.ministries ?? []
  const aiStatus = lookups?.config.ai

  useEffect(() => {
    if (!branchId) return
    if (hydratedPrefsBranchRef.current !== branchId) {
      const prefs = loadReconciliationPrefs(branchId)
      if (typeof prefs.monthFilter === 'string') setMonthFilter(prefs.monthFilter)
      if (typeof prefs.showSaved === 'boolean') setShowSaved(prefs.showSaved)
      if (typeof prefs.showCommitted === 'boolean') setShowCommitted(prefs.showCommitted)

      if (prefs.accountId && accounts.some((a) => a.id === prefs.accountId)) {
        setAccountId(prefs.accountId)
      } else if (accounts.length > 0) {
        setAccountId(accounts[0].id)
      } else {
        setAccountId('')
      }

      if (accounts.length > 0 || lookups) {
        hydratedPrefsBranchRef.current = branchId
      }
      return
    }

    if (accounts.length === 0) {
      setAccountId('')
      return
    }

    if (!accountId || !accounts.some((a) => a.id === accountId)) {
      setAccountId(accounts[0].id)
    }
  }, [branchId, accounts, accountId, lookups])

  useEffect(() => {
    if (!branchId || hydratedPrefsBranchRef.current !== branchId) return
    persistReconciliationPrefs(branchId, {
      accountId: accountId || undefined,
      monthFilter,
      showSaved,
      showCommitted,
    })
  }, [branchId, accountId, monthFilter, showSaved, showCommitted])

  // Hydrate unsaved drafts from localStorage when switching branch/account
  useEffect(() => {
    if (!branchId || !accountId) {
      hydratedStorageKeyRef.current = null
      setUnsavedRows([])
      setEditedByDbId({})
      setHiddenDbIds(new Set())
      setUnsavedSplitBackupByGroup({})
      setSelectedClientIds(new Set())
      setAiSuggestions([])
      return
    }

    const storageKey = getDraftStorageKey(branchId, accountId)
    const drafts = loadReconciliationDrafts(branchId, accountId)

    setUnsavedRows(drafts.unsavedRows)
    setEditedByDbId(drafts.editedByDbId)
    setHiddenDbIds(new Set(drafts.hiddenDbIds))
    setUnsavedSplitBackupByGroup(drafts.unsavedSplitBackupByGroup)
    setSelectedClientIds(new Set())
    setAiSuggestions([])
    hydratedStorageKeyRef.current = storageKey

    const restoredCount =
      drafts.unsavedRows.length + Object.keys(drafts.editedByDbId).length
    if (restoredCount > 0) {
      setFeedback({
        type: 'info',
        message: `${restoredCount} linha(s) local(is) nao salva(s) restaurada(s).`,
      })
    }
  }, [branchId, accountId])

  // Persist unsaved drafts to localStorage whenever draft state changes
  useEffect(() => {
    if (!branchId || !accountId) return
    const currentKey = getDraftStorageKey(branchId, accountId)
    if (hydratedStorageKeyRef.current !== currentKey) return

    persistReconciliationDrafts(branchId, accountId, {
      unsavedRows,
      editedByDbId,
      hiddenDbIds: [...hiddenDbIds],
      unsavedSplitBackupByGroup,
    })
  }, [
    branchId,
    accountId,
    unsavedRows,
    editedByDbId,
    hiddenDbIds,
    unsavedSplitBackupByGroup,
  ])

  const { dateFrom, dateTo } = useMemo(() => getMonthRange(monthFilter), [monthFilter])

  const entriesQuery = useQuery({
    queryKey: ['treasury-reconciliation-entries', branchId, accountId, dateFrom, dateTo, showCommitted],
    enabled: Boolean(branchId && accountId),
    queryFn: () =>
      api
        .get<{ items: ApiReconciliationEntry[]; summary: ReconciliationEntriesSummary }>(
          '/treasury/reconciliation/entries',
          {
            params: {
              branchId,
              accountId,
              dateFrom: dateFrom || undefined,
              dateTo: dateTo || undefined,
              includeCommitted: String(showCommitted),
            },
          },
        )
        .then((r) => r.data),
  })

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])

  // Prune local overrides for DB rows that are already COMMITTED on the server
  useEffect(() => {
    const dbItems = entriesQuery.data?.items
    if (!dbItems) return
    const committedIds = new Set(
      dbItems.filter((item) => item.status === 'COMMITTED').map((item) => item.id),
    )
    if (committedIds.size === 0) return

    setEditedByDbId((prev) => {
      const hasStale = Object.keys(prev).some((id) => committedIds.has(id))
      if (!hasStale) return prev
      const next = { ...prev }
      committedIds.forEach((id) => delete next[id])
      return next
    })

    setHiddenDbIds((prev) => {
      const hasStale = [...prev].some((id) => committedIds.has(id))
      if (!hasStale) return prev
      const next = new Set(prev)
      committedIds.forEach((id) => next.delete(id))
      return next
    })
  }, [entriesQuery.data?.items])

  const allRows = useMemo(() => {
    const dbItems = (entriesQuery.data?.items ?? [])
      .filter((item) => !hiddenDbIds.has(item.id))
      .map((item) => editedByDbId[item.id] ?? mapApiEntryToItem(item))

    return [...unsavedRows, ...dbItems]
  }, [entriesQuery.data?.items, hiddenDbIds, editedByDbId, unsavedRows])

  const visibleRows = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()

    return allRows.filter((row) => {
      if (!showSaved && row.isSaved && row.status !== 'COMMITTED') return false
      if (!showCommitted && row.status === 'COMMITTED') return false
      if (!term) return true

      return [row.description, row.statementDescription, row.statementFitId]
        .filter(Boolean)
        .some((v) => v.toLowerCase().includes(term))
    })
  }, [allRows, showSaved, showCommitted, searchTerm])

  const periodTotals = useMemo(() => {
    let income = 0
    let expense = 0
    let pending = 0
    let committed = 0

    for (const row of visibleRows) {
      const cat = row.categoryId ? categoryMap.get(row.categoryId) : undefined
      const dir = row.statementDirection || cat?.type || 'INCOME'
      const val = Number(row.amount || 0)
      if (dir === 'EXPENSE') expense += val
      else income += val

      if (row.status === 'COMMITTED') committed++
      else pending++
    }

    return {
      income,
      expense,
      net: income - expense,
      pending,
      committed,
    }
  }, [visibleRows, categoryMap])

  const splitIndexMap = useMemo(() => {
    const groups = new Map<string, ReconciliationEntryItem[]>()
    for (const row of allRows) {
      if (!row.splitGroupId) continue
      const list = groups.get(row.splitGroupId) ?? []
      list.push(row)
      groups.set(row.splitGroupId, list)
    }

    const indexMap = new Map<string, { index: number; total: number }>()
    for (const groupRows of groups.values()) {
      groupRows.forEach((row, idx) => {
        indexMap.set(row.clientRowId, { index: idx + 1, total: groupRows.length })
      })
    }
    return indexMap
  }, [allRows])

  function updateRowField(
    row: ReconciliationEntryItem,
    patch: Partial<ReconciliationEntryItem>,
  ) {
    if (row.status === 'COMMITTED') return

    const updated: ReconciliationEntryItem = {
      ...row,
      ...patch,
      isDirty: true,
    }

    if (row.id) {
      setEditedByDbId((prev) => ({ ...prev, [row.id!]: updated }))
    } else {
      setUnsavedRows((prev) =>
        prev.map((item) => (item.clientRowId === row.clientRowId ? updated : item)),
      )
    }
  }

  function validateRowClientSide(row: ReconciliationEntryItem): string | null {
    if (!row.date) return 'Informe a data do lancamento.'
    if (!row.description.trim()) return 'Informe a descricao do lancamento.'
    if (row.amount === '' || Number(row.amount) <= 0) return 'Informe um valor maior que zero.'
    if (!row.categoryId) return 'Selecione a categoria/operacao.'

    const category = categoryMap.get(row.categoryId)
    const effectiveDir = row.statementDirection || category?.type
    if (effectiveDir === 'EXPENSE' && !row.ministryId) {
      return 'Selecione o ministerio (obrigatorio para lancamentos de debito/saida).'
    }

    return null
  }

  function invalidateEntries() {
    queryClient.invalidateQueries({ queryKey: ['treasury-reconciliation-entries'] })
  }

  const saveRowMutation = useMutation({
    mutationFn: async (row: ReconciliationEntryItem) => {
      const errorMsg = validateRowClientSide(row)
      if (errorMsg) throw new Error(errorMsg)

      const response = await api.put<{ item: ApiReconciliationEntry }>(
        '/treasury/reconciliation/entries/row',
        {
          row: {
            id: row.id,
            branchId,
            accountId,
            date: row.date,
            description: row.description.trim(),
            amount: Number(row.amount),
            categoryId: row.categoryId,
            personId: row.personId || null,
            ministryId: row.ministryId || null,
            notes: row.notes || null,
            statementDescription: row.statementDescription || null,
            statementDirection: row.statementDirection || null,
            statementFitId: row.statementFitId || null,
            splitGroupId: null,
            originalFitId: row.originalFitId,
            originalAmount: row.originalAmount,
            splitVersion: row.splitVersion,
          },
        },
      )

      return { saved: response.data.item, originalRow: row }
    },
    onSuccess: ({ originalRow }) => {
      if (originalRow.id) {
        setEditedByDbId((prev) => {
          const next = { ...prev }
          delete next[originalRow.id!]
          return next
        })
      } else {
        setUnsavedRows((prev) => prev.filter((item) => item.clientRowId !== originalRow.clientRowId))
      }
      setSelectedClientIds((prev) => {
        const next = new Set(prev)
        next.delete(originalRow.clientRowId)
        return next
      })
      invalidateEntries()
      setFeedback({ type: 'success', message: 'Lancamento salvo na grade de conciliacao.' })
    },
    onError: (err) => setFeedback({ type: 'error', message: getErrorMessage(err) }),
  })

  const saveSplitGroupMutation = useMutation({
    mutationFn: async (splitGroupId: string) => {
      const groupRows = allRows.filter((r) => r.splitGroupId === splitGroupId)
      if (groupRows.length < 2) {
        throw new Error('O rateio precisa ter ao menos 2 parcelas.')
      }

      for (let i = 0; i < groupRows.length; i++) {
        const err = validateRowClientSide(groupRows[i])
        if (err) throw new Error(`Parcela ${i + 1}: ${err}`)
      }

      const originalAmountCents = Math.round(Number(groupRows[0].originalAmount ?? 0) * 100)
      const sumCents = groupRows.reduce((acc, r) => acc + Math.round(Number(r.amount || 0) * 100), 0)
      if (sumCents !== originalAmountCents) {
        throw new Error(
          `A soma das parcelas (${(sumCents / 100).toFixed(2)}) deve ser igual ao valor original (${(originalAmountCents / 100).toFixed(2)}).`,
        )
      }

      const response = await api.put<{ items: ApiReconciliationEntry[] }>(
        '/treasury/reconciliation/entries/split',
        {
          branchId,
          accountId,
          rows: groupRows.map((r) => ({
            id: r.id,
            branchId,
            accountId,
            date: r.date,
            description: r.description.trim(),
            amount: Number(r.amount),
            categoryId: r.categoryId,
            personId: r.personId || null,
            ministryId: r.ministryId || null,
            notes: r.notes || null,
            statementDescription: r.statementDescription || null,
            statementDirection: r.statementDirection || null,
            statementFitId: r.statementFitId || null,
            splitGroupId: r.splitGroupId,
            originalFitId: r.originalFitId,
            originalAmount: r.originalAmount,
            splitVersion: r.splitVersion,
          })),
        },
      )

      return { splitGroupId, groupRows, items: response.data.items }
    },
    onSuccess: ({ splitGroupId, groupRows }) => {
      const groupClientIds = new Set(groupRows.map((r) => r.clientRowId))
      const groupDbIds = new Set(groupRows.map((r) => r.id).filter(Boolean) as string[])

      setUnsavedRows((prev) => prev.filter((r) => r.splitGroupId !== splitGroupId))
      setEditedByDbId((prev) => {
        const next = { ...prev }
        groupDbIds.forEach((id) => delete next[id])
        return next
      })
      setHiddenDbIds((prev) => {
        const next = new Set(prev)
        const backup = unsavedSplitBackupByGroup[splitGroupId]
        if (backup?.id) next.delete(backup.id)
        return next
      })
      setUnsavedSplitBackupByGroup((prev) => {
        const next = { ...prev }
        delete next[splitGroupId]
        return next
      })
      setSelectedClientIds((prev) => {
        const next = new Set(prev)
        groupClientIds.forEach((id) => next.delete(id))
        return next
      })

      invalidateEntries()
      setFeedback({ type: 'success', message: 'Rateio salvo com sucesso.' })
    },
    onError: (err) => setFeedback({ type: 'error', message: getErrorMessage(err) }),
  })

  const deleteMutation = useMutation({
    mutationFn: async (selectedRows: ReconciliationEntryItem[]) => {
      const committed = selectedRows.filter((r) => r.status === 'COMMITTED')
      if (committed.length > 0) {
        throw new Error('Lancamentos ja efetivados nao podem ser excluidos.')
      }

      // Handle unsaved split groups first (restore original row)
      const unsavedSplitGroups = new Set(
        selectedRows.filter((r) => !r.id && r.splitGroupId).map((r) => r.splitGroupId!),
      )

      // Handle saved split groups
      const savedSplitGroups = [
        ...new Set(
          selectedRows.filter((r) => r.id && r.splitGroupId).map((r) => r.splitGroupId!),
        ),
      ]

      for (const groupId of savedSplitGroups) {
        const groupRows = allRows.filter((r) => r.splitGroupId === groupId && r.id)
        const selectedInGroup = selectedRows.filter((r) => r.splitGroupId === groupId)
        if (selectedInGroup.length !== groupRows.length) {
          throw new Error('Selecione todas as parcelas do rateio para excluir.')
        }
        await api.delete('/treasury/reconciliation/entries/split', {
          data: {
            branchId,
            accountId,
            splitGroupId: groupId,
            ids: groupRows.map((r) => r.id!),
            splitVersion: groupRows[0].splitVersion,
          },
        })
      }

      const savedNormalIds = selectedRows
        .filter((r) => r.id && !r.splitGroupId)
        .map((r) => r.id!)

      if (savedNormalIds.length > 0) {
        await api.delete('/treasury/reconciliation/entries', {
          data: {
            branchId,
            accountId,
            selectedIds: savedNormalIds,
          },
        })
      }

      return { selectedRows, unsavedSplitGroups, savedNormalIds, savedSplitGroups }
    },
    onSuccess: ({ selectedRows, unsavedSplitGroups }) => {
      const selectedSet = new Set(selectedRows.map((r) => r.clientRowId))

      // Restore backups for deleted unsaved split groups
      const restoredRows: ReconciliationEntryItem[] = []
      const unhideIds: string[] = []
      for (const groupId of unsavedSplitGroups) {
        const backup = unsavedSplitBackupByGroup[groupId]
        if (backup) {
          if (backup.id) unhideIds.push(backup.id)
          else restoredRows.push(backup)
        }
      }

      if (unhideIds.length > 0) {
        setHiddenDbIds((prev) => {
          const next = new Set(prev)
          unhideIds.forEach((id) => next.delete(id))
          return next
        })
      }

      setUnsavedRows((prev) => [
        ...restoredRows,
        ...prev.filter(
          (r) => !selectedSet.has(r.clientRowId) && !unsavedSplitGroups.has(r.splitGroupId ?? ''),
        ),
      ])

      if (unsavedSplitGroups.size > 0) {
        setUnsavedSplitBackupByGroup((prev) => {
          const next = { ...prev }
          unsavedSplitGroups.forEach((g) => delete next[g])
          return next
        })
      }

      setSelectedClientIds(new Set())
      invalidateEntries()
      setFeedback({ type: 'success', message: 'Registro(s) selecionado(s) excluido(s).' })
    },
    onError: (err) => setFeedback({ type: 'error', message: getErrorMessage(err) }),
  })

  const commitMutation = useMutation({
    mutationFn: async (selectedIds: string[]) => {
      const response = await api.post<{ committedCount: number; transactionIds: string[] }>(
        '/treasury/reconciliation/commit',
        {
          branchId,
          accountId,
          selectedIds,
        },
      )
      return response.data
    },
    onSuccess: (data) => {
      setShowCommitModal(false)
      setSelectedClientIds(new Set())
      invalidateEntries()
      setFeedback({
        type: 'success',
        message: `${data.committedCount} lancamento(s) efetivado(s) na tesouraria (transactions) e mantido(s) como Efetivado na conciliacao.`,
      })
    },
    onError: (err) => {
      setShowCommitModal(false)
      setFeedback({ type: 'error', message: getErrorMessage(err) })
    },
  })

  const aiSuggestMutation = useMutation({
    mutationFn: async (rowsToAnalyze: ReconciliationEntryItem[]) => {
      const response = await api.post<{
        suggestions: AiSuggestionItem[]
        globalWarnings: string[]
      }>('/treasury/reconciliation/ai/suggest', {
        branchId,
        prompt: aiPrompt || undefined,
        overwrite: aiOverwrite,
        rows: rowsToAnalyze.map((r) => ({
          clientRowId: r.clientRowId,
          id: r.id,
          description: r.description,
          amount: Number(r.amount || 0),
          date: r.date,
          categoryId: r.categoryId || null,
          ministryId: r.ministryId || null,
          statementDescription: r.statementDescription,
          statementDirection: r.statementDirection || null,
          statementFitId: r.statementFitId || null,
        })),
      })
      return response.data
    },
    onSuccess: (data) => {
      setAiSuggestions(data.suggestions)
      setFeedback({
        type: 'info',
        message: `${data.suggestions.length} sugestao(oes) gerada(s) pela IA. Revise antes de aplicar.`,
      })
    },
    onError: (err) => setFeedback({ type: 'error', message: getErrorMessage(err) }),
  })

  async function handleOfxFileSelected(file: File | undefined) {
    if (!file || !accountId) return
    setFeedback(null)

    try {
      const text = await readOfxFileWithEncodingFallback(file)
      const existingFitIds = new Set<string>()
      allRows.forEach((r) => {
        if (r.statementFitId) existingFitIds.add(r.statementFitId)
        if (r.originalFitId) existingFitIds.add(r.originalFitId)
      })

      const parsed = parseOfxTransactions({
        ofxText: text,
        branchId,
        accountId,
        existingFitIds,
        ignoredDescriptions: lookups?.config.ofxDescriptionsToIgnore ?? [],
      })

      if (parsed.rows.length > 0) {
        setUnsavedRows((prev) => [...parsed.rows, ...prev])
      }

      setFeedback({
        type: parsed.rows.length > 0 ? 'success' : 'info',
        message:
          parsed.rows.length > 0
            ? `${parsed.rows.length} lancamento(s) importado(s) do OFX. Ignorados: ${parsed.skippedImportedCount} duplicado(s) e ${parsed.skippedIgnoredCount} por descricao configurada.`
            : `Nenhum lancamento novo no OFX (${parsed.skippedImportedCount} duplicado(s), ${parsed.skippedIgnoredCount} ignorado(s)).`,
      })
    } catch (error) {
      setFeedback({ type: 'error', message: getErrorMessage(error) })
    } finally {
      if (ofxInputRef.current) ofxInputRef.current.value = ''
    }
  }

  function handleAddManualRow() {
    if (!accountId) return
    setFeedback(null)
    const defaultDate =
      dateFrom && monthFilter === formatMonthValue(new Date())
        ? new Date().toISOString().slice(0, 10)
        : dateFrom || new Date().toISOString().slice(0, 10)

    const newRow: ReconciliationEntryItem = {
      clientRowId: `manual-${crypto.randomUUID()}`,
      id: null,
      branchId,
      accountId,
      date: defaultDate,
      description: '',
      amount: '',
      categoryId: '',
      personId: '',
      ministryId: '',
      notes: '',
      statementDescription: '',
      statementDirection: '',
      statementFitId: '',
      splitGroupId: null,
      originalFitId: null,
      originalAmount: null,
      splitVersion: 0,
      status: 'DRAFT',
      isSaved: false,
      isDirty: true,
      committedAt: null,
      committedTransactionId: null,
    }
    setUnsavedRows((prev) => [newRow, ...prev])
  }

  function handleOpenSplitModal() {
    const selected = visibleRows.filter((r) => selectedClientIds.has(r.clientRowId))
    if (selected.length !== 1) {
      setFeedback({ type: 'error', message: 'Selecione exatamente 1 linha para ratear.' })
      return
    }
    const target = selected[0]
    if (target.status === 'COMMITTED') {
      setFeedback({ type: 'error', message: 'Nao e possivel ratear um lancamento ja efetivado.' })
      return
    }
    if (target.splitGroupId) {
      setFeedback({ type: 'error', message: 'Esta linha ja faz parte de um rateio.' })
      return
    }
    if (!target.amount || Number(target.amount) <= 0) {
      setFeedback({ type: 'error', message: 'Informe um valor valido antes de ratear.' })
      return
    }
    setSplitCountInput('2')
    setSplitTargetRow(target)
  }

  function handleConfirmSplitModal() {
    if (!splitTargetRow) return
    const count = Number(splitCountInput)
    if (!Number.isInteger(count) || count < 2 || count > 100) {
      setFeedback({ type: 'error', message: 'Informe entre 2 e 100 parcelas.' })
      return
    }

    const totalCents = Math.round(Number(splitTargetRow.amount) * 100)
    if (totalCents < count) {
      setFeedback({
        type: 'error',
        message: 'O valor do movimento e menor que a quantidade minima em centavos.',
      })
      return
    }

    const baseCents = Math.floor(totalCents / count)
    const remainder = totalCents % count
    const groupId = crypto.randomUUID().replace(/-/g, '').slice(0, 24)
    const originalFitId = splitTargetRow.originalFitId || splitTargetRow.statementFitId || null

    const parcels: ReconciliationEntryItem[] = Array.from({ length: count }, (_, idx) => {
      const parcelCents = baseCents + (idx < remainder ? 1 : 0)
      return {
        ...splitTargetRow,
        clientRowId: `split-${groupId}-${idx + 1}`,
        id: idx === 0 ? splitTargetRow.id : null,
        amount: Number((parcelCents / 100).toFixed(2)),
        statementFitId: `${originalFitId || groupId}_${idx + 1}`,
        splitGroupId: groupId,
        originalFitId,
        originalAmount: Number((totalCents / 100).toFixed(2)),
        splitVersion: splitTargetRow.splitVersion,
        status: 'DRAFT',
        isSaved: false,
        isDirty: true,
      }
    })

    if (splitTargetRow.id) {
      setHiddenDbIds((prev) => new Set([...prev, splitTargetRow.id!]))
    } else {
      setUnsavedRows((prev) =>
        prev.filter((r) => r.clientRowId !== splitTargetRow.clientRowId),
      )
    }

    setUnsavedSplitBackupByGroup((prev) => ({
      ...prev,
      [groupId]: splitTargetRow,
    }))
    setUnsavedRows((prev) => [...parcels, ...prev])
    setSelectedClientIds(new Set())
    setSplitTargetRow(null)
    setFeedback({
      type: 'info',
      message: `Movimento dividido em ${count} parcelas. Ajuste e salve qualquer parcela para gravar o rateio.`,
    })
  }

  function applySuggestionToRow(suggestion: AiSuggestionItem) {
    const target = allRows.find((r) => r.clientRowId === suggestion.clientRowId)
    if (!target || target.status === 'COMMITTED') return

    const patch: Partial<ReconciliationEntryItem> = {}
    if (suggestion.suggestedFields.description && (aiOverwrite || !target.description.trim())) {
      patch.description = suggestion.suggestedFields.description
    }
    if (suggestion.suggestedFields.categoryId && (aiOverwrite || !target.categoryId)) {
      patch.categoryId = suggestion.suggestedFields.categoryId
    }
    if (suggestion.suggestedFields.ministryId && (aiOverwrite || !target.ministryId)) {
      patch.ministryId = suggestion.suggestedFields.ministryId
    }

    if (Object.keys(patch).length > 0) {
      updateRowField(target, patch)
    }
  }

  function handleTriggerAiSuggest() {
    const candidates =
      aiScope === 'selected'
        ? visibleRows.filter((r) => selectedClientIds.has(r.clientRowId) && r.status !== 'COMMITTED')
        : visibleRows.filter((r) => r.status !== 'COMMITTED' && (!r.categoryId || !r.description))

    if (candidates.length === 0) {
      setFeedback({ type: 'error', message: 'Nenhuma linha elegivel para analise da IA.' })
      return
    }
    aiSuggestMutation.mutate(candidates)
  }

  const selectedRows = visibleRows.filter((r) => selectedClientIds.has(r.clientRowId))
  const selectedCommitReadyRows = selectedRows.filter(
    (r) => r.id && r.isSaved && !r.isDirty && r.status !== 'COMMITTED',
  )

  function handleOpenCommit() {
    if (selectedRows.length === 0) {
      setFeedback({ type: 'error', message: 'Selecione ao menos uma linha salva para efetivar.' })
      return
    }
    if (selectedRows.some((r) => r.status === 'COMMITTED')) {
      setFeedback({ type: 'error', message: 'Remova lancamentos ja efetivados da selecao.' })
      return
    }
    if (selectedRows.some((r) => !r.id || !r.isSaved || r.isDirty)) {
      setFeedback({
        type: 'error',
        message: 'Salve todas as linhas selecionadas antes de efetivar para a tesouraria.',
      })
      return
    }
    setShowCommitModal(true)
  }

  const activeAccount = accounts.find((a) => a.id === accountId)

  if (accounts.length === 0) {
    return (
      <Card>
        <CardContent className="p-8 text-center space-y-4">
          <p className="font-display text-xl font-semibold text-foreground">
            Nenhuma conta bancaria ativa cadastrada nesta filial
          </p>
          <p className="text-sm text-muted-foreground">
            Cadastre pelo menos uma conta bancaria e categorias de Entrada/Saida antes de iniciar a
            conciliacao.
          </p>
          <Button type="button" onClick={onGoToConfig}>
            Ir para Contas e Categorias
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Entradas (Creditos)
            </p>
            <p className="mt-2 font-display text-2xl font-semibold text-success">
              {currencyFormatter.format(periodTotals.income)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Saidas (Debitos)
            </p>
            <p className="mt-2 font-display text-2xl font-semibold text-destructive">
              {currencyFormatter.format(periodTotals.expense)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Saldo do filtro
            </p>
            <p className="mt-2 font-display text-2xl font-semibold text-foreground">
              {currencyFormatter.format(periodTotals.net)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Pendentes / Efetivados
            </p>
            <p className="mt-2 font-display text-2xl font-semibold text-foreground">
              {periodTotals.pending} / {periodTotals.committed}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main workspace card */}
      <Card>
        <CardHeader className="gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle>Conciliacao bancaria (OFX e lancamentos)</CardTitle>
            <CardDescription>
              Importe o extrato OFX, classifique categoria/membro/ministerio, rateie se necessario e
              efetive os lancamentos para a tesouraria.
            </CardDescription>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              ref={ofxInputRef}
              type="file"
              accept=".ofx,.qfx,text/plain"
              className="hidden"
              onChange={(e) => handleOfxFileSelected(e.target.files?.[0])}
            />
            <Button type="button" size="sm" onClick={() => ofxInputRef.current?.click()}>
              <FileUp className="h-4 w-4" />
              Importar OFX
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={handleAddManualRow}>
              <Plus className="h-4 w-4" />
              Nova linha
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={handleOpenSplitModal}>
              <Split className="h-4 w-4" />
              Ratear selecionada
            </Button>
            {aiStatus?.enabled && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setShowAiPanel((prev) => !prev)}
              >
                <Sparkles className="h-4 w-4" />
                Sugerir via IA
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={visibleRows.length === 0}
              onClick={() =>
                exportReconciliationCsv(visibleRows, lookups, activeAccount?.name ?? 'conta')
              }
            >
              <Download className="h-4 w-4" />
              Exportar CSV
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={selectedRows.length === 0 || deleteMutation.isPending}
              onClick={() => {
                if (window.confirm(`Excluir ${selectedRows.length} registro(s) selecionado(s)?`)) {
                  deleteMutation.mutate(selectedRows)
                }
              }}
            >
              <Trash2 className="h-4 w-4" />
              Excluir
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={selectedRows.length === 0 || commitMutation.isPending}
              onClick={handleOpenCommit}
            >
              <CheckCircle2 className="h-4 w-4" />
              Efetivar selecionadas
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {feedback && (
            <div
              className={`rounded-[1.25rem] border px-4 py-3 text-sm ${
                feedback.type === 'success'
                  ? 'border-success/20 bg-success/10 text-success'
                  : feedback.type === 'error'
                    ? 'border-destructive/20 bg-destructive/10 text-destructive'
                    : 'border-info/20 bg-info/10 text-info'
              }`}
            >
              {feedback.message}
            </div>
          )}

          {/* Filters */}
          <div className="grid gap-3 lg:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]">
            {lookups?.canManageAllBranches && (
              <Select value={branchId} onChange={(e) => onBranchChange(e.target.value)}>
                {lookups.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            )}

            <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </Select>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="icon"
                variant="outline"
                aria-label="Mes anterior"
                onClick={() => setMonthFilter((m) => shiftMonth(m, -1))}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Input
                type="month"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="flex-1"
              />
              <Button
                type="button"
                size="icon"
                variant="outline"
                aria-label="Proximo mes"
                onClick={() => setMonthFilter((m) => shiftMonth(m, 1))}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              {monthFilter && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setMonthFilter('')}
                >
                  Todos
                </Button>
              )}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filtrar descricao ou FITID"
                className="pl-11"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSaved}
                  onChange={(e) => setShowSaved(e.target.checked)}
                  className="h-4 w-4 rounded border-input text-primary"
                />
                Mostrar salvos pendentes
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showCommitted}
                  onChange={(e) => setShowCommitted(e.target.checked)}
                  className="h-4 w-4 rounded border-input text-primary"
                />
                Mostrar ja efetivados
              </label>
            </div>

            <div className="flex items-center gap-2">
              {(unsavedRows.length > 0 ||
                Object.keys(editedByDbId).length > 0 ||
                hiddenDbIds.size > 0) && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:bg-destructive/10"
                  onClick={() => {
                    if (
                      window.confirm(
                        'Descartar todas as linhas nao salvas e edicoes locais desta conta?',
                      )
                    ) {
                      clearReconciliationDrafts(branchId, accountId)
                      setUnsavedRows([])
                      setEditedByDbId({})
                      setHiddenDbIds(new Set())
                      setUnsavedSplitBackupByGroup({})
                      setSelectedClientIds(new Set())
                      setFeedback({
                        type: 'info',
                        message: 'Rascunhos locais descartados.',
                      })
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Descartar rascunhos locais
                </Button>
              )}

              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => invalidateEntries()}
              >
                <RefreshCcw className="h-3.5 w-3.5" />
                Recarregar
              </Button>
            </div>
          </div>

          {/* Optional AI Panel */}
          {showAiPanel && aiStatus?.enabled && (
            <div className="rounded-2xl border border-primary/25 bg-primary/5 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Sugestoes assistidas por IA ({aiStatus.model})
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Analisa o historico da conciliacao e sugere descricao, categoria e ministerio.
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => setShowAiPanel(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="grid gap-3 md:grid-cols-[12rem_minmax(0,1fr)_auto]">
                <Select
                  value={aiScope}
                  onChange={(e) => setAiScope(e.target.value as 'pending' | 'selected')}
                >
                  <option value="pending">Linhas sem classificacao</option>
                  <option value="selected">Linhas selecionadas ({selectedRows.length})</option>
                </Select>
                <Input
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Instrucao opcional para esta analise (ex.: compras deste evento sao de Missoes)"
                />
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={aiOverwrite}
                      onChange={(e) => setAiOverwrite(e.target.checked)}
                      className="h-4 w-4 rounded border-input text-primary"
                    />
                    Sobrescrever preenchidos
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    loading={aiSuggestMutation.isPending}
                    onClick={handleTriggerAiSuggest}
                  >
                    <Sparkles className="h-4 w-4" />
                    Gerar sugestoes
                  </Button>
                </div>
              </div>

              {aiSuggestions.length > 0 && (
                <div className="space-y-2 border-t border-primary/15 pt-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-foreground">
                      {aiSuggestions.length} sugestao(oes) pronta(s)
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="soft"
                      onClick={() => aiSuggestions.forEach(applySuggestionToRow)}
                    >
                      Aplicar todas na grade
                    </Button>
                  </div>
                  <div className="max-h-60 space-y-2 overflow-y-auto">
                    {aiSuggestions.map((s) => {
                      const cat = s.suggestedFields.categoryId
                        ? categoryMap.get(s.suggestedFields.categoryId)
                        : undefined
                      const min = ministries.find((m) => m.id === s.suggestedFields.ministryId)
                      return (
                        <div
                          key={s.clientRowId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/80 p-3 text-xs"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="font-semibold text-foreground">
                              {s.suggestedFields.description ?? '(sem descricao)'} ·{' '}
                              {cat?.name ?? '(sem categoria)'}
                              {min ? ` · ${min.name}` : ''}
                            </p>
                            <p className="text-muted-foreground">
                              Confianca {Math.round(s.confidence * 100)}% — {s.reason}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => applySuggestionToRow(s)}
                          >
                            Aplicar
                          </Button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Grid table */}
          {entriesQuery.isLoading ? (
            <div className="rounded-2xl border border-border/60 p-6 text-sm text-muted-foreground">
              Carregando movimentacoes da conta...
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/80 p-8 text-center">
              <p className="text-sm font-semibold text-foreground">
                Nenhum lancamento para exibir neste filtro
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Clique em "Importar OFX" para carregar o extrato bancario ou em "Nova linha".
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border/60">
              <table className="w-full min-w-[1060px] border-collapse text-left text-xs">
                <thead className="bg-surface-alt/70 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  <tr>
                    <th className="w-9 px-3 py-3">
                      <input
                        type="checkbox"
                        aria-label="Selecionar todos"
                        checked={
                          visibleRows.length > 0 &&
                          visibleRows.every((r) => selectedClientIds.has(r.clientRowId))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedClientIds(new Set(visibleRows.map((r) => r.clientRowId)))
                          } else {
                            setSelectedClientIds(new Set())
                          }
                        }}
                      />
                    </th>
                    <th className="w-32 px-2 py-3">Data</th>
                    <th className="min-w-[180px] px-2 py-3">Extrato OFX</th>
                    <th className="min-w-[180px] px-2 py-3">Descricao</th>
                    <th className="w-28 px-2 py-3">Valor (R$)</th>
                    <th className="min-w-[170px] px-2 py-3">Categoria / Op.</th>
                    <th className="min-w-[150px] px-2 py-3">Membro</th>
                    <th className="min-w-[150px] px-2 py-3">Ministerio</th>
                    <th className="w-28 px-2 py-3">Status</th>
                    <th className="w-20 px-3 py-3 text-right">Acao</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50 bg-background/60">
                  {visibleRows.map((row) => {
                    const isCommitted = row.status === 'COMMITTED'
                    const isChecked = selectedClientIds.has(row.clientRowId)
                    const selectedCat = row.categoryId ? categoryMap.get(row.categoryId) : undefined
                    const effectiveDirection = row.statementDirection || selectedCat?.type || ''
                    const filteredCategories = row.statementDirection
                      ? categories.filter((c) => c.type === row.statementDirection)
                      : categories
                    const splitMeta = row.splitGroupId
                      ? splitIndexMap.get(row.clientRowId)
                      : undefined
                    const isExpenseWithoutMinistry =
                      effectiveDirection === 'EXPENSE' && !row.ministryId

                    return (
                      <tr
                        key={row.clientRowId}
                        className={
                          isCommitted
                            ? 'bg-emerald-500/5'
                            : row.isDirty || !row.isSaved
                              ? 'bg-amber-500/5'
                              : undefined
                        }
                      >
                        <td className="px-3 py-2 align-middle">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              setSelectedClientIds((prev) => {
                                const next = new Set(prev)
                                if (e.target.checked) next.add(row.clientRowId)
                                else next.delete(row.clientRowId)
                                return next
                              })
                            }}
                          />
                        </td>

                        <td className="px-2 py-2 align-middle">
                          <Input
                            type="date"
                            disabled={isCommitted}
                            value={row.date}
                            onChange={(e) => updateRowField(row, { date: e.target.value })}
                            className="h-9 rounded-xl px-2 text-xs"
                          />
                        </td>

                        <td className="px-2 py-2 align-middle">
                          {row.statementDescription ? (
                            <div className="flex items-start gap-1.5">
                              {row.statementDirection && (
                                <Badge
                                  variant={
                                    row.statementDirection === 'INCOME' ? 'success' : 'destructive'
                                  }
                                  className="px-1.5 py-0.5 text-[10px]"
                                >
                                  {row.statementDirection === 'INCOME' ? 'E' : 'S'}
                                </Badge>
                              )}
                              <span
                                className="line-clamp-2 text-xs text-muted-foreground"
                                title={row.statementDescription}
                              >
                                {row.statementDescription}
                              </span>
                            </div>
                          ) : (
                            <span className="text-muted-foreground/60">Manual</span>
                          )}
                        </td>

                        <td className="px-2 py-2 align-middle">
                          <Input
                            disabled={isCommitted}
                            value={row.description}
                            maxLength={150}
                            placeholder="Historico do lancamento"
                            onChange={(e) => updateRowField(row, { description: e.target.value })}
                            className="h-9 rounded-xl px-2.5 text-xs"
                          />
                        </td>

                        <td className="px-2 py-2 align-middle">
                          <Input
                            type="number"
                            step="0.01"
                            min="0.01"
                            disabled={isCommitted || (Boolean(row.statementFitId) && !row.splitGroupId)}
                            value={row.amount}
                            onChange={(e) =>
                              updateRowField(row, {
                                amount: e.target.value === '' ? '' : Number(e.target.value),
                              })
                            }
                            className="h-9 rounded-xl px-2.5 text-xs font-mono"
                          />
                        </td>

                        <td className="px-2 py-2 align-middle">
                          <Select
                            disabled={isCommitted}
                            value={row.categoryId}
                            onChange={(e) => updateRowField(row, { categoryId: e.target.value })}
                            className="h-9 rounded-xl px-2 text-xs"
                          >
                            <option value="">Selecionar...</option>
                            {filteredCategories.map((cat) => (
                              <option key={cat.id} value={cat.id}>
                                {cat.name} ({cat.type === 'INCOME' ? 'E' : 'S'})
                              </option>
                            ))}
                          </Select>
                        </td>

                        <td className="px-2 py-2 align-middle">
                          <Select
                            disabled={isCommitted}
                            value={row.personId}
                            onChange={(e) => updateRowField(row, { personId: e.target.value })}
                            className="h-9 rounded-xl px-2 text-xs"
                          >
                            <option value="">(Opcional)</option>
                            {members.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.fullName}
                              </option>
                            ))}
                          </Select>
                        </td>

                        <td className="px-2 py-2 align-middle">
                          <Select
                            disabled={isCommitted}
                            value={row.ministryId}
                            onChange={(e) => updateRowField(row, { ministryId: e.target.value })}
                            className={`h-9 rounded-xl px-2 text-xs ${
                              !isCommitted && isExpenseWithoutMinistry
                                ? 'border-amber-500/70'
                                : ''
                            }`}
                          >
                            <option value="">
                              {effectiveDirection === 'EXPENSE' ? 'Obrigatorio...' : '(Opcional)'}
                            </option>
                            {ministries.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}
                              </option>
                            ))}
                          </Select>
                        </td>

                        <td className="px-2 py-2 align-middle">
                          <div className="flex flex-col gap-1">
                            {isCommitted ? (
                              <Badge variant="success">
                                {labels.statusLancamentoConciliacao.COMMITTED}
                              </Badge>
                            ) : row.isSaved && !row.isDirty ? (
                              <Badge variant="info">
                                {labels.statusLancamentoConciliacao.READY}
                              </Badge>
                            ) : (
                              <Badge variant="warning">Nao salvo</Badge>
                            )}
                            {splitMeta && (
                              <span className="text-[10px] font-semibold text-primary">
                                Rateio {splitMeta.index}/{splitMeta.total}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-2 text-right align-middle">
                          {!isCommitted && (
                            <Button
                              type="button"
                              size="sm"
                              variant={row.isDirty || !row.isSaved ? 'default' : 'ghost'}
                              loading={saveRowMutation.isPending || saveSplitGroupMutation.isPending}
                              onClick={() => {
                                setFeedback(null)
                                if (row.splitGroupId) {
                                  saveSplitGroupMutation.mutate(row.splitGroupId)
                                } else {
                                  saveRowMutation.mutate(row)
                                }
                              }}
                              title={
                                row.splitGroupId
                                  ? 'Salvar todas as parcelas deste rateio'
                                  : 'Salvar linha'
                              }
                            >
                              <Save className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Split Modal */}
      {splitTargetRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border bg-background p-6 shadow-xl space-y-4">
            <h3 className="font-display text-xl font-semibold text-foreground">
              Ratear movimento OFX
            </h3>
            <p className="text-sm text-muted-foreground">
              Valor original:{' '}
              <strong className="text-foreground">
                {currencyFormatter.format(Number(splitTargetRow.amount || 0))}
              </strong>
              . Informe em quantas parcelas (2 a 100) deseja dividir este lancamento.
            </p>
            <div className="space-y-2">
              <Label htmlFor="split-count">Quantidade de parcelas</Label>
              <Input
                id="split-count"
                type="number"
                min={2}
                max={100}
                value={splitCountInput}
                onChange={(e) => setSplitCountInput(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setSplitTargetRow(null)}>
                Cancelar
              </Button>
              <Button type="button" onClick={handleConfirmSplitModal}>
                Confirmar rateio
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Commit Confirmation Modal (RBAC - no extra password) */}
      {showCommitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border bg-background p-6 shadow-xl space-y-4">
            <h3 className="font-display text-xl font-semibold text-foreground">
              Efetivar lancamentos selecionados
            </h3>
            <p className="text-sm leading-6 text-muted-foreground">
              Voce esta prestes a gravar{' '}
              <strong className="text-foreground">{selectedCommitReadyRows.length}</strong>{' '}
              lancamento(s) na tabela definitiva da tesouraria (<code className="font-mono">transactions</code>)
              como conciliados (<code className="font-mono">isReconciled: true</code>). Os
              registros serao mantidos no historico desta grade como Efetivados.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                disabled={commitMutation.isPending}
                onClick={() => setShowCommitModal(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                loading={commitMutation.isPending}
                onClick={() =>
                  commitMutation.mutate(
                    selectedCommitReadyRows.map((r) => r.id!).filter(Boolean),
                  )
                }
              >
                <CheckCircle2 className="h-4 w-4" />
                Confirmar efetivacao
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
