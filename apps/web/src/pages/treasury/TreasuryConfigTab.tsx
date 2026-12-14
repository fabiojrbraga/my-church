import { useState } from 'react'
import axios from 'axios'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { labels } from '@my-church/shared'
import { Building, ExternalLink, Landmark, Plus, Power, Save, Tags, Trash2 } from 'lucide-react'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import type {
  BranchOption,
  ExpenseReportGroupKey,
  FinancialAccountRecord,
  TransactionCategoryRecord,
  TransactionTypeKey,
} from './types'

interface TreasuryConfigTabProps {
  branchId: string
  branches: BranchOption[]
  canManageAllBranches: boolean
  onBranchChange: (branchId: string) => void
  onUpdated: () => void
}

type FeedbackMessage = { type: 'success' | 'error'; message: string }

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

function getErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message ?? 'Nao foi possivel concluir a operacao.'
  }
  return 'Nao foi possivel concluir a operacao.'
}

export function TreasuryConfigTab({
  branchId,
  branches,
  canManageAllBranches,
  onBranchChange,
  onUpdated,
}: TreasuryConfigTabProps) {
  const queryClient = useQueryClient()
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

  // Account form state
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null)
  const [accName, setAccName] = useState('')
  const [accBank, setAccBank] = useState('')
  const [accAgency, setAccAgency] = useState('')
  const [accNumber, setAccNumber] = useState('')
  const [accInitialBalance, setAccInitialBalance] = useState('0')

  // Category form state
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null)
  const [catName, setCatName] = useState('')
  const [catType, setCatType] = useState<TransactionTypeKey>('INCOME')
  const [catExpenseGroup, setCatExpenseGroup] = useState<ExpenseReportGroupKey>('EVENTUAL')
  const [catShowInReport, setCatShowInReport] = useState(true)
  const [catIsAnalytical, setCatIsAnalytical] = useState(false)

  const accountsQuery = useQuery({
    queryKey: ['treasury-accounts', branchId],
    enabled: Boolean(branchId),
    queryFn: () =>
      api
        .get<{ items: FinancialAccountRecord[] }>('/treasury/accounts', { params: { branchId } })
        .then((r) => r.data.items),
  })

  const categoriesQuery = useQuery({
    queryKey: ['treasury-categories', branchId],
    enabled: Boolean(branchId),
    queryFn: () =>
      api
        .get<{ items: TransactionCategoryRecord[] }>('/treasury/categories', {
          params: { branchId },
        })
        .then((r) => r.data.items),
  })

  function resetAccountForm() {
    setEditingAccountId(null)
    setAccName('')
    setAccBank('')
    setAccAgency('')
    setAccNumber('')
    setAccInitialBalance('0')
  }

  function resetCategoryForm() {
    setEditingCategoryId(null)
    setCatName('')
    setCatType('INCOME')
    setCatExpenseGroup('EVENTUAL')
    setCatShowInReport(true)
    setCatIsAnalytical(false)
  }

  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: ['treasury-accounts', branchId] })
    queryClient.invalidateQueries({ queryKey: ['treasury-categories', branchId] })
    queryClient.invalidateQueries({ queryKey: ['treasury-lookups'] })
    onUpdated()
  }

  const saveAccountMutation = useMutation({
    mutationFn: () => {
      const payload = {
        branchId,
        name: accName.trim(),
        bank: accBank.trim() || null,
        agency: accAgency.trim() || null,
        accountNumber: accNumber.trim() || null,
        initialBalance: Number(accInitialBalance.replace(',', '.')) || 0,
        isActive: true,
      }
      return editingAccountId
        ? api.put(`/treasury/accounts/${editingAccountId}`, payload)
        : api.post('/treasury/accounts', payload)
    },
    onSuccess: () => {
      invalidateAll()
      resetAccountForm()
      setFeedback({ type: 'success', message: 'Conta bancaria salva com sucesso.' })
    },
    onError: (err) => setFeedback({ type: 'error', message: getErrorMessage(err) }),
  })

  const toggleAccountMutation = useMutation({
    mutationFn: (acc: FinancialAccountRecord) =>
      api.patch(`/treasury/accounts/${acc.id}/status`, { isActive: !acc.isActive }),
    onSuccess: () => invalidateAll(),
    onError: (err) => setFeedback({ type: 'error', message: getErrorMessage(err) }),
  })

  const deleteAccountMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/treasury/accounts/${id}`),
    onSuccess: () => {
      invalidateAll()
      setFeedback({ type: 'success', message: 'Conta bancaria excluida.' })
    },
    onError: (err) => setFeedback({ type: 'error', message: getErrorMessage(err) }),
  })

  const saveCategoryMutation = useMutation({
    mutationFn: () => {
      const payload = {
        branchId,
        name: catName.trim(),
        type: catType,
        expenseGroup: catType === 'EXPENSE' ? catExpenseGroup : 'EVENTUAL',
        showInOfficialReport: catShowInReport,
        isAnalyticalInReport: catType === 'INCOME' ? catIsAnalytical : false,
      }
      return editingCategoryId
        ? api.put(`/treasury/categories/${editingCategoryId}`, payload)
        : api.post('/treasury/categories', payload)
    },
    onSuccess: () => {
      invalidateAll()
      resetCategoryForm()
      setFeedback({ type: 'success', message: 'Categoria salva com sucesso.' })
    },
    onError: (err) => setFeedback({ type: 'error', message: getErrorMessage(err) }),
  })

  const deleteCategoryMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/treasury/categories/${id}`),
    onSuccess: () => {
      invalidateAll()
      setFeedback({ type: 'success', message: 'Categoria excluida.' })
    },
    onError: (err) => setFeedback({ type: 'error', message: getErrorMessage(err) }),
  })

  const accounts = accountsQuery.data ?? []
  const categories = categoriesQuery.data ?? []

  return (
    <div className="space-y-6">
      {canManageAllBranches && (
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
              {branches.map((branch) => (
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
          className={`rounded-[1.25rem] border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-success/20 bg-success/10 text-success'
              : 'border-destructive/20 bg-destructive/10 text-destructive'
          }`}
        >
          {feedback.message}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        {/* Contas Bancárias */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Landmark className="h-5 w-5 text-primary" />
              Contas bancarias ({accounts.length})
            </CardTitle>
            <CardDescription>
              Cadastre as contas correntes ou caixas usados para importar OFX e conciliar.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <form
              className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault()
                setFeedback(null)
                saveAccountMutation.mutate()
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="acc-name">Nome da conta</Label>
                  <Input
                    id="acc-name"
                    required
                    minLength={2}
                    value={accName}
                    onChange={(e) => setAccName(e.target.value)}
                    placeholder="Ex.: Banco do Brasil - Conta Principal"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="acc-bank">Banco</Label>
                  <Input
                    id="acc-bank"
                    value={accBank}
                    onChange={(e) => setAccBank(e.target.value)}
                    placeholder="Banco do Brasil / Sicoob"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="acc-balance">Saldo inicial (R$)</Label>
                  <Input
                    id="acc-balance"
                    type="number"
                    step="0.01"
                    value={accInitialBalance}
                    onChange={(e) => setAccInitialBalance(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="acc-agency">Agencia</Label>
                  <Input
                    id="acc-agency"
                    value={accAgency}
                    onChange={(e) => setAccAgency(e.target.value)}
                    placeholder="0001"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="acc-number">Numero da conta</Label>
                  <Input
                    id="acc-number"
                    value={accNumber}
                    onChange={(e) => setAccNumber(e.target.value)}
                    placeholder="12345-6"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                {editingAccountId && (
                  <Button type="button" size="sm" variant="secondary" onClick={resetAccountForm}>
                    Cancelar
                  </Button>
                )}
                <Button type="submit" size="sm" loading={saveAccountMutation.isPending}>
                  {editingAccountId ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  {editingAccountId ? 'Atualizar conta' : 'Adicionar conta'}
                </Button>
              </div>
            </form>

            <div className="space-y-2.5">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-surface/75 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-foreground">{acc.name}</p>
                      <Badge variant={acc.isActive ? 'success' : 'warning'}>
                        {acc.isActive ? 'Ativa' : 'Inativa'}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {[
                        acc.bank,
                        acc.agency ? `Ag. ${acc.agency}` : null,
                        acc.accountNumber ? `Cc. ${acc.accountNumber}` : null,
                        `Saldo inicial: ${currencyFormatter.format(acc.initialBalance)}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingAccountId(acc.id)
                        setAccName(acc.name)
                        setAccBank(acc.bank ?? '')
                        setAccAgency(acc.agency ?? '')
                        setAccNumber(acc.accountNumber ?? '')
                        setAccInitialBalance(String(acc.initialBalance))
                      }}
                    >
                      Editar
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => toggleAccountMutation.mutate(acc)}
                    >
                      <Power className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9 text-destructive hover:bg-destructive/10"
                      disabled={!acc.canDelete}
                      onClick={() => {
                        if (window.confirm(`Excluir a conta "${acc.name}"?`)) {
                          deleteAccountMutation.mutate(acc.id)
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Categorias / Plano de Contas */}
        <Card>
          <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Tags className="h-5 w-5 text-primary" />
                Plano de contas / Categorias ({categories.length})
              </CardTitle>
              <CardDescription>
                Operacoes de Entrada (Credito) e Saida (Debito) usadas na conciliacao.
              </CardDescription>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link to="/ministerios">
                Ministerios
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>

          <CardContent className="space-y-5">
            <form
              className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault()
                setFeedback(null)
                saveCategoryMutation.mutate()
              }}
            >
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
                <div className="space-y-1.5">
                  <Label htmlFor="cat-name">Nome da categoria / operacao</Label>
                  <Input
                    id="cat-name"
                    required
                    minLength={2}
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    placeholder="Ex.: Dizimos, Ofertas, Energia Eletrica, Missoes"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cat-type">Tipo</Label>
                  <Select
                    id="cat-type"
                    value={catType}
                    onChange={(e) => setCatType(e.target.value as TransactionTypeKey)}
                  >
                    <option value="INCOME">{labels.tipoTransacao.INCOME}</option>
                    <option value="EXPENSE">{labels.tipoTransacao.EXPENSE}</option>
                  </Select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {catType === 'EXPENSE' ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="cat-expense-group">Grupo no relatorio oficial</Label>
                    <Select
                      id="cat-expense-group"
                      value={catExpenseGroup}
                      onChange={(e) => setCatExpenseGroup(e.target.value as ExpenseReportGroupKey)}
                    >
                      <option value="EVENTUAL">Saidas Eventuais</option>
                      <option value="REGULAR">Saidas Regulares</option>
                    </Select>
                  </div>
                ) : (
                  <label className="flex items-center gap-2 rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-xs font-medium text-foreground">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-border"
                      checked={catIsAnalytical}
                      onChange={(e) => setCatIsAnalytical(e.target.checked)}
                    />
                    Detalhar lancamentos individuais no PDF oficial
                  </label>
                )}

                <label className="flex items-center gap-2 rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-border"
                    checked={catShowInReport}
                    onChange={(e) => setCatShowInReport(e.target.checked)}
                  />
                  Exibir no relatorio oficial
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                {editingCategoryId && (
                  <Button type="button" size="sm" variant="secondary" onClick={resetCategoryForm}>
                    Cancelar
                  </Button>
                )}
                <Button type="submit" size="sm" loading={saveCategoryMutation.isPending}>
                  {editingCategoryId ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  {editingCategoryId ? 'Atualizar categoria' : 'Adicionar categoria'}
                </Button>
              </div>
            </form>

            <div className="max-h-[28rem] space-y-2 overflow-y-auto pr-1">
              {categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 bg-surface/75 px-4 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <Badge variant={cat.type === 'INCOME' ? 'success' : 'destructive'}>
                      {labels.tipoTransacao[cat.type]}
                    </Badge>
                    <p className="truncate text-sm font-semibold text-foreground">{cat.name}</p>
                    {cat.type === 'EXPENSE' && (
                      <Badge variant="outline">
                        {cat.expenseGroup === 'REGULAR' ? 'Regular' : 'Eventual'}
                      </Badge>
                    )}
                    {cat.type === 'INCOME' && cat.isAnalyticalInReport && (
                      <Badge variant="secondary">Analitico PDF</Badge>
                    )}
                    {cat.showInOfficialReport === false && (
                      <Badge variant="warning">Oculto PDF</Badge>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingCategoryId(cat.id)
                        setCatName(cat.name)
                        setCatType(cat.type)
                        setCatExpenseGroup(cat.expenseGroup ?? 'EVENTUAL')
                        setCatShowInReport(cat.showInOfficialReport ?? true)
                        setCatIsAnalytical(cat.isAnalyticalInReport ?? false)
                      }}
                    >
                      Editar
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9 text-destructive hover:bg-destructive/10"
                      disabled={!cat.canDelete}
                      onClick={() => {
                        if (window.confirm(`Excluir a categoria "${cat.name}"?`)) {
                          deleteCategoryMutation.mutate(cat.id)
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
