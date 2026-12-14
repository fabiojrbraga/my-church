import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BarChart3,
  Building,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FileDown,
  Layers,
  Lock,
  LockOpen,
  Scale,
  X,
} from 'lucide-react'
import { api } from '@/lib/api'
import { useBranding } from '@/components/BrandingProvider'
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
  formatMonthRefLabel,
  getApiErrorMessage,
  getCurrentMonthRef,
  shiftMonthRef,
  type CategoryBreakdownItem,
  type OfficialMonthlyReportResponse,
  type OpeningBalanceSource,
  type ReportsOverviewResponse,
} from './operationsTypes'
import { generateOfficialFinancialReportPdf } from './officialReportPdf'
import type { TreasuryLookupsResponse } from './types'

interface ReportsTabProps {
  branchId: string
  lookups: TreasuryLookupsResponse | undefined
  onBranchChange: (branchId: string) => void
}

type FeedbackMessage = { type: 'success' | 'error'; message: string }
type ChartMode = 'bar' | 'area'

function formatCompactBrl(value: number) {
  if (Math.abs(value) >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toFixed(1)}M`
  }
  if (Math.abs(value) >= 1_000) {
    return `R$ ${(value / 1_000).toFixed(1)}k`
  }
  return `R$ ${value}`
}

function parsePtBrNumber(raw: string): number | null {
  const cleaned = raw.replace(/R\$/gi, '').replace(/\s+/g, '').trim()
  if (!cleaned) return null
  const normalized = cleaned.includes(',')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : cleaned
  if (!/^-?\d+(\.\d{1,2})?$/.test(normalized)) {
    const parsed = Number(normalized)
    if (!Number.isFinite(parsed)) return null
    return Number(parsed.toFixed(2))
  }
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? Number(parsed.toFixed(2)) : null
}

function formatOpeningBalanceSourceLabel(
  source: OpeningBalanceSource,
  sourceMonthRef: string | null,
) {
  switch (source) {
    case 'MANUAL_OVERRIDE':
      return 'Informado manualmente'
    case 'CURRENT_CLOSURE':
      return 'Travado no fechamento'
    case 'PREVIOUS_CLOSURE':
      return sourceMonthRef ? `Herdado de ${sourceMonthRef}` : 'Herdado do fechamento anterior'
    case 'ACCOUNTS_CALCULATION':
    default:
      return 'Calculado pelas contas'
  }
}

function CategoryBreakdownList({
  items,
  emptyLabel,
  barColorClass,
  valueColorClass,
}: {
  items: CategoryBreakdownItem[]
  emptyLabel: string
  barColorClass: string
  valueColorClass: string
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border/60 py-8 text-center text-xs text-muted-foreground">
        {emptyLabel}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {items.map((item) => (
        <div key={item.categoryId} className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-sm">
            <div className="min-w-0">
              <span className="truncate font-medium text-foreground">{item.categoryName}</span>
              <span className="ml-2 text-xs text-muted-foreground">
                ({item.count} {item.count === 1 ? 'lanc.' : 'lancs.'})
              </span>
            </div>
            <div className="whitespace-nowrap text-right">
              <span className={`font-semibold ${valueColorClass}`}>
                {formatCurrency(item.total)}
              </span>
              <span className="ml-2 text-xs text-muted-foreground">{item.percentage}%</span>
            </div>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-secondary/80">
            <div
              className={`h-full rounded-full ${barColorClass}`}
              style={{ width: `${Math.min(100, Math.max(2, item.percentage))}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

export function ReportsTab({ branchId, lookups, onBranchChange }: ReportsTabProps) {
  const queryClient = useQueryClient()
  const branding = useBranding()
  const [monthRef, setMonthRef] = useState(getCurrentMonthRef())
  const [chartMode, setChartMode] = useState<ChartMode>('bar')
  const [manualOpeningBalance, setManualOpeningBalance] = useState('')
  const [closureNotes, setClosureNotes] = useState('')
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)
  const [generatingPdfMonth, setGeneratingPdfMonth] = useState<string | null>(null)

  useEffect(() => {
    setManualOpeningBalance('')
  }, [branchId, monthRef])

  async function handleExportOfficialPdf(targetMonthRef: string) {
    if (!branchId || generatingPdfMonth) return
    setFeedback(null)

    const trimmedManual = manualOpeningBalance.trim()
    const manualValue =
      targetMonthRef === monthRef && trimmedManual ? parsePtBrNumber(trimmedManual) : null
    if (targetMonthRef === monthRef && trimmedManual && manualValue === null) {
      setFeedback({
        type: 'error',
        message: 'Saldo inicial manual invalido. Informe um valor numerico (ex.: 175521,91).',
      })
      return
    }

    setGeneratingPdfMonth(targetMonthRef)

    // Abre a aba sincronamente durante o clique para evitar bloqueio de popup após o await
    const previewWindow = window.open('', '_blank')
    if (previewWindow) {
      previewWindow.document.title = `Relatorio Financeiro ${targetMonthRef}`
      previewWindow.document.body.innerHTML =
        '<p style="font-family:sans-serif;padding:24px;color:#334155;">Gerando relatório financeiro em PDF...</p>'
    }

    try {
      const response = await api.get<OfficialMonthlyReportResponse>(
        '/treasury/reports/official-monthly',
        {
          params: {
            branchId,
            monthRef: targetMonthRef,
            ...(manualValue !== null ? { openingBalance: manualValue } : {}),
          },
        },
      )
      const reportPayload: OfficialMonthlyReportResponse = {
        ...response.data,
        header: {
          ...response.data.header,
          iconUrl: response.data.header.iconUrl ?? branding.iconUrl ?? null,
          logoUrl: response.data.header.logoUrl ?? branding.logoUrl ?? null,
          logoDarkUrl: response.data.header.logoDarkUrl ?? branding.logoDarkUrl ?? null,
        },
      }
      await generateOfficialFinancialReportPdf(reportPayload, { targetWindow: previewWindow })
      setFeedback({
        type: 'success',
        message: `PDF oficial de ${formatMonthRefLabel(targetMonthRef)} aberto em nova aba.`,
      })
    } catch (err) {
      if (previewWindow && !previewWindow.closed) {
        previewWindow.close()
      }
      setFeedback({ type: 'error', message: getApiErrorMessage(err) })
    } finally {
      setGeneratingPdfMonth(null)
    }
  }

  const overviewQuery = useQuery({
    queryKey: ['treasury-reports', branchId, monthRef],
    enabled: Boolean(branchId),
    queryFn: () =>
      api
        .get<ReportsOverviewResponse>('/treasury/reports/overview', {
          params: { branchId, monthRef },
        })
        .then((r) => r.data),
  })

  const currentClosure = overviewQuery.data?.selectedMonth.closure ?? null

  useEffect(() => {
    setClosureNotes(currentClosure?.notes ?? '')
  }, [currentClosure?.id, currentClosure?.notes, monthRef])

  const parsedManualOpening = manualOpeningBalance.trim()
    ? parsePtBrNumber(manualOpeningBalance)
    : null

  const closeMonthMutation = useMutation({
    mutationFn: () =>
      api.post('/treasury/reports/close-month', {
        branchId,
        monthRef,
        ...(parsedManualOpening !== null ? { openingBalance: parsedManualOpening } : {}),
        notes: closureNotes.trim() || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['treasury-reports'] })
      setManualOpeningBalance('')
      setFeedback({
        type: 'success',
        message: currentClosure
          ? `Fechamento de ${formatMonthRefLabel(monthRef)} atualizado com os valores atuais.`
          : `Mes ${formatMonthRefLabel(monthRef)} fechado com sucesso.`,
      })
    },
    onError: (err) => setFeedback({ type: 'error', message: getApiErrorMessage(err) }),
  })

  const reopenMonthMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/treasury/reports/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['treasury-reports'] })
      setClosureNotes('')
      setManualOpeningBalance('')
      setFeedback({
        type: 'success',
        message: 'Fechamento mensal removido (mes reaberto).',
      })
    },
    onError: (err) => setFeedback({ type: 'error', message: getApiErrorMessage(err) }),
  })

  const data = overviewQuery.data
  const selected = data?.selectedMonth ?? {
    monthRef,
    incomeTotal: 0,
    expenseTotal: 0,
    balance: 0,
    openingBalance: 0,
    openingBalanceSource: 'ACCOUNTS_CALCULATION' as OpeningBalanceSource,
    openingBalanceSourceMonthRef: null,
    calculatedOpeningBalance: 0,
    accountsInitialBalanceSum: 0,
    officialIncomeTotal: 0,
    officialExpenseTotal: 0,
    closingBalance: 0,
    transactionCount: 0,
    reconciledCount: 0,
    pendingReconciliationCount: 0,
    closure: null,
  }
  const series = data?.monthlySeries ?? []
  const closedMonths = data?.closedMonths ?? []

  const effectiveOpeningBalance =
    parsedManualOpening !== null ? parsedManualOpening : selected.openingBalance
  const effectiveOpeningSource: OpeningBalanceSource =
    parsedManualOpening !== null ? 'MANUAL_OVERRIDE' : selected.openingBalanceSource
  const effectiveOfficialPeriodBalance = Number(
    (selected.officialIncomeTotal - selected.officialExpenseTotal).toFixed(2),
  )
  const effectiveClosingBalance = Number(
    (effectiveOpeningBalance + effectiveOfficialPeriodBalance).toFixed(2),
  )

  const snapshotDiffers = Boolean(
    currentClosure &&
      (Math.abs(currentClosure.incomeTotal - selected.officialIncomeTotal) > 0.009 ||
        Math.abs(currentClosure.expenseTotal - selected.officialExpenseTotal) > 0.009 ||
        Math.abs(currentClosure.openingBalance - effectiveOpeningBalance) > 0.009),
  )

  return (
    <div className="space-y-6">
      {/* Barra superior: Filial + Mes de Referencia */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="flex flex-wrap items-center gap-3">
            {lookups?.canManageAllBranches && (
              <div className="flex items-center gap-2">
                <Building className="h-4 w-4 text-primary" />
                <Select
                  value={branchId}
                  onChange={(e) => onBranchChange(e.target.value)}
                  className="w-56"
                >
                  {lookups.branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="text-sm font-medium capitalize text-foreground">
              Competencia: <span className="text-primary">{formatMonthRefLabel(monthRef)}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="icon"
              variant="outline"
              onClick={() => setMonthRef((prev) => shiftMonthRef(prev, -1))}
              title="Mes anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Input
              type="month"
              value={monthRef}
              onChange={(e) => setMonthRef(e.target.value)}
              className="w-44"
            />
            <Button
              type="button"
              size="icon"
              variant="outline"
              onClick={() => setMonthRef((prev) => shiftMonthRef(prev, 1))}
              title="Proximo mes"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!branchId || Boolean(generatingPdfMonth)}
              loading={generatingPdfMonth === monthRef}
              onClick={() => void handleExportOfficialPdf(monthRef)}
            >
              <FileDown className="h-4 w-4" />
              PDF Oficial (Conselho/Assembleia)
            </Button>
          </div>
        </CardContent>
      </Card>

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

      {/* KPIs do Mes */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Receitas do mes
              </p>
              <p className="mt-1 text-2xl font-bold text-success">
                {formatCurrency(selected.incomeTotal)}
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
                Despesas do mes
              </p>
              <p className="mt-1 text-2xl font-bold text-destructive">
                {formatCurrency(selected.expenseTotal)}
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
                Resultado liquido
              </p>
              <p
                className={`mt-1 text-2xl font-bold ${
                  selected.balance >= 0 ? 'text-primary' : 'text-destructive'
                }`}
              >
                {formatCurrency(selected.balance)}
              </p>
            </div>
            <div className="rounded-2xl bg-primary/10 p-3 text-primary">
              <Scale className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Status do mes
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                {currentClosure ? (
                  <Badge variant="success" className="gap-1">
                    <Lock className="h-3 w-3" />
                    Fechado
                  </Badge>
                ) : (
                  <Badge variant="warning" className="gap-1">
                    <LockOpen className="h-3 w-3" />
                    Em aberto
                  </Badge>
                )}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {selected.reconciledCount}/{selected.transactionCount} conciliado(s)
              </p>
            </div>
            <div className="rounded-2xl bg-secondary p-3 text-muted-foreground">
              <FileCheck2 className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Grafico 6 meses (Recharts) */}
      <Card>
        <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-primary" />
              Evolucao financeira — ultimos 6 meses
            </CardTitle>
            <CardDescription>
              Comparativo mensal de receitas e despesas ate {formatMonthRefLabel(monthRef)}.
            </CardDescription>
          </div>
          <div className="flex gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={chartMode === 'bar' ? 'default' : 'outline'}
              onClick={() => setChartMode('bar')}
            >
              Barras
            </Button>
            <Button
              type="button"
              size="sm"
              variant={chartMode === 'area' ? 'default' : 'outline'}
              onClick={() => setChartMode('area')}
            >
              Area
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {overviewQuery.isLoading ? (
            <div className="flex h-72 items-center justify-center text-sm text-muted-foreground">
              Carregando grafico financeiro...
            </div>
          ) : (
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'bar' ? (
                  <BarChart data={series} margin={{ top: 10, right: 16, left: 8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis tickFormatter={formatCompactBrl} tick={{ fontSize: 12 }} width={72} />
                    <Tooltip
                      formatter={(value: number | string) => formatCurrency(Number(value))}
                      contentStyle={{
                        borderRadius: '12px',
                        borderColor: 'rgba(148, 163, 184, 0.3)',
                      }}
                    />
                    <Legend />
                    <Bar
                      dataKey="incomeTotal"
                      name="Receitas"
                      fill="#16a34a"
                      radius={[6, 6, 0, 0]}
                    />
                    <Bar
                      dataKey="expenseTotal"
                      name="Despesas"
                      fill="#dc2626"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                ) : (
                  <AreaChart data={series} margin={{ top: 10, right: 16, left: 8, bottom: 4 }}>
                    <defs>
                      <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#16a34a" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#16a34a" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="expenseGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#dc2626" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#dc2626" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis tickFormatter={formatCompactBrl} tick={{ fontSize: 12 }} width={72} />
                    <Tooltip
                      formatter={(value: number | string) => formatCurrency(Number(value))}
                      contentStyle={{
                        borderRadius: '12px',
                        borderColor: 'rgba(148, 163, 184, 0.3)',
                      }}
                    />
                    <Legend />
                    <Area
                      type="monotone"
                      dataKey="incomeTotal"
                      name="Receitas"
                      stroke="#16a34a"
                      strokeWidth={2}
                      fill="url(#incomeGrad)"
                    />
                    <Area
                      type="monotone"
                      dataKey="expenseTotal"
                      name="Despesas"
                      stroke="#dc2626"
                      strokeWidth={2}
                      fill="url(#expenseGrad)"
                    />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Detalhamento por Categoria e por Ministerio */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base text-success">Receitas por categoria</CardTitle>
            <CardDescription>Distribuicao das entradas em {monthRef}</CardDescription>
          </CardHeader>
          <CardContent>
            <CategoryBreakdownList
              items={data?.byCategory.income ?? []}
              emptyLabel="Nenhuma receita registrada neste mes."
              barColorClass="bg-success"
              valueColorClass="text-success"
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base text-destructive">Despesas por categoria</CardTitle>
            <CardDescription>Distribuicao das saidas em {monthRef}</CardDescription>
          </CardHeader>
          <CardContent>
            <CategoryBreakdownList
              items={data?.byCategory.expense ?? []}
              emptyLabel="Nenhuma despesa registrada neste mes."
              barColorClass="bg-destructive"
              valueColorClass="text-destructive"
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="h-4 w-4 text-primary" />
              Despesas por ministerio
            </CardTitle>
            <CardDescription>Participacao dos ministerios nas saidas de {monthRef}</CardDescription>
          </CardHeader>
          <CardContent>
            {(data?.expensesByMinistry.length ?? 0) === 0 ? (
              <div className="rounded-xl border border-dashed border-border/60 py-8 text-center text-xs text-muted-foreground">
                Nenhuma despesa vinculada neste mes.
              </div>
            ) : (
              <div className="space-y-3">
                {data!.expensesByMinistry.map((item) => (
                  <div key={item.ministryId ?? 'none'} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <span className="truncate font-medium text-foreground">
                          {item.ministryName}
                        </span>
                        <span className="ml-2 text-xs text-muted-foreground">({item.count})</span>
                      </div>
                      <div className="whitespace-nowrap text-right">
                        <span className="font-semibold text-foreground">
                          {formatCurrency(item.total)}
                        </span>
                        <span className="ml-2 text-xs text-muted-foreground">
                          {item.percentage}%
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-secondary/80">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.min(100, Math.max(2, item.percentage))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Fechamento Mensal + Historico */}
      <div className="grid gap-6 xl:grid-cols-[26rem_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CheckCircle2 className="h-5 w-5 text-primary" />
              Fechamento de {monthRef}
            </CardTitle>
            <CardDescription>
              Consolide o snapshot oficial de receitas, despesas e saldo da competencia.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="opening-balance-input">Saldo inicial da competencia (R$)</Label>
                <Badge variant={effectiveOpeningSource === 'MANUAL_OVERRIDE' ? 'warning' : 'secondary'}>
                  {formatOpeningBalanceSourceLabel(
                    effectiveOpeningSource,
                    selected.openingBalanceSourceMonthRef,
                  )}
                </Badge>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  id="opening-balance-input"
                  value={manualOpeningBalance}
                  onChange={(e) => setManualOpeningBalance(e.target.value)}
                  placeholder={selected.openingBalance.toFixed(2).replace('.', ',')}
                />
                {manualOpeningBalance.trim().length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setManualOpeningBalance('')}
                  >
                    Usar automatico
                  </Button>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Automatico: {formatCurrency(selected.openingBalance)} (calculado pelas contas:{' '}
                {formatCurrency(selected.calculatedOpeningBalance)}). Preencha acima apenas se precisar
                ajustar manualmente o PDF e o fechamento deste mes.
              </p>
            </div>

            {selected.openingBalanceSource === 'ACCOUNTS_CALCULATION' &&
              selected.accountsInitialBalanceSum === 0 &&
              !manualOpeningBalance.trim() && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300">
                  O saldo inicial base das contas bancarias esta em <strong>R$ 0,00</strong>. Voce pode
                  ajustar o saldo inicial da conta em <strong>Contas e categorias</strong> ou digitar o
                  saldo inicial deste mes no campo acima.
                </div>
              )}

            <div className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Saldo inicial</span>
                <span className="font-semibold text-foreground">
                  {formatCurrency(effectiveOpeningBalance)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Receitas oficiais</span>
                <span className="font-semibold text-success">
                  {formatCurrency(selected.officialIncomeTotal)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Despesas oficiais</span>
                <span className="font-semibold text-destructive">
                  {formatCurrency(selected.officialExpenseTotal)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Resultado do mes</span>
                <span
                  className={`font-semibold ${
                    effectiveOfficialPeriodBalance >= 0 ? 'text-primary' : 'text-destructive'
                  }`}
                >
                  {formatCurrency(effectiveOfficialPeriodBalance)}
                </span>
              </div>
              <div className="flex justify-between border-t border-border/60 pt-2">
                <span className="font-semibold text-foreground">Saldo final oficial</span>
                <span
                  className={`font-bold ${
                    effectiveClosingBalance >= 0 ? 'text-primary' : 'text-destructive'
                  }`}
                >
                  {formatCurrency(effectiveClosingBalance)}
                </span>
              </div>
            </div>

            {currentClosure && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  snapshotDiffers
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : 'border-success/30 bg-success/10 text-success'
                }`}
              >
                {snapshotDiffers ? (
                  <>
                    <strong>Atencao:</strong> os valores ou saldo inicial diferem do fechamento de{' '}
                    {formatIsoDateBr(currentClosure.closedAt)} (saldo final anterior:{' '}
                    {formatCurrency(currentClosure.closingBalance)}). Clique em atualizar fechamento
                    para regravar o snapshot.
                  </>
                ) : (
                  <>
                    Competencia fechada em {formatIsoDateBr(currentClosure.closedAt)} e alinhada com
                    os lancamentos atuais.
                  </>
                )}
              </div>
            )}

            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault()
                setFeedback(null)
                if (manualOpeningBalance.trim() && parsedManualOpening === null) {
                  setFeedback({
                    type: 'error',
                    message:
                      'Saldo inicial manual invalido. Informe um valor numerico (ex.: 175521,91).',
                  })
                  return
                }
                closeMonthMutation.mutate()
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="closure-notes">Observacoes do fechamento</Label>
                <Textarea
                  id="closure-notes"
                  rows={3}
                  className="min-h-[4.5rem]"
                  value={closureNotes}
                  onChange={(e) => setClosureNotes(e.target.value)}
                  placeholder="Parecer da tesouraria, conselho fiscal ou ressalvas do mes..."
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  className="flex-1"
                  loading={closeMonthMutation.isPending}
                >
                  <Lock className="h-4 w-4" />
                  {currentClosure ? 'Atualizar fechamento' : 'Fechar mes'}
                </Button>
                {currentClosure && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={reopenMonthMutation.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Reabrir a competencia ${currentClosure.monthRef}? O snapshot de fechamento sera removido.`,
                        )
                      ) {
                        reopenMonthMutation.mutate(currentClosure.id)
                      }
                    }}
                  >
                    <LockOpen className="h-4 w-4" />
                    Reabrir
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Historico de meses fechados</CardTitle>
            <CardDescription>
              Registro consolidado dos balancetes mensais ja encerrados nesta filial.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {closedMonths.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border/70 py-12 text-center text-sm text-muted-foreground">
                Nenhum fechamento mensal registrado nesta filial ainda.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-border/60">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="border-b border-border/60 bg-surface/80 text-xs uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Competencia</th>
                      <th className="px-4 py-3 text-right font-semibold">Saldo inicial</th>
                      <th className="px-4 py-3 text-right font-semibold">Receitas</th>
                      <th className="px-4 py-3 text-right font-semibold">Despesas</th>
                      <th className="px-4 py-3 text-right font-semibold">Saldo final</th>
                      <th className="px-4 py-3 font-semibold">Fechado em</th>
                      <th className="px-4 py-3 text-right font-semibold">Acoes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50 bg-card">
                    {closedMonths.map((report) => (
                      <tr
                        key={report.id}
                        className={`hover:bg-surface/60 ${
                          report.monthRef === monthRef ? 'bg-primary/[0.04]' : ''
                        }`}
                      >
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setMonthRef(report.monthRef)}
                            className="font-semibold text-primary hover:underline"
                          >
                            {report.monthRef}
                          </button>
                          {report.notes && (
                            <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                              {report.notes}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right text-muted-foreground">
                          {formatCurrency(report.openingBalance)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right text-success">
                          {formatCurrency(report.incomeTotal)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right text-destructive">
                          {formatCurrency(report.expenseTotal)}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-3 text-right font-semibold ${
                            report.closingBalance >= 0 ? 'text-foreground' : 'text-destructive'
                          }`}
                        >
                          {formatCurrency(report.closingBalance)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                          {formatIsoDateBr(report.closedAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!branchId || Boolean(generatingPdfMonth)}
                              loading={generatingPdfMonth === report.monthRef}
                              onClick={() => void handleExportOfficialPdf(report.monthRef)}
                              title={`Visualizar PDF oficial de ${report.monthRef}`}
                            >
                              <FileDown className="h-3.5 w-3.5" />
                              PDF
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:bg-destructive/10"
                              disabled={reopenMonthMutation.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Reabrir a competencia ${report.monthRef}? O snapshot salvo sera excluido.`,
                                  )
                                ) {
                                  reopenMonthMutation.mutate(report.id)
                                }
                              }}
                            >
                              <LockOpen className="h-3.5 w-3.5" />
                              Reabrir
                            </Button>
                          </div>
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
