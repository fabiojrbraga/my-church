import { useDeferredValue, useState } from 'react'
import axios from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { labels } from '@my-church/shared'
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import type {
  EventRecord,
  EventRegistrationRecord,
  EventRegistrationsResponse,
  PaymentMethodKey,
  PaymentStatusKey,
  PersonOption,
  RegistrationStatusKey,
} from './types'

interface EventRegistrationsPanelProps {
  event: EventRecord
  canManageEvents: boolean
  onChanged: () => void
}

type FeedbackMessage = { type: 'success' | 'error'; message: string }

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const registrationBadgeVariants: Record<
  RegistrationStatusKey,
  'success' | 'warning' | 'info' | 'destructive'
> = {
  CONFIRMED: 'success',
  PENDING: 'warning',
  WAITLISTED: 'info',
  CANCELLED: 'destructive',
}

const paymentBadgeVariants: Record<
  PaymentStatusKey,
  'success' | 'warning' | 'info' | 'destructive' | 'secondary'
> = {
  PAID: 'success',
  PENDING: 'warning',
  EXEMPT: 'info',
  REFUNDED: 'secondary',
  CANCELLED: 'destructive',
}

function getErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message ?? 'Nao foi possivel concluir a operacao.'
  }
  return 'Nao foi possivel concluir a operacao.'
}

function escapeCsvCell(value: string | number | null | undefined) {
  const str = value === null || value === undefined ? '' : String(value)
  return `"${str.replace(/"/g, '""')}"`
}

function downloadRegistrationsCsv(event: EventRecord, items: EventRegistrationRecord[]) {
  const header = [
    'Nome',
    'Categoria',
    'WhatsApp',
    'E-mail',
    'CPF',
    'Status da Inscricao',
    'Status do Pagamento',
    'Forma de Pagamento',
    'Valor (R$)',
    'Observacoes',
    'Data da Inscricao',
  ]

  const rows = items.map((item) => [
    item.person.fullName,
    labels.tipoPessoa[item.person.category] ?? item.person.category,
    item.person.whatsapp ?? item.person.phone ?? '',
    item.person.email ?? '',
    item.person.cpf ?? '',
    labels.statusInscricao[item.status] ?? item.status,
    labels.statusPagamento[item.paymentStatus] ?? item.paymentStatus,
    item.paymentMethod ? (labels.formaPagamento[item.paymentMethod] ?? item.paymentMethod) : '',
    item.amount !== null ? item.amount.toFixed(2) : '',
    item.notes ?? '',
    dateTimeFormatter.format(new Date(item.registeredAt)),
  ])

  const csvContent =
    '\uFEFF' + [header, ...rows].map((row) => row.map(escapeCsvCell).join(';')).join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const slug = event.title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')

  const link = document.createElement('a')
  link.href = url
  link.download = `inscritos-${slug || event.id}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export function EventRegistrationsPanel({
  event,
  canManageEvents,
  onChanged,
}: EventRegistrationsPanelProps) {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [statusFilter, setStatusFilter] = useState<'all' | RegistrationStatusKey>('all')
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentStatusKey>('all')
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

  const [showAddForm, setShowAddForm] = useState(false)
  const [addMode, setAddMode] = useState<'existing' | 'visitor'>('existing')
  const [personSearch, setPersonSearch] = useState('')
  const deferredPersonSearch = useDeferredValue(personSearch)
  const [selectedPersonId, setSelectedPersonId] = useState('')
  const [visitorName, setVisitorName] = useState('')
  const [visitorWhatsapp, setVisitorWhatsapp] = useState('')
  const [visitorEmail, setVisitorEmail] = useState('')
  const [visitorCpf, setVisitorCpf] = useState('')
  const [registrationNotes, setRegistrationNotes] = useState('')
  const [paymentMethodsByReg, setPaymentMethodsByReg] = useState<Record<string, PaymentMethodKey>>(
    {},
  )

  const registrationsQuery = useQuery({
    queryKey: ['event-registrations', event.id, deferredSearch, statusFilter, paymentFilter],
    queryFn: () =>
      api
        .get<EventRegistrationsResponse>(`/events/${event.id}/registrations`, {
          params: {
            search: deferredSearch || undefined,
            status: statusFilter,
            paymentStatus: paymentFilter,
          },
        })
        .then((response) => response.data),
  })

  const peopleQuery = useQuery({
    queryKey: ['event-people-search', event.branchId, deferredPersonSearch],
    enabled: showAddForm && addMode === 'existing',
    queryFn: () =>
      api
        .get<{ items: PersonOption[] }>('/events/people-search', {
          params: {
            branchId: event.branchId,
            search: deferredPersonSearch || undefined,
          },
        })
        .then((response) => response.data.items),
  })

  function invalidateEventData() {
    queryClient.invalidateQueries({ queryKey: ['event-registrations', event.id] })
    queryClient.invalidateQueries({ queryKey: ['events'] })
    onChanged()
  }

  const createRegistrationMutation = useMutation({
    mutationFn: () => {
      if (addMode === 'existing') {
        return api
          .post<{ item: EventRegistrationRecord }>(`/events/${event.id}/registrations`, {
            mode: 'existing',
            personId: selectedPersonId,
            notes: registrationNotes || undefined,
          })
          .then((response) => response.data.item)
      }

      return api
        .post<{ item: EventRegistrationRecord }>(`/events/${event.id}/registrations`, {
          mode: 'visitor',
          fullName: visitorName,
          whatsapp: visitorWhatsapp || undefined,
          email: visitorEmail || undefined,
          cpf: visitorCpf || undefined,
          notes: registrationNotes || undefined,
        })
        .then((response) => response.data.item)
    },
    onSuccess: (created) => {
      invalidateEventData()
      setSelectedPersonId('')
      setVisitorName('')
      setVisitorWhatsapp('')
      setVisitorEmail('')
      setVisitorCpf('')
      setRegistrationNotes('')
      setShowAddForm(false)
      setFeedback({
        type: 'success',
        message:
          created.status === 'WAITLISTED'
            ? `${created.person.fullName} adicionado(a) na lista de espera.`
            : `Inscricao de ${created.person.fullName} registrada com sucesso.`,
      })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const updateRegistrationMutation = useMutation({
    mutationFn: (input: {
      registrationId: string
      status?: RegistrationStatusKey
      paymentStatus?: PaymentStatusKey
      paymentMethod?: PaymentMethodKey | null
    }) =>
      api
        .patch<{ item: EventRegistrationRecord }>(
          `/events/${event.id}/registrations/${input.registrationId}`,
          {
            status: input.status,
            paymentStatus: input.paymentStatus,
            paymentMethod: input.paymentMethod,
          },
        )
        .then((response) => response.data.item),
    onSuccess: () => {
      invalidateEventData()
      setFeedback({ type: 'success', message: 'Inscricao atualizada com sucesso.' })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const deleteRegistrationMutation = useMutation({
    mutationFn: (registrationId: string) =>
      api.delete(`/events/${event.id}/registrations/${registrationId}`),
    onSuccess: () => {
      invalidateEventData()
      setFeedback({ type: 'success', message: 'Inscricao removida.' })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const items = registrationsQuery.data?.items ?? []
  const summary = registrationsQuery.data?.summary
  const people = peopleQuery.data ?? []
  const isPaidEvent = (event.registrationFee ?? 0) > 0
  const capacityRatio =
    event.maxCapacity && summary
      ? Math.min(100, Math.round((summary.occupied / event.maxCapacity) * 100))
      : null

  return (
    <Card>
      <CardHeader className="gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="info">Inscricoes e Pagamentos</Badge>
            <Badge variant={isPaidEvent ? 'warning' : 'success'}>
              {isPaidEvent
                ? currencyFormatter.format(event.registrationFee ?? 0)
                : 'Evento gratuito'}
            </Badge>
          </div>
          <CardTitle className="mt-3 flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            Participantes de {event.title}
          </CardTitle>
          <CardDescription>
            Controle de vagas, confirmacoes manuais, lista de espera e baixa de pagamentos.
          </CardDescription>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={items.length === 0}
            onClick={() => downloadRegistrationsCsv(event, items)}
          >
            <Download className="h-4 w-4" />
            Exportar CSV
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setFeedback(null)
              setShowAddForm((prev) => !prev)
            }}
          >
            <UserPlus className="h-4 w-4" />
            {showAddForm ? 'Fechar cadastro' : 'Inscrever pessoa'}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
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

        {summary && (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-border/60 bg-surface/60 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Vagas ocupadas
              </p>
              <p className="mt-2 font-display text-2xl font-semibold text-foreground">
                {summary.occupied}
                {event.maxCapacity ? ` / ${event.maxCapacity}` : ''}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {summary.confirmed} confirmados · {summary.pending} pendentes · {summary.waitlisted}{' '}
                em espera
              </p>
              {capacityRatio !== null && (
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${capacityRatio}%` }}
                  />
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-border/60 bg-surface/60 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Recebido
              </p>
              <p className="mt-2 font-display text-2xl font-semibold text-success">
                {currencyFormatter.format(summary.paidAmount)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {summary.paidCount} pagamento(s) confirmado(s)
              </p>
            </div>

            <div className="rounded-2xl border border-border/60 bg-surface/60 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                A receber
              </p>
              <p className="mt-2 font-display text-2xl font-semibold text-warning-foreground">
                {currencyFormatter.format(summary.pendingAmount)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Previsto total: {currencyFormatter.format(summary.expectedAmount)}
              </p>
            </div>

            <div className="rounded-2xl border border-border/60 bg-surface/60 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Isentos / Cancelados
              </p>
              <p className="mt-2 font-display text-2xl font-semibold text-foreground">
                {summary.exemptCount} / {summary.cancelled}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Total de registros: {summary.total}</p>
            </div>
          </div>
        )}

        {showAddForm && (
          <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-foreground">Nova inscricao manual</p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={addMode === 'existing' ? 'default' : 'secondary'}
                  onClick={() => setAddMode('existing')}
                >
                  Pessoa cadastrada
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={addMode === 'visitor' ? 'default' : 'secondary'}
                  onClick={() => setAddMode('visitor')}
                >
                  Novo visitante
                </Button>
              </div>
            </div>

            {addMode === 'existing' ? (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="reg-person-search">Buscar membro ou pessoa</Label>
                  <Input
                    id="reg-person-search"
                    value={personSearch}
                    onChange={(e) => setPersonSearch(e.target.value)}
                    placeholder="Nome, CPF, e-mail ou WhatsApp"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-person-select">Selecionar pessoa</Label>
                  <Select
                    id="reg-person-select"
                    value={selectedPersonId}
                    onChange={(e) => setSelectedPersonId(e.target.value)}
                  >
                    <option value="">
                      {peopleQuery.isLoading ? 'Buscando...' : 'Escolha uma pessoa'}
                    </option>
                    {people.map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.fullName}
                        {person.whatsapp ? ` (${person.whatsapp})` : ''}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="reg-visitor-name">Nome completo</Label>
                  <Input
                    id="reg-visitor-name"
                    value={visitorName}
                    onChange={(e) => setVisitorName(e.target.value)}
                    placeholder="Nome do participante"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-visitor-whatsapp">WhatsApp</Label>
                  <Input
                    id="reg-visitor-whatsapp"
                    value={visitorWhatsapp}
                    onChange={(e) => setVisitorWhatsapp(e.target.value)}
                    placeholder="(11) 99999-9999"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-visitor-email">E-mail</Label>
                  <Input
                    id="reg-visitor-email"
                    type="email"
                    value={visitorEmail}
                    onChange={(e) => setVisitorEmail(e.target.value)}
                    placeholder="participante@email.com"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-visitor-cpf">CPF (opcional)</Label>
                  <Input
                    id="reg-visitor-cpf"
                    value={visitorCpf}
                    onChange={(e) => setVisitorCpf(e.target.value)}
                    placeholder="000.000.000-00"
                  />
                </div>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div className="space-y-2">
                <Label htmlFor="reg-notes">Observacoes (opcional)</Label>
                <Input
                  id="reg-notes"
                  value={registrationNotes}
                  onChange={(e) => setRegistrationNotes(e.target.value)}
                  placeholder="Restricao alimentar, transporte, turma, etc."
                />
              </div>
              <Button
                type="button"
                loading={createRegistrationMutation.isPending}
                disabled={
                  addMode === 'existing' ? !selectedPersonId : visitorName.trim().length < 2
                }
                onClick={() => {
                  setFeedback(null)
                  createRegistrationMutation.mutate()
                }}
              >
                <Plus className="h-4 w-4" />
                Confirmar inscricao
              </Button>
            </div>
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_12rem_12rem]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar inscrito por nome, e-mail, WhatsApp ou CPF"
              className="pl-11"
            />
          </div>

          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | RegistrationStatusKey)}
          >
            <option value="all">Todos os status</option>
            {Object.entries(labels.statusInscricao).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>

          <Select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value as 'all' | PaymentStatusKey)}
          >
            <option value="all">Todos pagamentos</option>
            {Object.entries(labels.statusPagamento).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        </div>

        {registrationsQuery.isLoading ? (
          <div className="rounded-2xl border border-border/60 p-6 text-sm text-muted-foreground">
            Carregando inscritos...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border/80 p-6 text-center">
            <p className="text-sm font-semibold text-foreground">Nenhuma inscricao encontrada</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Inscreva participantes manualmente acima ou compartilhe o link publico do evento.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((reg) => {
              const selectedMethod = paymentMethodsByReg[reg.id] ?? reg.paymentMethod ?? 'PIX'

              return (
                <div
                  key={reg.id}
                  className="rounded-2xl border border-border/60 bg-surface/75 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-foreground">{reg.person.fullName}</p>
                        <Badge variant={registrationBadgeVariants[reg.status]}>
                          {labels.statusInscricao[reg.status]}
                        </Badge>
                        <Badge variant={paymentBadgeVariants[reg.paymentStatus]}>
                          {labels.statusPagamento[reg.paymentStatus]}
                          {reg.amount !== null && reg.amount > 0
                            ? ` · ${currencyFormatter.format(reg.amount)}`
                            : ''}
                        </Badge>
                        {reg.paymentMethod && (
                          <Badge variant="secondary">
                            {labels.formaPagamento[reg.paymentMethod]}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {[
                          reg.person.whatsapp || reg.person.phone,
                          reg.person.email,
                          reg.person.cpf ? `CPF: ${reg.person.cpf}` : null,
                          `Inscrito em ${dateTimeFormatter.format(new Date(reg.registeredAt))}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {reg.notes && (
                        <p className="text-xs italic text-muted-foreground">Obs.: {reg.notes}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {reg.status !== 'CONFIRMED' && reg.status !== 'CANCELLED' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="soft"
                          disabled={updateRegistrationMutation.isPending}
                          onClick={() =>
                            updateRegistrationMutation.mutate({
                              registrationId: reg.id,
                              status: 'CONFIRMED',
                            })
                          }
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {reg.status === 'WAITLISTED' ? 'Promover / Confirmar' : 'Confirmar'}
                        </Button>
                      )}

                      {isPaidEvent && reg.paymentStatus === 'PENDING' && reg.status !== 'CANCELLED' && (
                        <div className="flex items-center gap-1.5">
                          <Select
                            aria-label="Forma de pagamento"
                            value={selectedMethod}
                            onChange={(e) =>
                              setPaymentMethodsByReg((prev) => ({
                                ...prev,
                                [reg.id]: e.target.value as PaymentMethodKey,
                              }))
                            }
                            className="h-9 w-36 text-xs"
                          >
                            {Object.entries(labels.formaPagamento).map(([key, label]) => (
                              <option key={key} value={key}>
                                {label}
                              </option>
                            ))}
                          </Select>
                          <Button
                            type="button"
                            size="sm"
                            disabled={updateRegistrationMutation.isPending}
                            onClick={() =>
                              updateRegistrationMutation.mutate({
                                registrationId: reg.id,
                                status: 'CONFIRMED',
                                paymentStatus: selectedMethod === 'EXEMPT' ? 'EXEMPT' : 'PAID',
                                paymentMethod: selectedMethod,
                              })
                            }
                          >
                            <CreditCard className="h-3.5 w-3.5" />
                            Dar baixa
                          </Button>
                        </div>
                      )}

                      {reg.status !== 'CANCELLED' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={updateRegistrationMutation.isPending}
                          onClick={() =>
                            updateRegistrationMutation.mutate({
                              registrationId: reg.id,
                              status: 'CANCELLED',
                            })
                          }
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Cancelar
                        </Button>
                      )}

                      {reg.status === 'CANCELLED' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={updateRegistrationMutation.isPending}
                          onClick={() =>
                            updateRegistrationMutation.mutate({
                              registrationId: reg.id,
                              status: 'PENDING',
                            })
                          }
                        >
                          <Clock className="h-3.5 w-3.5" />
                          Reabrir
                        </Button>
                      )}

                      {canManageEvents && reg.paymentStatus !== 'PAID' && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-9 w-9 text-destructive hover:bg-destructive/10"
                          aria-label="Remover inscricao"
                          disabled={deleteRegistrationMutation.isPending}
                          onClick={() => {
                            if (window.confirm(`Remover a inscricao de ${reg.person.fullName}?`)) {
                              deleteRegistrationMutation.mutate(reg.id)
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
