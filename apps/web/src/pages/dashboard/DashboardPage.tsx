import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { labels } from '@my-church/shared'
import {
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Baby,
  Building2,
  Cake,
  Calendar,
  CheckCircle2,
  Church,
  ClipboardList,
  Clock,
  MapPin,
  QrCode,
  RefreshCcw,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth.store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select } from '@/components/ui/select'

type UserRoleKey = keyof typeof labels.papelUsuario
type BranchTypeKey = keyof typeof labels.tipoFilial
type PersonCategoryKey = keyof typeof labels.tipoPessoa
type ScheduleStatusKey = keyof typeof labels.statusEscala

interface AuthMeResponse {
  id: string
  email: string
  role: UserRoleKey
  isActive: boolean
  lastLoginAt: string | null
  branch: {
    name: string
    type: BranchTypeKey
  }
  person: {
    fullName: string | null
    phone: string | null
    photoUrl: string | null
  } | null
}

interface DashboardBranchOption {
  id: string
  name: string
  type: BranchTypeKey
  isActive: boolean
}

interface DashboardSummaryResponse {
  branch: {
    id: string
    name: string
    type: BranchTypeKey
    city: string | null
    state: string | null
    isActive: boolean
  }
  canSwitchBranch: boolean
  branches: DashboardBranchOption[]
  kpis: {
    activeMembers: number
    visitorsCount: number
    kidsCount: number
    activeMinistries: number
    activeBranches: number
    upcomingEventsCount: number
    upcomingSchedulesCount: number
    totalUsers: number | null
  }
  upcomingEvents: Array<{
    id: string
    title: string
    startDate: string
    location: string | null
    confirmedRegistrationsCount: number
    capacity: number | null
  }>
  upcomingSchedules: Array<{
    id: string
    title: string
    date: string
    status: ScheduleStatusKey
    serviceTypeName: string
    filledSlots: number
    totalSlots: number
    confirmedSlots: number
  }>
  birthdaysThisMonth: Array<{
    id: string
    fullName: string
    day: number
    category: PersonCategoryKey
  }>
  finance: {
    currentMonth: {
      income: number
      expense: number
      balance: number
    }
    monthlySeries: Array<{
      month: string
      label: string
      income: number
      expense: number
      balance: number
    }>
  } | null
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value)
}

function formatCompactCurrency(value: number) {
  if (Math.abs(value) >= 1000) {
    return `R$ ${(value / 1000).toFixed(1).replace('.0', '')}k`
  }
  return `R$ ${value}`
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function formatShortDate(value: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  }).format(new Date(value))
}

function formatLastAccess(value: string | null | undefined) {
  if (!value) return 'Primeira sessao registrada'
  return formatDateTime(value)
}

function getCurrentMonthName() {
  const month = new Intl.DateTimeFormat('pt-BR', { month: 'long' }).format(new Date())
  return month.charAt(0).toUpperCase() + month.slice(1)
}

function getScheduleStatusVariant(status: ScheduleStatusKey) {
  if (status === 'PUBLISHED') return 'success' as const
  if (status === 'DRAFT') return 'warning' as const
  return 'secondary' as const
}

export function DashboardPage() {
  const authUser = useAuthStore((state) => state.user)
  const [selectedBranchId, setSelectedBranchId] = useState('')

  const meQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => api.get<AuthMeResponse>('/auth/me').then((response) => response.data),
  })

  const summaryQuery = useQuery({
    queryKey: ['dashboard', 'summary', selectedBranchId],
    queryFn: () =>
      api
        .get<DashboardSummaryResponse>('/dashboard/summary', {
          params: selectedBranchId ? { branchId: selectedBranchId } : undefined,
        })
        .then((response) => response.data),
  })

  const summary = summaryQuery.data
  const me = meQuery.data

  const displayName = me?.person?.fullName ?? authUser?.name ?? me?.email ?? authUser?.email ?? 'Equipe'
  const firstName = displayName.split(' ')[0]
  const role = (me?.role ?? authUser?.role) as UserRoleKey | undefined
  const activeBranch = summary?.branch
  const activeBranchName = activeBranch?.name ?? me?.branch?.name ?? 'Unidade principal'
  const activeBranchType = activeBranch?.type ?? me?.branch?.type
  const todayDay = new Date().getDate()
  const currentMonthName = getCurrentMonthName()

  const canManageBranches = role === 'SUPER_ADMIN' || role === 'BOARD_MEMBER'
  const canManageUsers = role === 'SUPER_ADMIN' || role === 'BRANCH_ADMIN'
  const canAccessTreasury =
    role === 'SUPER_ADMIN' ||
    role === 'BOARD_MEMBER' ||
    role === 'BRANCH_ADMIN' ||
    role === 'TREASURER'

  const kpiCards = [
    {
      label: 'Membros ativos',
      value: summary?.kpis.activeMembers ?? 0,
      helper: 'Cadastro ativo na unidade',
      icon: Users,
      tone: 'primary' as const,
      to: '/membros',
    },
    {
      label: 'Visitantes',
      value: summary?.kpis.visitorsCount ?? 0,
      helper: 'Eventuais, assiduos e preparacao',
      icon: UserPlus,
      tone: 'info' as const,
      to: '/membros',
    },
    {
      label: 'Ministerio Kids',
      value: summary?.kpis.kidsCount ?? 0,
      helper: 'Criancas cadastradas e ativas',
      icon: Baby,
      tone: 'warning' as const,
      to: '/membros',
    },
    {
      label: 'Ministerios ativos',
      value: summary?.kpis.activeMinistries ?? 0,
      helper: 'Equipes em operacao na filial',
      icon: Church,
      tone: 'success' as const,
      to: '/ministerios',
    },
    {
      label: 'Proximos eventos',
      value: summary?.kpis.upcomingEventsCount ?? 0,
      helper: 'Eventos publicados na agenda',
      icon: Calendar,
      tone: 'info' as const,
      to: '/eventos',
    },
    {
      label: 'Proximas escalas',
      value: summary?.kpis.upcomingSchedulesCount ?? 0,
      helper: 'Cultos e equipes programados',
      icon: ClipboardList,
      tone: 'secondary' as const,
      to: '/escalas',
    },
    {
      label: 'Filiais ativas',
      value: summary?.kpis.activeBranches ?? 0,
      helper: 'Unidades ativas da igreja',
      icon: Building2,
      tone: 'primary' as const,
      to: canManageBranches ? '/filiais' : '/dashboard',
    },
    ...(summary?.kpis.totalUsers !== null && summary?.kpis.totalUsers !== undefined
      ? [
          {
            label: 'Usuarios do sistema',
            value: summary.kpis.totalUsers,
            helper: 'Contas cadastradas na filial',
            icon: ShieldCheck,
            tone: 'success' as const,
            to: canManageUsers ? '/usuarios' : '/dashboard',
          },
        ]
      : []),
  ]

  const quickLinks = [
    {
      to: '/membros',
      label: 'Membros',
      description: 'Cadastros, visitantes, kids e vinculos familiares.',
      icon: Users,
    },
    {
      to: '/eventos',
      label: 'Eventos',
      description: 'Agenda da igreja, inscricoes e capacidade.',
      icon: Calendar,
    },
    {
      to: '/ministerios',
      label: 'Ministerios',
      description: 'Liderancas, equipes e atuacao ministerial.',
      icon: Church,
    },
    {
      to: '/escalas',
      label: 'Escalas',
      description: 'Escalas de cultos, vagas e confirmacoes.',
      icon: ClipboardList,
    },
    ...(canAccessTreasury
      ? [
          {
            to: '/tesouraria',
            label: 'Tesouraria',
            description: 'Contas, conciliacao bancaria e lancamentos.',
            icon: Wallet,
          },
        ]
      : []),
    {
      to: '/enderecos-pix',
      label: 'Pix publico',
      description: 'Codigos copia e cola e QR codes institucionais.',
      icon: QrCode,
    },
    ...(canManageBranches
      ? [
          {
            to: '/filiais',
            label: 'Filiais',
            description: 'Matriz, filiais e congregacoes cadastradas.',
            icon: Building2,
          },
        ]
      : []),
    ...(canManageUsers
      ? [
          {
            to: '/usuarios',
            label: 'Usuarios e Diretoria',
            description: 'Acessos, diretoria, conselho e auditoria.',
            icon: UserCheck,
          },
        ]
      : []),
  ]

  return (
    <div className="page-grid">
      {/* Cabecalho operacional */}
      <Card className="overflow-hidden">
        <CardContent className="grid gap-6 px-5 py-5 sm:px-6 sm:py-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(19rem,0.75fr)] xl:px-8 xl:py-7">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info">Painel operacional</Badge>
              {role && <Badge variant="secondary">{labels.papelUsuario[role]}</Badge>}
              {activeBranchType && (
                <Badge variant="outline">{labels.tipoFilial[activeBranchType]}</Badge>
              )}
            </div>

            <div className="space-y-2">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                Ola, {firstName}.
              </h2>
              <p className="max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                Acompanhe os indicadores em tempo real da unidade{' '}
                <span className="font-semibold text-foreground">{activeBranchName}</span>
                {activeBranch?.city ? ` (${activeBranch.city}${activeBranch.state ? `/${activeBranch.state}` : ''})` : ''}
                , incluindo membresia, agenda, escalas e movimentacao financeira.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button asChild size="md">
                <Link to="/membros">
                  Gerenciar membros
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button asChild variant="secondary" size="md">
                <Link to="/eventos">Ver eventos</Link>
              </Button>
              {canAccessTreasury && (
                <Button asChild variant="outline" size="md">
                  <Link to="/tesouraria">Abrir tesouraria</Link>
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3">
            {summary?.canSwitchBranch && summary.branches.length > 0 && (
              <div className="surface-subtle space-y-2 p-4">
                <label
                  htmlFor="dashboard-branch-select"
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground"
                >
                  Unidade exibida
                </label>
                <Select
                  id="dashboard-branch-select"
                  value={selectedBranchId || summary.branch.id}
                  onChange={(event) => setSelectedBranchId(event.target.value)}
                >
                  {summary.branches.map((branchOption) => (
                    <option key={branchOption.id} value={branchOption.id}>
                      {branchOption.name} ({labels.tipoFilial[branchOption.type]})
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div className="surface-subtle grid gap-3 p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Unidade ativa
                </p>
                <p className="mt-1.5 text-sm font-semibold text-foreground">{activeBranchName}</p>
                <p className="text-xs text-muted-foreground">
                  {activeBranchType ? labels.tipoFilial[activeBranchType] : 'Escopo operacional'}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Ultimo acesso
                </p>
                <p className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                  {meQuery.isLoading ? 'Carregando...' : formatLastAccess(me?.lastLoginAt)}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {me?.email ?? authUser?.email ?? ''}
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Erro ao carregar */}
      {summaryQuery.isError && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Nao foi possivel carregar os indicadores do dashboard
                </p>
                <p className="text-sm text-muted-foreground">
                  Verifique a conexao com a API e tente atualizar novamente.
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => summaryQuery.refetch()}
            >
              <RefreshCcw className="h-4 w-4" />
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {/* KPIs reais do banco */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map(({ label, value, helper, icon: Icon, tone, to }) => (
          <Link key={label} to={to} className="group block">
            <Card className="h-full transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-panel">
              <CardContent className="flex h-full flex-col justify-between gap-4 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      {label}
                    </p>
                    <p className="font-display text-3xl font-semibold tracking-tight text-foreground">
                      {summaryQuery.isLoading ? '...' : value.toLocaleString('pt-BR')}
                    </p>
                  </div>
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                      tone === 'primary'
                        ? 'bg-primary/10 text-primary'
                        : tone === 'info'
                          ? 'bg-info/10 text-info'
                          : tone === 'warning'
                            ? 'bg-warning/10 text-warning-foreground'
                            : tone === 'success'
                              ? 'bg-success/10 text-success'
                              : 'bg-secondary text-secondary-foreground'
                    }`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">{helper}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      {/* Painel financeiro com Recharts (somente perfis autorizados) */}
      {summary?.finance && (
        <Card>
          <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-primary" />
                Desempenho financeiro — ultimos 6 meses
              </CardTitle>
              <CardDescription>
                Entradas, saidas e saldo mensal consolidado da unidade {activeBranchName}.
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link to="/tesouraria">
                Ver tesouraria
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="grid gap-4 md:grid-cols-3">
              <div className="surface-subtle flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Receitas ({currentMonthName})
                  </p>
                  <p className="mt-1.5 text-xl font-semibold text-emerald-600">
                    {formatCurrency(summary.finance.currentMonth.income)}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600">
                  <ArrowUpRight className="h-5 w-5" />
                </div>
              </div>

              <div className="surface-subtle flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Despesas ({currentMonthName})
                  </p>
                  <p className="mt-1.5 text-xl font-semibold text-rose-600">
                    {formatCurrency(summary.finance.currentMonth.expense)}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-600">
                  <ArrowDownRight className="h-5 w-5" />
                </div>
              </div>

              <div className="surface-subtle flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Saldo do mes
                  </p>
                  <p
                    className={`mt-1.5 text-xl font-semibold ${
                      summary.finance.currentMonth.balance >= 0
                        ? 'text-foreground'
                        : 'text-rose-600'
                    }`}
                  >
                    {formatCurrency(summary.finance.currentMonth.balance)}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <Wallet className="h-5 w-5" />
                </div>
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={summary.finance.monthlySeries}
                  margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={formatCompactCurrency}
                    tick={{ fontSize: 12, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    width={72}
                  />
                  <Tooltip
                    formatter={(value: number, name: string) => [
                      formatCurrency(Number(value ?? 0)),
                      name,
                    ]}
                    contentStyle={{
                      borderRadius: '1rem',
                      border: '1px solid rgba(148, 163, 184, 0.25)',
                      backgroundColor: 'rgba(255, 255, 255, 0.96)',
                      boxShadow: '0 10px 30px rgba(15, 23, 42, 0.08)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar
                    dataKey="income"
                    name="Receitas"
                    fill="#10b981"
                    radius={[8, 8, 0, 0]}
                    maxBarSize={36}
                  />
                  <Bar
                    dataKey="expense"
                    name="Despesas"
                    fill="#f43f5e"
                    radius={[8, 8, 0, 0]}
                    maxBarSize={36}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Proximos eventos, Proximas escalas e Aniversariantes */}
      <div className="grid gap-4 xl:grid-cols-3">
        {/* Proximos eventos */}
        <Card className="flex flex-col">
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Calendar className="h-5 w-5 text-primary" />
                Proximos eventos
              </CardTitle>
              <CardDescription>Proximos 5 eventos publicados na unidade.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/eventos">Ver todos</Link>
            </Button>
          </CardHeader>
          <CardContent className="flex-1 space-y-3">
            {summaryQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">Carregando eventos...</p>
            ) : summary && summary.upcomingEvents.length > 0 ? (
              summary.upcomingEvents.map((event) => (
                <div
                  key={event.id}
                  className="surface-subtle space-y-2 p-3.5 transition-colors hover:border-primary/25"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground">{event.title}</p>
                    <Badge variant="info" className="shrink-0">
                      {event.capacity
                        ? `${event.confirmedRegistrationsCount}/${event.capacity}`
                        : `${event.confirmedRegistrationsCount} conf.`}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {formatDateTime(event.startDate)}
                    </span>
                    {event.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {event.location}
                      </span>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <div className="surface-subtle flex flex-col items-center justify-center gap-2 p-6 text-center">
                <Calendar className="h-8 w-8 text-muted-foreground/60" />
                <p className="text-sm font-medium text-foreground">Nenhum evento futuro publicado</p>
                <p className="text-xs text-muted-foreground">
                  Publique um evento para acompanha-lo aqui.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Proximas escalas */}
        <Card className="flex flex-col">
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <ClipboardList className="h-5 w-5 text-primary" />
                Proximas escalas
              </CardTitle>
              <CardDescription>Preenchimento de vagas e confirmacoes.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/escalas">Ver todas</Link>
            </Button>
          </CardHeader>
          <CardContent className="flex-1 space-y-3">
            {summaryQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">Carregando escalas...</p>
            ) : summary && summary.upcomingSchedules.length > 0 ? (
              summary.upcomingSchedules.map((schedule) => (
                <div
                  key={schedule.id}
                  className="surface-subtle space-y-2 p-3.5 transition-colors hover:border-primary/25"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {schedule.title}
                      </p>
                      <p className="text-xs text-muted-foreground">{schedule.serviceTypeName}</p>
                    </div>
                    <Badge variant={getScheduleStatusVariant(schedule.status)} className="shrink-0">
                      {labels.statusEscala[schedule.status]}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{formatShortDate(schedule.date)}</span>
                    <span className="inline-flex items-center gap-1 font-medium text-foreground">
                      <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                      {schedule.filledSlots}/{schedule.totalSlots} vagas ({schedule.confirmedSlots}{' '}
                      conf.)
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <div className="surface-subtle flex flex-col items-center justify-center gap-2 p-6 text-center">
                <ClipboardList className="h-8 w-8 text-muted-foreground/60" />
                <p className="text-sm font-medium text-foreground">Nenhuma escala programada</p>
                <p className="text-xs text-muted-foreground">
                  As proximas escalas de culto aparecerao nesta lista.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Aniversariantes do mes */}
        <Card className="flex flex-col">
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Cake className="h-5 w-5 text-primary" />
                Aniversariantes do mes
              </CardTitle>
              <CardDescription>
                {currentMonthName} —{' '}
                {summary ? `${summary.birthdaysThisMonth.length} aniversariante(s)` : 'carregando'}
              </CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/membros">Membros</Link>
            </Button>
          </CardHeader>
          <CardContent className="flex-1 space-y-2.5">
            {summaryQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">Carregando aniversariantes...</p>
            ) : summary && summary.birthdaysThisMonth.length > 0 ? (
              <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
                {summary.birthdaysThisMonth.map((person) => {
                  const isToday = person.day === todayDay
                  return (
                    <div
                      key={person.id}
                      className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 ${
                        isToday
                          ? 'border-primary/40 bg-primary/5'
                          : 'border-border/60 bg-surface/70'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${
                            isToday
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-secondary text-secondary-foreground'
                          }`}
                        >
                          {String(person.day).padStart(2, '0')}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {person.fullName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {labels.tipoPessoa[person.category]}
                          </p>
                        </div>
                      </div>
                      {isToday && <Badge variant="success">Hoje</Badge>}
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="surface-subtle flex flex-col items-center justify-center gap-2 p-6 text-center">
                <Cake className="h-8 w-8 text-muted-foreground/60" />
                <p className="text-sm font-medium text-foreground">
                  Nenhum aniversariante em {currentMonthName}
                </p>
                <p className="text-xs text-muted-foreground">
                  Pessoas ativas com data de nascimento cadastrada aparecem aqui.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Acessos rapidos aos modulos reais */}
      <Card>
        <CardHeader>
          <CardTitle>Acessos rapidos</CardTitle>
          <CardDescription>
            Navegue diretamente para os modulos operacionais disponiveis para o seu perfil.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {quickLinks.map(({ to, label, description, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="group rounded-[1.5rem] border border-border/60 bg-surface/75 p-4 shadow-sm shadow-slate-950/5 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-panel"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Icon className="h-5 w-5" />
              </div>

              <div className="mt-4">
                <p className="text-base font-semibold text-foreground">{label}</p>
                <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{description}</p>
              </div>

              <div className="mt-4 flex items-center gap-2 text-sm font-semibold text-primary">
                Abrir modulo
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
              </div>
            </Link>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
