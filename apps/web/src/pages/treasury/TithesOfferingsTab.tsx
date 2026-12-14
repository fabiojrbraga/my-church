import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Building,
  ChevronLeft,
  ChevronRight,
  Gift,
  HeartHandshake,
  Lock,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  formatCurrency,
  formatIsoDateBr,
  formatMonthRefLabel,
  getApiErrorMessage,
  getCurrentIsoDate,
  getCurrentMonthRef,
  shiftMonthRef,
  type NamedOfferingsListResponse,
  type TithesListResponse,
} from './operationsTypes'
import type { TreasuryLookupsResponse } from './types'

interface TithesOfferingsTabProps {
  branchId: string
  lookups: TreasuryLookupsResponse | undefined
  onBranchChange: (branchId: string) => void
  onGoToConfig: () => void
}

type FeedbackMessage = { type: 'success' | 'error'; message: string }
type SubView = 'tithes' | 'offerings'

export function TithesOfferingsTab({
  branchId,
  lookups,
  onBranchChange,
  onGoToConfig,
}: TithesOfferingsTabProps) {
  const queryClient = useQueryClient()
  const [subView, setSubView] = useState<SubView>('tithes')
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

  // Shared filters
  const [monthRef, setMonthRef] = useState(getCurrentMonthRef())
  const [filterAllMonths, setFilterAllMonths] = useState(false)
  const [filterPersonId, setFilterPersonId] = useState('')
  const [search, setSearch] = useState('')

  // Tithe quick form
  const [tithePersonId, setTithePersonId] = useState('')
  const [titheMonthRef, setTitheMonthRef] = useState(getCurrentMonthRef())
  const [titheAmount, setTitheAmount] = useState('')
  const [titheDate, setTitheDate] = useState(getCurrentIsoDate())
  const [titheAccountId, setTitheAccountId] = useState('')
  const [titheCategoryId, setTitheCategoryId] = useState('')
  const [titheNotes, setTitheNotes] = useState('')

  // Offering quick form
  const [offeringPersonId, setOfferingPersonId] = useState('')
  const [offeringName, setOfferingName] = useState('')
  const [offeringAmount, setOfferingAmount] = useState('')
  const [offeringDate, setOfferingDate] = useState(getCurrentIsoDate())
  const [offeringAccountId, setOfferingAccountId] = useState('')
  const [offeringCategoryId, setOfferingCategoryId] = useState('')
  const [offeringNotes, setOfferingNotes] = useState('')

  const accounts = lookups?.accounts ?? []
  const members = lookups?.members ?? []
  const incomeCategories = useMemo(
    () => (lookups?.categories ?? []).filter((c) => c.type === 'INCOME'),
    [lookups?.categories],
  )

  // Smart defaults when lookups load for the active branch
  useEffect(() => {
    if (!lookups || lookups.activeBranchId !== branchId) return

    const defaultAccount = accounts[0]?.id ?? ''
    const defaultTitheCat =
      incomeCategories.find((c) => /d[ií]zimo/i.test(c.name))?.id ?? incomeCategories[0]?.id ?? ''
    const defaultOfferingCat =
      incomeCategories.find((c) => /oferta/i.test(c.name))?.id ?? incomeCategories[0]?.id ?? ''

    setTitheAccountId((prev) =>
      prev && accounts.some((a) => a.id === prev) ? prev : defaultAccount,
    )
    setTitheCategoryId((prev) =>
      prev && incomeCategories.some((c) => c.id === prev) ? prev : defaultTitheCat,
    )
    setOfferingAccountId((prev) =>
      prev && accounts.some((a) => a.id === prev) ? prev : defaultAccount,
    )
    setOfferingCategoryId((prev) =>
      prev && incomeCategories.some((c) => c.id === prev) ? prev : defaultOfferingCat,
    )
  }, [branchId, lookups, accounts, incomeCategories])

  const effectiveMonthRef = filterAllMonths ? undefined : monthRef

  const tithesQuery = useQuery({
    queryKey: ['treasury-tithes', branchId, effectiveMonthRef ?? 'all', filterPersonId, search.trim()],
    enabled: Boolean(branchId),
    queryFn: () =>
      api
        .get<TithesListResponse>('/treasury/tithes', {
          params: {
            branchId,
            ...(effectiveMonthRef ? { monthRef: effectiveMonthRef } : {}),
            ...(filterPersonId ? { personId: filterPersonId } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
          },
        })
        .then((r) => r.data),
  })

  const offeringsQuery = useQuery({
    queryKey: [
      'treasury-named-offerings',
      branchId,
      effectiveMonthRef ?? 'all',
      filterPersonId,
      search.trim(),
    ],
    enabled: Boolean(branchId),
    queryFn: () =>
      api
        .get<NamedOfferingsListResponse>('/treasury/named-offerings', {
          params: {
            branchId,
            ...(effectiveMonthRef ? { monthRef: effectiveMonthRef } : {}),
            ...(filterPersonId ? { personId: filterPersonId } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
          },
        })
        .then((r) => r.data),
  })

  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: ['treasury-tithes'] })
    queryClient.invalidateQueries({ queryKey: ['treasury-named-offerings'] })
    queryClient.invalidateQueries({ queryKey: ['treasury-transactions'] })
    queryClient.invalidateQueries({ queryKey: ['treasury-reports'] })
  }

  const createTitheMutation = useMutation({
    mutationFn: () =>
      api.post('/treasury/tithes', {
        branchId,
        personId: tithePersonId,
        accountId: titheAccountId,
        categoryId: titheCategoryId,
        monthRef: titheMonthRef,
        amount: Number(titheAmount.replace(',', '.')),
        date: titheDate,
        notes: titheNotes.trim() || null,
      }),
    onSuccess: () => {
      invalidateAll()
      setTithePersonId('')
      setTitheAmount('')
      setTitheNotes('')
      setFeedback({
        type: 'success',
        message: 'Dizimo registrado e lancamento de entrada gerado com sucesso.',
      })
    },
    onError: (err) => setFeedback({ type: 'error', message: getApiErrorMessage(err) }),
  })

  const deleteTitheMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/treasury/tithes/${id}`),
    onSuccess: () => {
      invalidateAll()
      setFeedback({ type: 'success', message: 'Dizimo e lancamento vinculado excluidos.' })
    },
    onError: (err) => setFeedback({ type: 'error', message: getApiErrorMessage(err) }),
  })

  const createOfferingMutation = useMutation({
    mutationFn: () =>
      api.post('/treasury/named-offerings', {
        branchId,
        personId: offeringPersonId,
        accountId: offeringAccountId,
        categoryId: offeringCategoryId,
        offeringName: offeringName.trim(),
        amount: Number(offeringAmount.replace(',', '.')),
        date: offeringDate,
        notes: offeringNotes.trim() || null,
      }),
    onSuccess: () => {
      invalidateAll()
      setOfferingPersonId('')
      setOfferingName('')
      setOfferingAmount('')
      setOfferingNotes('')
      setFeedback({
        type: 'success',
        message: 'Oferta nominal registrada e lancamento de entrada gerado com sucesso.',
      })
    },
    onError: (err) => setFeedback({ type: 'error', message: getApiErrorMessage(err) }),
  })

  const deleteOfferingMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/treasury/named-offerings/${id}`),
    onSuccess: () => {
      invalidateAll()
      setFeedback({ type: 'success', message: 'Oferta nominal e lancamento vinculado excluidos.' })
    },
    onError: (err) => setFeedback({ type: 'error', message: getApiErrorMessage(err) }),
  })

  const tithesData = tithesQuery.data
  const offeringsData = offeringsQuery.data
  const readyToRegister = accounts.length > 0 && incomeCategories.length > 0 && members.length > 0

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

      {lookups && !readyToRegister && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="text-sm">
              <p className="font-semibold text-foreground">
                Pre-requisitos pendentes para lancamento de dizimos e ofertas
              </p>
              <p className="text-muted-foreground">
                Certifique-se de ter ao menos uma conta bancaria ativa, uma categoria de Entrada e
                membros cadastrados na filial.
              </p>
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={onGoToConfig}>
              Configurar contas e categorias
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

      {/* KPIs combinados */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Dizimos ({filterAllMonths ? 'Todos os meses' : formatMonthRefLabel(monthRef)})
              </p>
              <p className="mt-1 text-2xl font-bold text-success">
                {formatCurrency(tithesData?.summary.totalAmount ?? 0)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {tithesData?.summary.count ?? 0} lancamento(s) ·{' '}
                {tithesData?.summary.distinctContributors ?? 0} dizimista(s)
              </p>
            </div>
            <div className="rounded-2xl bg-success/10 p-3 text-success">
              <HeartHandshake className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Ofertas nominais ({filterAllMonths ? 'Todos os meses' : formatMonthRefLabel(monthRef)})
              </p>
              <p className="mt-1 text-2xl font-bold text-primary">
                {formatCurrency(offeringsData?.summary.totalAmount ?? 0)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {offeringsData?.summary.count ?? 0} lancamento(s) ·{' '}
                {offeringsData?.summary.distinctContributors ?? 0} ofertante(s)
              </p>
            </div>
            <div className="rounded-2xl bg-primary/10 p-3 text-primary">
              <Gift className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Total contribuicoes nominais
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground">
                {formatCurrency(
                  (tithesData?.summary.totalAmount ?? 0) +
                    (offeringsData?.summary.totalAmount ?? 0),
                )}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {(tithesData?.summary.count ?? 0) + (offeringsData?.summary.count ?? 0)} registros no
                periodo
              </p>
            </div>
            <div className="rounded-2xl bg-secondary p-3 text-muted-foreground">
              <Users className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Sub-abas + Filtros */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={subView === 'tithes' ? 'default' : 'secondary'}
            onClick={() => setSubView('tithes')}
          >
            <HeartHandshake className="h-4 w-4" />
            Dizimos ({tithesData?.summary.count ?? 0})
          </Button>
          <Button
            type="button"
            variant={subView === 'offerings' ? 'default' : 'secondary'}
            onClick={() => setSubView('offerings')}
          >
            <Gift className="h-4 w-4" />
            Ofertas nominais ({offeringsData?.summary.count ?? 0})
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="icon"
            variant="outline"
            disabled={filterAllMonths}
            onClick={() => setMonthRef((prev) => shiftMonthRef(prev, -1))}
            title="Mes anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Input
            type="month"
            value={monthRef}
            disabled={filterAllMonths}
            onChange={(e) => setMonthRef(e.target.value)}
            className="w-44"
          />
          <Button
            type="button"
            size="icon"
            variant="outline"
            disabled={filterAllMonths}
            onClick={() => setMonthRef((prev) => shiftMonthRef(prev, 1))}
            title="Proximo mes"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant={filterAllMonths ? 'default' : 'outline'}
            onClick={() => setFilterAllMonths((prev) => !prev)}
          >
            {filterAllMonths ? 'Todos os meses' : 'Ver todos os meses'}
          </Button>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[24rem_minmax(0,1fr)]">
        {/* Formulario de Registro Rapido */}
        {subView === 'tithes' ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Plus className="h-4 w-4 text-success" />
                Registrar dizimo
              </CardTitle>
              <CardDescription>
                Gera automaticamente o lancamento de Entrada vinculado ao membro.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-3.5"
                onSubmit={(e) => {
                  e.preventDefault()
                  setFeedback(null)
                  createTitheMutation.mutate()
                }}
              >
                <div className="space-y-1.5">
                  <Label htmlFor="tithe-person">Membro / Contribuinte</Label>
                  <Select
                    id="tithe-person"
                    required
                    value={tithePersonId}
                    onChange={(e) => setTithePersonId(e.target.value)}
                  >
                    <option value="">Selecione o membro</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="tithe-month">Mes referencia</Label>
                    <Input
                      id="tithe-month"
                      type="month"
                      required
                      value={titheMonthRef}
                      onChange={(e) => setTitheMonthRef(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tithe-date">Data recebimento</Label>
                    <Input
                      id="tithe-date"
                      type="date"
                      required
                      value={titheDate}
                      onChange={(e) => setTitheDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tithe-amount">Valor (R$)</Label>
                  <Input
                    id="tithe-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={titheAmount}
                    onChange={(e) => setTitheAmount(e.target.value)}
                    placeholder="0,00"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tithe-account">Conta bancaria / Caixa</Label>
                  <Select
                    id="tithe-account"
                    required
                    value={titheAccountId}
                    onChange={(e) => setTitheAccountId(e.target.value)}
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
                  <Label htmlFor="tithe-category">Categoria de entrada</Label>
                  <Select
                    id="tithe-category"
                    required
                    value={titheCategoryId}
                    onChange={(e) => setTitheCategoryId(e.target.value)}
                  >
                    <option value="">Selecione a categoria</option>
                    {incomeCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tithe-notes">Observacoes (opcional)</Label>
                  <Input
                    id="tithe-notes"
                    value={titheNotes}
                    onChange={(e) => setTitheNotes(e.target.value)}
                    placeholder="Ex.: PIX, envelope culto domingo..."
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={!readyToRegister}
                  loading={createTitheMutation.isPending}
                >
                  <Plus className="h-4 w-4" />
                  Lancar dizimo
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Plus className="h-4 w-4 text-primary" />
                Registrar oferta nominal
              </CardTitle>
              <CardDescription>
                Identifique o ofertante e a campanha/finalidade da oferta.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-3.5"
                onSubmit={(e) => {
                  e.preventDefault()
                  setFeedback(null)
                  createOfferingMutation.mutate()
                }}
              >
                <div className="space-y-1.5">
                  <Label htmlFor="offering-person">Membro / Ofertante</Label>
                  <Select
                    id="offering-person"
                    required
                    value={offeringPersonId}
                    onChange={(e) => setOfferingPersonId(e.target.value)}
                  >
                    <option value="">Selecione o membro</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="offering-name">Nome da oferta / Campanha</Label>
                  <Input
                    id="offering-name"
                    required
                    minLength={2}
                    maxLength={150}
                    value={offeringName}
                    onChange={(e) => setOfferingName(e.target.value)}
                    placeholder="Ex.: Campanha de Missoes, Construcao, Primicias"
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="offering-amount">Valor (R$)</Label>
                    <Input
                      id="offering-amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={offeringAmount}
                      onChange={(e) => setOfferingAmount(e.target.value)}
                      placeholder="0,00"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="offering-date">Data</Label>
                    <Input
                      id="offering-date"
                      type="date"
                      required
                      value={offeringDate}
                      onChange={(e) => setOfferingDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="offering-account">Conta bancaria / Caixa</Label>
                  <Select
                    id="offering-account"
                    required
                    value={offeringAccountId}
                    onChange={(e) => setOfferingAccountId(e.target.value)}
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
                  <Label htmlFor="offering-category">Categoria de entrada</Label>
                  <Select
                    id="offering-category"
                    required
                    value={offeringCategoryId}
                    onChange={(e) => setOfferingCategoryId(e.target.value)}
                  >
                    <option value="">Selecione a categoria</option>
                    {incomeCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="offering-notes">Observacoes (opcional)</Label>
                  <Input
                    id="offering-notes"
                    value={offeringNotes}
                    onChange={(e) => setOfferingNotes(e.target.value)}
                    placeholder="Ex.: Transferencia PIX..."
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={!readyToRegister}
                  loading={createOfferingMutation.isPending}
                >
                  <Plus className="h-4 w-4" />
                  Lancar oferta nominal
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Historico */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {subView === 'tithes' ? 'Historico de dizimos' : 'Historico de ofertas nominais'}
            </CardTitle>
            <CardDescription>
              Filtre por membro ou termo de busca para consultar o historico.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    subView === 'tithes'
                      ? 'Buscar por membro ou observacao...'
                      : 'Buscar por membro ou campanha...'
                  }
                  className="pl-10"
                />
              </div>
              <Select
                value={filterPersonId}
                onChange={(e) => setFilterPersonId(e.target.value)}
              >
                <option value="">Todos os membros</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName}
                  </option>
                ))}
              </Select>
            </div>

            {subView === 'tithes' ? (
              tithesQuery.isLoading ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  Carregando dizimos...
                </div>
              ) : (tithesData?.items.length ?? 0) === 0 ? (
                <div className="rounded-2xl border border-dashed border-border/70 py-10 text-center text-sm text-muted-foreground">
                  Nenhum dizimo registrado para o filtro selecionado.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-border/60">
                  <table className="w-full min-w-[600px] text-left text-sm">
                    <thead className="border-b border-border/60 bg-surface/80 text-xs uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Membro</th>
                        <th className="px-4 py-3 font-semibold">Ref. / Data</th>
                        <th className="px-4 py-3 font-semibold">Conta / Categoria</th>
                        <th className="px-4 py-3 text-right font-semibold">Valor</th>
                        <th className="px-4 py-3 text-right font-semibold">Acoes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50 bg-card">
                      {tithesData!.items.map((item) => (
                        <tr key={item.id} className="hover:bg-surface/60">
                          <td className="px-4 py-3">
                            <p className="font-medium text-foreground">{item.person.fullName}</p>
                            {item.notes && (
                              <p className="text-xs text-muted-foreground">{item.notes}</p>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs">
                            <Badge variant="info">{item.monthRef}</Badge>
                            <p className="mt-1 text-muted-foreground">
                              {formatIsoDateBr(item.date)}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">
                            <p className="font-medium text-foreground">{item.account.name}</p>
                            <p>{item.category.name}</p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-success">
                            {formatCurrency(item.amount)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            {item.isLockedByReconciliation ? (
                              <span
                                title="Efetivado via conciliacao bancaria"
                                className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                              >
                                <Lock className="h-3.5 w-3.5" />
                              </span>
                            ) : (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-destructive hover:bg-destructive/10"
                                disabled={deleteTitheMutation.isPending}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Excluir o dizimo de ${item.person.fullName} (${formatCurrency(item.amount)})? O lancamento financeiro vinculado tambem sera removido.`,
                                    )
                                  ) {
                                    deleteTitheMutation.mutate(item.id)
                                  }
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : offeringsQuery.isLoading ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                Carregando ofertas nominais...
              </div>
            ) : (offeringsData?.items.length ?? 0) === 0 ? (
              <div className="rounded-2xl border border-dashed border-border/70 py-10 text-center text-sm text-muted-foreground">
                Nenhuma oferta nominal registrada para o filtro selecionado.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-border/60">
                <table className="w-full min-w-[600px] text-left text-sm">
                  <thead className="border-b border-border/60 bg-surface/80 text-xs uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Ofertante / Campanha</th>
                      <th className="px-4 py-3 font-semibold">Data</th>
                      <th className="px-4 py-3 font-semibold">Conta / Categoria</th>
                      <th className="px-4 py-3 text-right font-semibold">Valor</th>
                      <th className="px-4 py-3 text-right font-semibold">Acoes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50 bg-card">
                    {offeringsData!.items.map((item) => (
                      <tr key={item.id} className="hover:bg-surface/60">
                        <td className="px-4 py-3">
                          <p className="font-medium text-foreground">{item.person.fullName}</p>
                          <Badge variant="secondary" className="mt-1">
                            {item.offeringName}
                          </Badge>
                          {item.notes && (
                            <p className="mt-1 text-xs text-muted-foreground">{item.notes}</p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                          {formatIsoDateBr(item.date)}
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">
                          <p className="font-medium text-foreground">{item.account.name}</p>
                          <p>{item.category.name}</p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-primary">
                          {formatCurrency(item.amount)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {item.isLockedByReconciliation ? (
                            <span
                              title="Efetivado via conciliacao bancaria"
                              className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                            >
                              <Lock className="h-3.5 w-3.5" />
                            </span>
                          ) : (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-destructive hover:bg-destructive/10"
                              disabled={deleteOfferingMutation.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Excluir a oferta "${item.offeringName}" de ${item.person.fullName}? O lancamento financeiro vinculado tambem sera removido.`,
                                  )
                                ) {
                                  deleteOfferingMutation.mutate(item.id)
                                }
                              }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
