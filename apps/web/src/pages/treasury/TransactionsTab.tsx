import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { labels } from '@my-church/shared'
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Building,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Filter,
  Landmark,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Wallet,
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
  getCurrentMonthRef,
  getMonthDateRange,
  type TransactionItem,
  type TransactionsListResponse,
} from './operationsTypes'
import type { TransactionTypeKey, TreasuryLookupsResponse } from './types'

interface TransactionsTabProps {
  branchId: string
  lookups: TreasuryLookupsResponse | undefined
  onBranchChange: (branchId: string) => void
  onGoToConfig: () => void
}

type FeedbackMessage = { type: 'success' | 'error'; message: string }

interface TransactionFormState {
  type: TransactionTypeKey
  accountId: string
  categoryId: string
  amount: string
  date: string
  description: string
  ministryId: string
  personId: string
  isReconciled: boolean
  receiptUrl: string
  notes: string
}

const initialMonthRange = getMonthDateRange(getCurrentMonthRef())

export function TransactionsTab({
  branchId,
  lookups,
  onBranchChange,
  onGoToConfig,
}: TransactionsTabProps) {
  const queryClient = useQueryClient()
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

  // Filters
  const [search, setSearch] = useState('')
  const [accountId, setAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [ministryId, setMinistryId] = useState('')
  const [typeFilter, setTypeFilter] = useState<'' | TransactionTypeKey>('')
  const [reconciledFilter, setReconciledFilter] = useState<'' | 'true' | 'false'>('')
  const [dateFrom, setDateFrom] = useState(initialMonthRange.dateFrom)
  const [dateTo, setDateTo] = useState(initialMonthRange.dateTo)
  const [page, setPage] = useState(1)

  // Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [editingTx, setEditingTx] = useState<TransactionItem | null>(null)
  const [form, setForm] = useState<TransactionFormState>({
    type: 'EXPENSE',
    accountId: '',
    categoryId: '',
    amount: '',
    date: getCurrentIsoDate(),
    description: '',
    ministryId: '',
    personId: '',
    isReconciled: false,
    receiptUrl: '',
    notes: '',
  })

  // Reset pagination when filters change
  useEffect(() => {
    setPage(1)
  }, [branchId, search, accountId, categoryId, ministryId, typeFilter, reconciledFilter, dateFrom, dateTo])

  // Reset branch-specific filter selections when branch changes
  useEffect(() => {
    setAccountId('')
    setCategoryId('')
    setMinistryId('')
  }, [branchId])

  const transactionsQuery = useQuery({
    queryKey: [
      'treasury-transactions',
      branchId,
      accountId,
      categoryId,
      ministryId,
      typeFilter,
      reconciledFilter,
      dateFrom,
      dateTo,
      search.trim(),
      page,
    ],
    enabled: Boolean(branchId),
    queryFn: () =>
      api
        .get<TransactionsListResponse>('/treasury/transactions', {
          params: {
            branchId,
            ...(accountId ? { accountId } : {}),
            ...(categoryId ? { categoryId } : {}),
            ...(ministryId ? { ministryId } : {}),
            ...(typeFilter ? { type: typeFilter } : {}),
            ...(reconciledFilter ? { isReconciled: reconciledFilter } : {}),
            ...(dateFrom ? { dateFrom } : {}),
            ...(dateTo ? { dateTo } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
            page,
            pageSize: 20,
          },
        })
        .then((r) => r.data),
  })

  const accounts = lookups?.accounts ?? []
  const categories = lookups?.categories ?? []
  const ministries = lookups?.ministries ?? []
  const members = lookups?.members ?? []

  const formCategories = useMemo(
    () => categories.filter((c) => c.type === form.type),
    [categories, form.type],
  )

  function openCreateModal(defaultType: TransactionTypeKey = 'EXPENSE') {
    const defaultAccount = accountId || accounts[0]?.id || ''
    const defaultCategory = categories.find((c) => c.type === defaultType)?.id || ''
    setEditingTx(null)
    setForm({
      type: defaultType,
      accountId: defaultAccount,
      categoryId: defaultCategory,
      amount: '',
      date: getCurrentIsoDate(),
      description: '',
      ministryId: '',
      personId: '',
      isReconciled: false,
      receiptUrl: '',
      notes: '',
    })
    setFeedback(null)
    setModalOpen(true)
  }

  function openEditModal(tx: TransactionItem) {
    setEditingTx(tx)
    setForm({
      type: tx.type,
      accountId: tx.accountId,
      categoryId: tx.categoryId,
      amount: String(tx.amount),
      date: tx.date,
      description: tx.description,
      ministryId: tx.ministryId ?? '',
      personId: tx.personId ?? '',
      isReconciled: tx.isReconciled,
      receiptUrl: tx.receiptUrl ?? '',
      notes: tx.notes ?? '',
    })
    setFeedback(null)
    setModalOpen(true)
  }

  function invalidateTreasuryData() {
    queryClient.invalidateQueries({ queryKey: ['treasury-transactions'] })
    queryClient.invalidateQueries({ queryKey: ['treasury-tithes'] })
    queryClient.invalidateQueries({ queryKey: ['treasury-named-offerings'] })
    queryClient.invalidateQueries({ queryKey: ['treasury-reports'] })
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const amount = Number(form.amount.replace(',', '.'))
      const payload = {
        branchId,
        accountId: form.accountId,
        categoryId: form.categoryId,
        type: form.type,
        amount,
        date: form.date,
        description: form.description.trim(),
        ministryId: form.ministryId || null,
        personId: form.personId || null,
        isReconciled: form.isReconciled,
        receiptUrl: form.receiptUrl.trim() || null,
        notes: form.notes.trim() || null,
      }
      return editingTx
        ? api.patch(`/treasury/transactions/${editingTx.id}`, payload)
        : api.post('/treasury/transactions', payload)
    },
    onSuccess: () => {
      invalidateTreasuryData()
      setModalOpen(false)
      setEditingTx(null)
      setFeedback({
        type: 'success',
        message: editingTx
          ? 'Lancamento atualizado com sucesso.'
          : 'Lancamento registrado com sucesso.',
      })
    },
    onError: (err) => setFeedback({ type: 'error', message: getApiErrorMessage(err) }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/treasury/transactions/${id}`),
    onSuccess: () => {
      invalidateTreasuryData()
      setFeedback({ type: 'success', message: 'Lancamento excluido com sucesso.' })
    },
    onError: (err) => setFeedback({ type: 'error', message: getApiErrorMessage(err) }),
  })

  function handleClearFilters() {
    setSearch('')
    setAccountId('')
    setCategoryId('')
    setMinistryId('')
    setTypeFilter('')
    setReconciledFilter('')
    setDateFrom('')
    setDateTo('')
  }

  function handleCurrentMonthFilter() {
    const range = getMonthDateRange(getCurrentMonthRef())
    setDateFrom(range.dateFrom)
    setDateTo(range.dateTo)
  }

  const data = transactionsQuery.data
  const items = data?.items ?? []
  const summary = data?.summary ?? { incomeTotal: 0, expenseTotal: 0, balance: 0, count: 0 }
  const accountBalances = data?.accountBalances ?? []
  const pagination = data?.pagination ?? { page: 1, pageSize: 20, total: 0, totalPages: 1 }

  const hasAccountsAndCategories = accounts.length > 0 && categories.length > 0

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

      {!hasAccountsAndCategories && lookups && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="text-sm">
              <p className="font-semibold text-foreground">
                Cadastre ao menos uma conta bancaria e categorias para registrar lancamentos
              </p>
              <p className="text-muted-foreground">
                Configure as contas e o plano de contas na aba Contas e categorias.
              </p>
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={onGoToConfig}>
              Ir para Contas e categorias
            </Button>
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

      {/* Saldos por Conta */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-foreground">Saldo atual das contas</h2>
            <p className="text-xs text-muted-foreground">
              Calculado a partir do saldo inicial + entradas - saidas registradas em cada conta.
            </p>
          </div>
          <div className="rounded-full border border-border/60 bg-surface/80 px-4 py-1.5 text-sm font-semibold">
            Consolidado ativo:{' '}
            <span
              className={
                (data?.totalAccountsBalance ?? 0) >= 0 ? 'text-success' : 'text-destructive'
              }
            >
              {formatCurrency(data?.totalAccountsBalance ?? 0)}
            </span>
          </div>
        </div>

        {accountBalances.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {accountBalances.map((acc) => {
              const isSelected = accountId === acc.id
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => setAccountId(isSelected ? '' : acc.id)}
                  className={`text-left transition-all rounded-2xl border p-4 shadow-sm ${
                    isSelected
                      ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                      : 'border-border/60 bg-surface/80 hover:border-primary/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">{acc.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {acc.bank || 'Conta interna'}
                        {acc.accountNumber ? ` · ${acc.accountNumber}` : ''}
                      </p>
                    </div>
                    <Badge variant={acc.isActive ? 'success' : 'warning'}>
                      {acc.isActive ? 'Ativa' : 'Inativa'}
                    </Badge>
                  </div>
                  <p
                    className={`mt-3 text-xl font-bold tracking-tight ${
                      acc.currentBalance >= 0 ? 'text-foreground' : 'text-destructive'
                    }`}
                  >
                    {formatCurrency(acc.currentBalance)}
                  </p>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span className="text-success">+{formatCurrency(acc.incomeTotal)}</span>
                    <span className="text-destructive">-{formatCurrency(acc.expenseTotal)}</span>
                  </div>
                </button>
              )
            })}
          </div>
        ) : (
          <Card>
            <CardContent className="p-4 text-sm text-muted-foreground">
              Nenhuma conta bancaria cadastrada nesta filial.
            </CardContent>
          </Card>
        )}
      </div>

      {/* KPIs do Período Filtrado */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Entradas no periodo
              </p>
              <p className="mt-1 text-2xl font-bold text-success">
                {formatCurrency(summary.incomeTotal)}
              </p>
            </div>
            <div className="rounded-2xl bg-success/10 p-3 text-success">
              <ArrowUpCircle className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Saidas no periodo
              </p>
              <p className="mt-1 text-2xl font-bold text-destructive">
                {formatCurrency(summary.expenseTotal)}
              </p>
            </div>
            <div className="rounded-2xl bg-destructive/10 p-3 text-destructive">
              <ArrowDownCircle className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Resultado do periodo
              </p>
              <p
                className={`mt-1 text-2xl font-bold ${
                  summary.balance >= 0 ? 'text-primary' : 'text-destructive'
                }`}
              >
                {formatCurrency(summary.balance)}
              </p>
            </div>
            <div className="rounded-2xl bg-primary/10 p-3 text-primary">
              <Wallet className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Lancamentos filtrados
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground">{summary.count}</p>
            </div>
            <div className="rounded-2xl bg-secondary p-3 text-muted-foreground">
              <Landmark className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filtros e Tabela */}
      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Filter className="h-5 w-5 text-primary" />
              Movimentacoes financeiras
            </CardTitle>
            <CardDescription>
              Consulte, filtre, edite e cadastre entradas e saidas da filial.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!hasAccountsAndCategories}
              onClick={() => openCreateModal('INCOME')}
            >
              <Plus className="h-4 w-4 text-success" />
              Nova entrada
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!hasAccountsAndCategories}
              onClick={() => openCreateModal('EXPENSE')}
            >
              <Plus className="h-4 w-4" />
              Novo lancamento
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Barra de Filtros */}
          <div className="grid gap-3 rounded-2xl border border-border/60 bg-surface/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="tx-search">Buscar</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="tx-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Descricao, observacao, categoria, ministerio..."
                  className="pl-10"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="tx-filter-date-from">Data inicial</Label>
              <Input
                id="tx-filter-date-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="tx-filter-date-to">Data final</Label>
              <Input
                id="tx-filter-date-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="tx-filter-account">Conta bancaria</Label>
              <Select
                id="tx-filter-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                <option value="">Todas as contas</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="tx-filter-type">Tipo</Label>
              <Select
                id="tx-filter-type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as '' | TransactionTypeKey)}
              >
                <option value="">Todos os tipos</option>
                <option value="INCOME">{labels.tipoTransacao.INCOME}</option>
                <option value="EXPENSE">{labels.tipoTransacao.EXPENSE}</option>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="tx-filter-category">Categoria</Label>
              <Select
                id="tx-filter-category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                <option value="">Todas as categorias</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name} ({labels.tipoTransacao[cat.type]})
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="tx-filter-ministry">Ministerio</Label>
              <Select
                id="tx-filter-ministry"
                value={ministryId}
                onChange={(e) => setMinistryId(e.target.value)}
              >
                <option value="">Todos os ministerios</option>
                {ministries.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="tx-filter-reconciled">Conciliacao</Label>
              <Select
                id="tx-filter-reconciled"
                value={reconciledFilter}
                onChange={(e) => setReconciledFilter(e.target.value as '' | 'true' | 'false')}
              >
                <option value="">Todos</option>
                <option value="true">Conciliados</option>
                <option value="false">Nao conciliados</option>
              </Select>
            </div>

            <div className="flex flex-wrap items-end gap-2 sm:col-span-3">
              <Button type="button" size="sm" variant="outline" onClick={handleCurrentMonthFilter}>
                Mes atual
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={handleClearFilters}>
                <RotateCcw className="h-3.5 w-3.5" />
                Limpar filtros
              </Button>
            </div>
          </div>

          {/* Tabela */}
          {transactionsQuery.isLoading ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Carregando lancamentos...
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/70 py-12 text-center">
              <p className="text-sm font-medium text-foreground">
                Nenhum lancamento encontrado para os filtros aplicados.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Ajuste o periodo/filtros ou registre um novo lancamento acima.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border/60">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-border/60 bg-surface/80 text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Data</th>
                    <th className="px-4 py-3 font-semibold">Descricao / Origem</th>
                    <th className="px-4 py-3 font-semibold">Conta</th>
                    <th className="px-4 py-3 font-semibold">Categoria / Ministerio</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 text-right font-semibold">Valor</th>
                    <th className="px-4 py-3 text-right font-semibold">Acoes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50 bg-card">
                  {items.map((tx) => (
                    <tr key={tx.id} className="hover:bg-surface/60 transition-colors">
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-medium text-muted-foreground">
                        {formatIsoDateBr(tx.date)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-foreground">{tx.description}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <Badge variant={tx.type === 'INCOME' ? 'success' : 'destructive'}>
                            {labels.tipoTransacao[tx.type]}
                          </Badge>
                          {tx.tithe && <Badge variant="info">Dizimo {tx.tithe.monthRef}</Badge>}
                          {tx.namedOffering && (
                            <Badge variant="info">Oferta: {tx.namedOffering.offeringName}</Badge>
                          )}
                          {tx.contract && <Badge variant="secondary">Contrato</Badge>}
                          {tx.person && (
                            <span className="text-xs text-muted-foreground">
                              {tx.person.fullName}
                            </span>
                          )}
                        </div>
                        {tx.notes && (
                          <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                            {tx.notes}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-foreground">
                        {tx.account.name}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          <Badge variant="outline">{tx.category.name}</Badge>
                          {tx.ministry && <Badge variant="secondary">{tx.ministry.name}</Badge>}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {tx.isReconciled ? (
                          <Badge variant="success" className="gap-1">
                            <CheckCircle2 className="h-3 w-3" />
                            Conciliado
                          </Badge>
                        ) : (
                          <Badge variant="warning" className="gap-1">
                            <Clock className="h-3 w-3" />
                            Pendente
                          </Badge>
                        )}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-3 text-right font-semibold ${
                          tx.type === 'INCOME' ? 'text-success' : 'text-destructive'
                        }`}
                      >
                        {tx.type === 'INCOME' ? '+' : '-'} {formatCurrency(tx.amount)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {tx.isLockedByReconciliation ? (
                          <span
                            title="Efetivado via conciliacao bancaria"
                            className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                          >
                            <Lock className="h-3.5 w-3.5" />
                            Bloqueado
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              title="Editar lancamento"
                              onClick={() => openEditModal(tx)}
                            >
                              <Edit3 className="h-4 w-4" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-destructive hover:bg-destructive/10"
                              title="Excluir lancamento"
                              disabled={deleteMutation.isPending}
                              onClick={() => {
                                const extraWarn = tx.tithe
                                  ? ' Isso tambem removera o registro de dizimo vinculado.'
                                  : tx.namedOffering
                                    ? ' Isso tambem removera o registro de oferta nominal vinculado.'
                                    : ''
                                if (
                                  window.confirm(
                                    `Excluir o lancamento "${tx.description}"?${extraWarn}`,
                                  )
                                ) {
                                  deleteMutation.mutate(tx.id)
                                }
                              }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Paginacao */}
          {pagination.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-muted-foreground">
              <span>
                Mostrando {items.length} de {pagination.total} lancamentos (Pagina {pagination.page}{' '}
                de {pagination.totalPages})
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Anterior
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                >
                  Proxima
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal Criar / Editar Lançamento */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[1.5rem] border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-border/60 pb-4">
              <div>
                <h3 className="text-lg font-semibold text-foreground">
                  {editingTx ? 'Editar lancamento' : 'Novo lancamento financeiro'}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Preencha os dados da movimentacao bancaria ou de caixa.
                </p>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => setModalOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                saveMutation.mutate()
              }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="modal-tx-type">Tipo de operacao</Label>
                  <Select
                    id="modal-tx-type"
                    value={form.type}
                    disabled={Boolean(editingTx?.tithe || editingTx?.namedOffering)}
                    onChange={(e) => {
                      const nextType = e.target.value as TransactionTypeKey
                      const firstCat = categories.find((c) => c.type === nextType)?.id ?? ''
                      setForm((prev) => ({ ...prev, type: nextType, categoryId: firstCat }))
                    }}
                  >
                    <option value="INCOME">{labels.tipoTransacao.INCOME}</option>
                    <option value="EXPENSE">{labels.tipoTransacao.EXPENSE}</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="modal-tx-date">Data</Label>
                  <Input
                    id="modal-tx-date"
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="modal-tx-desc">Descricao</Label>
                  <Input
                    id="modal-tx-desc"
                    required
                    minLength={2}
                    maxLength={200}
                    value={form.description}
                    onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder="Ex.: Conta de energia eletrica, Oferta culto de domingo..."
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="modal-tx-amount">Valor (R$)</Label>
                  <Input
                    id="modal-tx-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={form.amount}
                    onChange={(e) => setForm((prev) => ({ ...prev, amount: e.target.value }))}
                    placeholder="0,00"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="modal-tx-account">Conta bancaria</Label>
                  <Select
                    id="modal-tx-account"
                    required
                    value={form.accountId}
                    onChange={(e) => setForm((prev) => ({ ...prev, accountId: e.target.value }))}
                  >
                    <option value="">Selecione a conta</option>
                    {editingTx && !accounts.some((acc) => acc.id === editingTx.accountId) && (
                      <option value={editingTx.accountId}>
                        {editingTx.account.name} (Inativa)
                      </option>
                    )}
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="modal-tx-category">Categoria</Label>
                  <Select
                    id="modal-tx-category"
                    required
                    value={form.categoryId}
                    onChange={(e) => setForm((prev) => ({ ...prev, categoryId: e.target.value }))}
                  >
                    <option value="">Selecione a categoria</option>
                    {formCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="modal-tx-ministry">
                    Ministerio {form.type === 'EXPENSE' ? '(recomendado para saidas)' : '(opcional)'}
                  </Label>
                  <Select
                    id="modal-tx-ministry"
                    value={form.ministryId}
                    onChange={(e) => setForm((prev) => ({ ...prev, ministryId: e.target.value }))}
                  >
                    <option value="">Sem ministerio</option>
                    {editingTx?.ministry &&
                      !ministries.some((m) => m.id === editingTx.ministryId) && (
                        <option value={editingTx.ministry.id}>
                          {editingTx.ministry.name} (Inativo)
                        </option>
                      )}
                    {ministries.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="modal-tx-person">Membro / Pessoa (opcional)</Label>
                  <Select
                    id="modal-tx-person"
                    value={form.personId}
                    onChange={(e) => setForm((prev) => ({ ...prev, personId: e.target.value }))}
                  >
                    <option value="">Nenhum</option>
                    {editingTx?.person && !members.some((p) => p.id === editingTx.personId) && (
                      <option value={editingTx.person.id}>
                        {editingTx.person.fullName} (Inativo)
                      </option>
                    )}
                    {members.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="modal-tx-receipt">URL do comprovante (opcional)</Label>
                  <Input
                    id="modal-tx-receipt"
                    value={form.receiptUrl}
                    onChange={(e) => setForm((prev) => ({ ...prev, receiptUrl: e.target.value }))}
                    placeholder="https://..."
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="modal-tx-notes">Observacoes</Label>
                  <Textarea
                    id="modal-tx-notes"
                    rows={3}
                    className="min-h-[4.5rem]"
                    value={form.notes}
                    onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                    placeholder="Detalhes adicionais do lancamento..."
                  />
                </div>

                <label className="flex items-center gap-2 text-sm text-foreground sm:col-span-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-input accent-primary"
                    checked={form.isReconciled}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, isReconciled: e.target.checked }))
                    }
                  />
                  Marcar como conciliado manualmente
                </label>
              </div>

              <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
                <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                  Cancelar
                </Button>
                <Button type="submit" loading={saveMutation.isPending}>
                  {editingTx ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  {editingTx ? 'Salvar alteracoes' : 'Registrar lancamento'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
