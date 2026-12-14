import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { labels } from '@my-church/shared'
import {
  AlertTriangle,
  Building,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Play,
  Plus,
  Power,
  Repeat,
  Save,
  Search,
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
import { Textarea } from '@/components/ui/textarea'
import {
  formatCurrency,
  formatIsoDateBr,
  getApiErrorMessage,
  getCurrentIsoDate,
  type ContractsListResponse,
  type RecurrencePeriodKey,
  type RecurringContractRecord,
} from './operationsTypes'
import type { TransactionTypeKey, TreasuryLookupsResponse } from './types'

interface ContractsTabProps {
  branchId: string
  lookups: TreasuryLookupsResponse | undefined
  onBranchChange: (branchId: string) => void
  onGoToConfig: () => void
}

type FeedbackMessage = { type: 'success' | 'error'; message: string }

interface ContractFormState {
  description: string
  supplier: string
  amount: string
  type: TransactionTypeKey
  recurrence: RecurrencePeriodKey
  startDate: string
  endDate: string
  nextDueDate: string
  isActive: boolean
  notes: string
}

interface LaunchFormState {
  accountId: string
  categoryId: string
  ministryId: string
  date: string
  amount: string
  description: string
  notes: string
}

const RECURRENCE_OPTIONS: RecurrencePeriodKey[] = [
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'YEARLY',
]

function getDueBadge(contract: RecurringContractRecord) {
  if (!contract.isActive) {
    return <Badge variant="outline">Inativo</Badge>
  }
  if (contract.dueStatus === 'OVERDUE') {
    const overdueDays = Math.abs(contract.daysUntilDue)
    return (
      <Badge variant="destructive" className="gap-1">
        <AlertTriangle className="h-3 w-3" />
        Vencido ha {overdueDays} dia{overdueDays === 1 ? '' : 's'}
      </Badge>
    )
  }
  if (contract.dueStatus === 'DUE_SOON') {
    return (
      <Badge variant="warning" className="gap-1">
        <CalendarClock className="h-3 w-3" />
        {contract.daysUntilDue === 0
          ? 'Vence hoje'
          : `Vence em ${contract.daysUntilDue} dia${contract.daysUntilDue === 1 ? '' : 's'}`}
      </Badge>
    )
  }
  return (
    <Badge variant="success" className="gap-1">
      <CheckCircle2 className="h-3 w-3" />
      Em dia
    </Badge>
  )
}

export function ContractsTab({
  branchId,
  lookups,
  onBranchChange,
  onGoToConfig,
}: ContractsTabProps) {
  const queryClient = useQueryClient()
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

  // Filters
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionTypeKey>('all')
  const [search, setSearch] = useState('')

  // Contract CRUD modal
  const [contractModalOpen, setContractModalOpen] = useState(false)
  const [editingContract, setEditingContract] = useState<RecurringContractRecord | null>(null)
  const [contractForm, setContractForm] = useState<ContractFormState>({
    description: '',
    supplier: '',
    amount: '',
    type: 'EXPENSE',
    recurrence: 'MONTHLY',
    startDate: getCurrentIsoDate(),
    endDate: '',
    nextDueDate: getCurrentIsoDate(),
    isActive: true,
    notes: '',
  })

  // Launch installment modal
  const [launchingContract, setLaunchingContract] = useState<RecurringContractRecord | null>(null)
  const [launchForm, setLaunchForm] = useState<LaunchFormState>({
    accountId: '',
    categoryId: '',
    ministryId: '',
    date: getCurrentIsoDate(),
    amount: '',
    description: '',
    notes: '',
  })

  const accounts = lookups?.accounts ?? []
  const categories = lookups?.categories ?? []
  const ministries = lookups?.ministries ?? []

  const launchCategories = useMemo(
    () =>
      launchingContract
        ? categories.filter((c) => c.type === launchingContract.type)
        : [],
    [categories, launchingContract],
  )

  const contractsQuery = useQuery({
    queryKey: ['treasury-contracts', branchId, statusFilter, typeFilter, search.trim()],
    enabled: Boolean(branchId),
    queryFn: () =>
      api
        .get<ContractsListResponse>('/treasury/contracts', {
          params: {
            branchId,
            status: statusFilter,
            type: typeFilter,
            ...(search.trim() ? { search: search.trim() } : {}),
          },
        })
        .then((r) => r.data),
  })

  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: ['treasury-contracts'] })
    queryClient.invalidateQueries({ queryKey: ['treasury-transactions'] })
    queryClient.invalidateQueries({ queryKey: ['treasury-reports'] })
  }

  function openCreateModal() {
    const today = getCurrentIsoDate()
    setEditingContract(null)
    setContractForm({
      description: '',
      supplier: '',
      amount: '',
      type: 'EXPENSE',
      recurrence: 'MONTHLY',
      startDate: today,
      endDate: '',
      nextDueDate: today,
      isActive: true,
      notes: '',
    })
    setFeedback(null)
    setContractModalOpen(true)
  }

  function openEditModal(contract: RecurringContractRecord) {
    setEditingContract(contract)
    setContractForm({
      description: contract.description,
      supplier: contract.supplier ?? '',
      amount: String(contract.amount),
      type: contract.type,
      recurrence: contract.recurrence,
      startDate: contract.startDate,
      endDate: contract.endDate ?? '',
      nextDueDate: contract.nextDueDate,
      isActive: contract.isActive,
      notes: contract.notes ?? '',
    })
    setFeedback(null)
    setContractModalOpen(true)
  }

  function openLaunchModal(contract: RecurringContractRecord) {
    const defaultAccount = accounts[0]?.id ?? ''
    const defaultCategory = categories.find((c) => c.type === contract.type)?.id ?? ''
    setLaunchingContract(contract)
    setLaunchForm({
      accountId: defaultAccount,
      categoryId: defaultCategory,
      ministryId: '',
      date: contract.nextDueDate,
      amount: String(contract.amount),
      description: contract.supplier
        ? `${contract.description} (${contract.supplier})`
        : contract.description,
      notes: contract.notes ?? '',
    })
    setFeedback(null)
  }

  const saveContractMutation = useMutation({
    mutationFn: () => {
      const payload = {
        branchId,
        description: contractForm.description.trim(),
        supplier: contractForm.supplier.trim() || null,
        amount: Number(contractForm.amount.replace(',', '.')),
        type: contractForm.type,
        recurrence: contractForm.recurrence,
        startDate: contractForm.startDate,
        endDate: contractForm.endDate || null,
        nextDueDate: contractForm.nextDueDate || contractForm.startDate,
        isActive: contractForm.isActive,
        notes: contractForm.notes.trim() || null,
      }
      return editingContract
        ? api.patch(`/treasury/contracts/${editingContract.id}`, payload)
        : api.post('/treasury/contracts', payload)
    },
    onSuccess: () => {
      invalidateAll()
      setContractModalOpen(false)
      setEditingContract(null)
      setFeedback({
        type: 'success',
        message: editingContract
          ? 'Contrato recorrente atualizado com sucesso.'
          : 'Contrato recorrente cadastrado com sucesso.',
      })
    },
    onError: (err) => setFeedback({ type: 'error', message: getApiErrorMessage(err) }),
  })

  const toggleActiveMutation = useMutation({
    mutationFn: (contract: RecurringContractRecord) =>
      api.patch(`/treasury/contracts/${contract.id}`, { isActive: !contract.isActive }),
    onSuccess: () => invalidateAll(),
    onError: (err) => setFeedback({ type: 'error', message: getApiErrorMessage(err) }),
  })

  const deleteContractMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/treasury/contracts/${id}`),
    onSuccess: () => {
      invalidateAll()
      setFeedback({ type: 'success', message: 'Contrato recorrente excluido.' })
    },
    onError: (err) => setFeedback({ type: 'error', message: getApiErrorMessage(err) }),
  })

  const launchMutation = useMutation({
    mutationFn: () => {
      if (!launchingContract) throw new Error('Contrato nao selecionado')
      return api.post<{ deactivatedByEndDate?: boolean }>(
        `/treasury/contracts/${launchingContract.id}/launch`,
        {
          accountId: launchForm.accountId,
          categoryId: launchForm.categoryId,
          ministryId: launchForm.ministryId || null,
          date: launchForm.date,
          amount: Number(launchForm.amount.replace(',', '.')),
          description: launchForm.description.trim() || null,
          notes: launchForm.notes.trim() || null,
        },
      )
    },
    onSuccess: (res) => {
      invalidateAll()
      const deactivated = res.data?.deactivatedByEndDate
      setLaunchingContract(null)
      setFeedback({
        type: 'success',
        message: deactivated
          ? 'Parcela lancada! O contrato atingiu a data de termino e foi desativado automaticamente.'
          : 'Parcela lancada nos lancamentos financeiros e proximo vencimento atualizado!',
      })
    },
    onError: (err) => setFeedback({ type: 'error', message: getApiErrorMessage(err) }),
  })

  const data = contractsQuery.data
  const items = data?.items ?? []
  const summary = data?.summary ?? {
    total: 0,
    activeCount: 0,
    overdueCount: 0,
    dueSoonCount: 0,
    activeExpenseTotal: 0,
    activeIncomeTotal: 0,
  }

  return (
    <div className="space-y-6">
      {lookups?.canManageAllBranches && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Building className="h-4 w-4 text-primary" />
              Filial selecionada:
            </div>
            <Select
              value={branchId}
              onChange={(e) => onBranchChange(e.target.value)}
              className="w-full sm:w-72"
            >
              {lookups.branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </Select>
          </CardContent>
        </Card>
      )}

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-[1.25rem] border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-success/20 bg-success/10 text-success'
              : 'border-destructive/20 bg-destructive/10 text-destructive'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100"
            aria-label="Fechar aviso"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Contratos ativos
            </p>
            <p className="mt-1 text-2xl font-bold text-foreground">{summary.activeCount}</p>
            <p className="mt-1 text-xs text-muted-foreground">de {summary.total} cadastrados</p>
          </CardContent>
        </Card>

        <Card className={summary.overdueCount > 0 ? 'border-destructive/40 bg-destructive/5' : ''}>
          <CardContent className="p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Vencidos
            </p>
            <p
              className={`mt-1 text-2xl font-bold ${
                summary.overdueCount > 0 ? 'text-destructive' : 'text-foreground'
              }`}
            >
              {summary.overdueCount}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Aguardando lancamento</p>
          </CardContent>
        </Card>

        <Card className={summary.dueSoonCount > 0 ? 'border-amber-500/40 bg-amber-500/5' : ''}>
          <CardContent className="p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Vencem em 7 dias
            </p>
            <p
              className={`mt-1 text-2xl font-bold ${
                summary.dueSoonCount > 0 ? 'text-amber-600' : 'text-foreground'
              }`}
            >
              {summary.dueSoonCount}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Proximos vencimentos</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Compromissos ativos (Saidas)
            </p>
            <p className="mt-1 text-2xl font-bold text-destructive">
              {formatCurrency(summary.activeExpenseTotal)}
            </p>
            {summary.activeIncomeTotal > 0 && (
              <p className="mt-1 text-xs text-success">
                Entradas recorrentes: {formatCurrency(summary.activeIncomeTotal)}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Lista de Contratos */}
      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Repeat className="h-5 w-5 text-primary" />
              Contratos e despesas recorrentes
            </CardTitle>
            <CardDescription>
              Controle aluguel, energia, internet, salarios e receitas recorrentes com lancamento
              rapido de parcelas.
            </CardDescription>
          </div>
          <Button type="button" size="sm" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Novo contrato
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por descricao, fornecedor ou observacao..."
                className="pl-10"
              />
            </div>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
            >
              <option value="all">Todos os status</option>
              <option value="active">Somente ativos</option>
              <option value="inactive">Somente inativos</option>
            </Select>
            <Select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | TransactionTypeKey)}
            >
              <option value="all">Entradas e Saidas</option>
              <option value="EXPENSE">{labels.tipoTransacao.EXPENSE}</option>
              <option value="INCOME">{labels.tipoTransacao.INCOME}</option>
            </Select>
          </div>

          {contractsQuery.isLoading ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Carregando contratos...
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/70 py-12 text-center">
              <p className="text-sm font-medium text-foreground">
                Nenhum contrato recorrente encontrado.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Cadastre contratos fixos para acompanhar vencimentos e lancar parcelas em um clique.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((contract) => {
                const highlightClass =
                  contract.dueStatus === 'OVERDUE'
                    ? 'border-destructive/40 bg-destructive/[0.03]'
                    : contract.dueStatus === 'DUE_SOON'
                      ? 'border-amber-500/40 bg-amber-500/[0.04]'
                      : 'border-border/60 bg-surface/75'

                return (
                  <div
                    key={contract.id}
                    className={`flex flex-col gap-4 rounded-2xl border p-4 transition-colors lg:flex-row lg:items-center lg:justify-between ${highlightClass}`}
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-base font-semibold text-foreground">
                          {contract.description}
                        </p>
                        <Badge variant={contract.type === 'INCOME' ? 'success' : 'destructive'}>
                          {labels.tipoTransacao[contract.type]}
                        </Badge>
                        <Badge variant="secondary">
                          {labels.periodicidade[contract.recurrence]}
                        </Badge>
                        {getDueBadge(contract)}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {contract.supplier && (
                          <span>
                            Fornecedor:{' '}
                            <strong className="text-foreground">{contract.supplier}</strong>
                          </span>
                        )}
                        <span>
                          Proximo vencimento:{' '}
                          <strong className="text-foreground">
                            {formatIsoDateBr(contract.nextDueDate)}
                          </strong>
                        </span>
                        <span>Inicio: {formatIsoDateBr(contract.startDate)}</span>
                        {contract.endDate && <span>Termino: {formatIsoDateBr(contract.endDate)}</span>}
                        <span>
                          {contract.launchedCount} parcela{contract.launchedCount === 1 ? '' : 's'}{' '}
                          lancada{contract.launchedCount === 1 ? '' : 's'}
                          {contract.lastLaunchedAt
                            ? ` (ultima em ${formatIsoDateBr(contract.lastLaunchedAt)})`
                            : ''}
                        </span>
                      </div>

                      {contract.notes && (
                        <p className="text-xs text-muted-foreground">{contract.notes}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 lg:justify-end">
                      <p
                        className={`text-lg font-bold ${
                          contract.type === 'INCOME' ? 'text-success' : 'text-destructive'
                        }`}
                      >
                        {formatCurrency(contract.amount)}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {contract.isActive && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => openLaunchModal(contract)}
                          >
                            <Play className="h-3.5 w-3.5" />
                            Lancar parcela
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-9 w-9"
                          title="Editar contrato"
                          onClick={() => openEditModal(contract)}
                        >
                          <Edit3 className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="h-9 w-9"
                          title={contract.isActive ? 'Desativar contrato' : 'Reativar contrato'}
                          onClick={() => toggleActiveMutation.mutate(contract)}
                        >
                          <Power className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-9 w-9 text-destructive hover:bg-destructive/10"
                          title="Excluir contrato"
                          disabled={deleteContractMutation.isPending}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Excluir o contrato "${contract.description}"? Lancamentos ja realizados serao preservados.`,
                              )
                            ) {
                              deleteContractMutation.mutate(contract.id)
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal Criar / Editar Contrato */}
      {contractModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[1.5rem] border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-border/60 pb-4">
              <div>
                <h3 className="text-lg font-semibold text-foreground">
                  {editingContract ? 'Editar contrato recorrente' : 'Novo contrato recorrente'}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Configure periodicidade, valor e proximo vencimento.
                </p>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => setContractModalOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                saveContractMutation.mutate()
              }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="contract-desc">Descricao do contrato</Label>
                  <Input
                    id="contract-desc"
                    required
                    minLength={2}
                    maxLength={180}
                    value={contractForm.description}
                    onChange={(e) =>
                      setContractForm((prev) => ({ ...prev, description: e.target.value }))
                    }
                    placeholder="Ex.: Aluguel do templo, Internet Fibra, Manutencao de som..."
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contract-supplier">Fornecedor / Beneficiario</Label>
                  <Input
                    id="contract-supplier"
                    maxLength={140}
                    value={contractForm.supplier}
                    onChange={(e) =>
                      setContractForm((prev) => ({ ...prev, supplier: e.target.value }))
                    }
                    placeholder="Ex.: Imobiliaria Central, EDP, Vivo..."
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contract-amount">Valor da parcela (R$)</Label>
                  <Input
                    id="contract-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={contractForm.amount}
                    onChange={(e) =>
                      setContractForm((prev) => ({ ...prev, amount: e.target.value }))
                    }
                    placeholder="0,00"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contract-type">Tipo</Label>
                  <Select
                    id="contract-type"
                    value={contractForm.type}
                    onChange={(e) =>
                      setContractForm((prev) => ({
                        ...prev,
                        type: e.target.value as TransactionTypeKey,
                      }))
                    }
                  >
                    <option value="EXPENSE">{labels.tipoTransacao.EXPENSE}</option>
                    <option value="INCOME">{labels.tipoTransacao.INCOME}</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contract-recurrence">Periodicidade</Label>
                  <Select
                    id="contract-recurrence"
                    value={contractForm.recurrence}
                    onChange={(e) =>
                      setContractForm((prev) => ({
                        ...prev,
                        recurrence: e.target.value as RecurrencePeriodKey,
                      }))
                    }
                  >
                    {RECURRENCE_OPTIONS.map((period) => (
                      <option key={period} value={period}>
                        {labels.periodicidade[period]}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contract-start">Data de inicio</Label>
                  <Input
                    id="contract-start"
                    type="date"
                    required
                    value={contractForm.startDate}
                    onChange={(e) => {
                      const val = e.target.value
                      setContractForm((prev) => ({
                        ...prev,
                        startDate: val,
                        nextDueDate: editingContract ? prev.nextDueDate : val,
                      }))
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contract-next-due">Proximo vencimento</Label>
                  <Input
                    id="contract-next-due"
                    type="date"
                    required
                    value={contractForm.nextDueDate}
                    onChange={(e) =>
                      setContractForm((prev) => ({ ...prev, nextDueDate: e.target.value }))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contract-end">Data de termino (opcional)</Label>
                  <Input
                    id="contract-end"
                    type="date"
                    value={contractForm.endDate}
                    onChange={(e) =>
                      setContractForm((prev) => ({ ...prev, endDate: e.target.value }))
                    }
                  />
                </div>

                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-input accent-primary"
                      checked={contractForm.isActive}
                      onChange={(e) =>
                        setContractForm((prev) => ({ ...prev, isActive: e.target.checked }))
                      }
                    />
                    Contrato ativo
                  </label>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="contract-notes">Observacoes</Label>
                  <Textarea
                    id="contract-notes"
                    rows={3}
                    className="min-h-[4.5rem]"
                    value={contractForm.notes}
                    onChange={(e) =>
                      setContractForm((prev) => ({ ...prev, notes: e.target.value }))
                    }
                    placeholder="Numero do contrato, dia preferencial de pagamento, etc."
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setContractModalOpen(false)}
                >
                  Cancelar
                </Button>
                <Button type="submit" loading={saveContractMutation.isPending}>
                  {editingContract ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  {editingContract ? 'Atualizar contrato' : 'Cadastrar contrato'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Lancar Parcela */}
      {launchingContract && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[1.5rem] border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-border/60 pb-4">
              <div>
                <h3 className="text-lg font-semibold text-foreground">Lancar parcela do contrato</h3>
                <p className="text-xs text-muted-foreground">
                  {launchingContract.description} ·{' '}
                  {labels.periodicidade[launchingContract.recurrence]} · Vencimento atual:{' '}
                  {formatIsoDateBr(launchingContract.nextDueDate)}
                </p>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => setLaunchingContract(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {accounts.length === 0 || launchCategories.length === 0 ? (
              <div className="mt-4 space-y-3 text-sm">
                <p className="text-muted-foreground">
                  Cadastre ao menos uma conta bancaria ativa e uma categoria do tipo{' '}
                  <strong>{labels.tipoTransacao[launchingContract.type]}</strong> antes de lancar a
                  parcela.
                </p>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setLaunchingContract(null)}
                  >
                    Fechar
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setLaunchingContract(null)
                      onGoToConfig()
                    }}
                  >
                    Ir para Contas e categorias
                  </Button>
                </div>
              </div>
            ) : (
              <form
                className="mt-4 space-y-4"
                onSubmit={(e) => {
                  e.preventDefault()
                  launchMutation.mutate()
                }}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="launch-desc">Descricao do lancamento</Label>
                    <Input
                      id="launch-desc"
                      required
                      value={launchForm.description}
                      onChange={(e) =>
                        setLaunchForm((prev) => ({ ...prev, description: e.target.value }))
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="launch-date">Data do lancamento</Label>
                    <Input
                      id="launch-date"
                      type="date"
                      required
                      value={launchForm.date}
                      onChange={(e) =>
                        setLaunchForm((prev) => ({ ...prev, date: e.target.value }))
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="launch-amount">Valor (R$)</Label>
                    <Input
                      id="launch-amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={launchForm.amount}
                      onChange={(e) =>
                        setLaunchForm((prev) => ({ ...prev, amount: e.target.value }))
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="launch-account">Conta bancaria</Label>
                    <Select
                      id="launch-account"
                      required
                      value={launchForm.accountId}
                      onChange={(e) =>
                        setLaunchForm((prev) => ({ ...prev, accountId: e.target.value }))
                      }
                    >
                      <option value="">Selecione a conta</option>
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="launch-category">Categoria</Label>
                    <Select
                      id="launch-category"
                      required
                      value={launchForm.categoryId}
                      onChange={(e) =>
                        setLaunchForm((prev) => ({ ...prev, categoryId: e.target.value }))
                      }
                    >
                      <option value="">Selecione a categoria</option>
                      {launchCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="launch-ministry">
                      Ministerio{' '}
                      {launchingContract.type === 'EXPENSE'
                        ? '(recomendado para saidas)'
                        : '(opcional)'}
                    </Label>
                    <Select
                      id="launch-ministry"
                      value={launchForm.ministryId}
                      onChange={(e) =>
                        setLaunchForm((prev) => ({ ...prev, ministryId: e.target.value }))
                      }
                    >
                      <option value="">Sem ministerio</option>
                      {ministries.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="launch-notes">Observacoes</Label>
                    <Input
                      id="launch-notes"
                      value={launchForm.notes}
                      onChange={(e) =>
                        setLaunchForm((prev) => ({ ...prev, notes: e.target.value }))
                      }
                      placeholder="Informacoes adicionais desta parcela..."
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-2.5 text-xs text-muted-foreground">
                  Ao confirmar, sera criado o lancamento financeiro e o proximo vencimento do
                  contrato avancara automaticamente conforme a periodicidade{' '}
                  <strong>{labels.periodicidade[launchingContract.recurrence]}</strong>.
                </div>

                <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setLaunchingContract(null)}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" loading={launchMutation.isPending}>
                    <Play className="h-4 w-4" />
                    Confirmar lancamento
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
