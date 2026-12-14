import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { labels } from '@my-church/shared'
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Plus,
  RefreshCcw,
  Save,
  Search,
  Send,
  Settings2,
  Trash2,
  UserCheck,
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
import { Textarea } from '@/components/ui/textarea'
import { AvailabilityTab } from './AvailabilityTab'
import { ScheduleConfigTab } from './ScheduleConfigTab'
import {
  addDaysToDateTimeLocal,
  buildAvailabilityMap,
  formatScheduleDateTime,
  getCurrentMonthValue,
  getDayOfWeekFromDate,
  getDefaultNewScheduleDateTime,
  getErrorMessage,
  getUnavailabilityEntry,
  toDateTimeLocalValue,
  type FeedbackMessage,
  type ScheduleLookupsResponse,
  type ScheduleRecord,
  type ScheduleStatusValue,
} from './types'

type SchedulesTab = 'schedules' | 'availability' | 'config'

interface SlotDraft {
  localId: string
  id?: string
  roleId: string
  personId: string
  confirmed: boolean
  notes: string
}

interface ScheduleEditorState {
  mode: 'create' | 'edit'
  scheduleId?: string
  serviceTypeId: string
  date: string
  title: string
  notes: string
  status: ScheduleStatusValue
  slots: SlotDraft[]
}

const statusBadgeVariant: Record<ScheduleStatusValue, 'warning' | 'success' | 'secondary'> = {
  DRAFT: 'warning',
  PUBLISHED: 'success',
  ARCHIVED: 'secondary',
}

function createLocalId() {
  return `slot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function SchedulesPage() {
  const queryClient = useQueryClient()
  const editorRef = useRef<HTMLDivElement | null>(null)

  const [activeTab, setActiveTab] = useState<SchedulesTab>('schedules')
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | ScheduleStatusValue>('all')
  const [serviceTypeFilter, setServiceTypeFilter] = useState('')
  const [monthFilter, setMonthFilter] = useState(getCurrentMonthValue)
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)

  const [editor, setEditor] = useState<ScheduleEditorState | null>(null)
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null)
  const [duplicateDate, setDuplicateDate] = useState('')
  const [duplicateTitle, setDuplicateTitle] = useState('')
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

  const lookupsQuery = useQuery({
    queryKey: ['schedules-lookups', selectedBranchId],
    queryFn: () =>
      api
        .get<ScheduleLookupsResponse>('/schedules/lookups', {
          params: selectedBranchId ? { branchId: selectedBranchId } : undefined,
        })
        .then((r) => r.data),
  })

  useEffect(() => {
    if (!selectedBranchId && lookupsQuery.data?.activeBranchId) {
      setSelectedBranchId(lookupsQuery.data.activeBranchId)
    }
  }, [selectedBranchId, lookupsQuery.data?.activeBranchId])

  const lookups = lookupsQuery.data
  const branchId = selectedBranchId || lookups?.activeBranchId || ''
  const canManageAllBranches = Boolean(lookups?.canManageAllBranches)
  const canManageSchedules = Boolean(lookups?.canManageSchedules)
  const currentPersonId = lookups?.currentPersonId ?? null

  const schedulesQuery = useQuery({
    queryKey: [
      'schedules',
      branchId,
      statusFilter,
      serviceTypeFilter,
      monthFilter,
      deferredSearch,
    ],
    enabled: Boolean(branchId),
    queryFn: () =>
      api
        .get<{ items: ScheduleRecord[] }>('/schedules', {
          params: {
            branchId: branchId || undefined,
            status: statusFilter,
            serviceTypeId: serviceTypeFilter || undefined,
            month: monthFilter || undefined,
            search: deferredSearch || undefined,
          },
        })
        .then((r) => r.data.items),
  })

  const schedules = schedulesQuery.data ?? []
  const serviceTypes = lookups?.serviceTypes ?? []
  const activeServiceTypes = useMemo(
    () => serviceTypes.filter((item) => item.isActive),
    [serviceTypes],
  )
  const serviceRoles = lookups?.serviceRoles ?? []
  const people = lookups?.people ?? []
  const availabilities = lookups?.availabilities ?? []

  const availabilityMap = useMemo(
    () => buildAvailabilityMap(availabilities),
    [availabilities],
  )

  function refreshAll() {
    queryClient.invalidateQueries({ queryKey: ['schedules'] })
    queryClient.invalidateQueries({ queryKey: ['schedules-lookups'] })
  }

  const saveScheduleMutation = useMutation({
    mutationFn: (draft: ScheduleEditorState) => {
      const isoDate = new Date(draft.date).toISOString()
      const payload = {
        branchId: branchId || undefined,
        serviceTypeId: draft.serviceTypeId,
        date: isoDate,
        title: draft.title.trim() || null,
        notes: draft.notes.trim() || null,
        status: draft.status,
        slots: draft.slots
          .filter((slot) => slot.roleId)
          .map((slot) => ({
            ...(slot.id ? { id: slot.id } : {}),
            roleId: slot.roleId,
            personId: slot.personId || null,
            confirmed: slot.personId ? slot.confirmed : false,
            notes: slot.notes.trim() || null,
          })),
      }

      if (draft.mode === 'edit' && draft.scheduleId) {
        return api
          .patch<{ item: ScheduleRecord }>(`/schedules/${draft.scheduleId}`, payload)
          .then((r) => r.data.item)
      }

      return api
        .post<{ item: ScheduleRecord }>('/schedules', payload)
        .then((r) => r.data.item)
    },
    onSuccess: (_saved, variables) => {
      refreshAll()
      setEditor(null)
      setFeedback({
        type: 'success',
        message:
          variables.mode === 'create'
            ? 'Escala criada com sucesso.'
            : 'Escala atualizada com sucesso.',
      })
    },
    onError: (error) => {
      setFeedback({ type: 'error', message: getErrorMessage(error) })
    },
  })

  const statusMutation = useMutation({
    mutationFn: (input: { id: string; status: ScheduleStatusValue }) =>
      api.patch<{ item: ScheduleRecord }>(`/schedules/${input.id}/status`, {
        status: input.status,
      }),
    onSuccess: (_res, variables) => {
      refreshAll()
      setFeedback({
        type: 'success',
        message: `Status alterado para ${labels.statusEscala[variables.status]}.`,
      })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const duplicateMutation = useMutation({
    mutationFn: (input: { id: string; date: string; title: string }) =>
      api.post<{ item: ScheduleRecord }>(`/schedules/${input.id}/duplicate`, {
        date: new Date(input.date).toISOString(),
        title: input.title.trim() || null,
      }),
    onSuccess: () => {
      refreshAll()
      setDuplicatingId(null)
      setDuplicateDate('')
      setDuplicateTitle('')
      setFeedback({
        type: 'success',
        message: 'Escala duplicada em modo rascunho com confirmacoes resetadas.',
      })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/schedules/${id}`),
    onSuccess: (_res, deletedId) => {
      refreshAll()
      if (editor?.scheduleId === deletedId) {
        setEditor(null)
      }
      setFeedback({ type: 'success', message: 'Escala excluida com sucesso.' })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const confirmSlotMutation = useMutation({
    mutationFn: (input: { scheduleId: string; slotId: string; confirmed: boolean }) =>
      api.patch(`/schedules/${input.scheduleId}/slots/${input.slotId}/confirm`, {
        confirmed: input.confirmed,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schedules'] })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  function openCreateEditor() {
    setFeedback(null)
    setDuplicatingId(null)
    setEditor({
      mode: 'create',
      serviceTypeId: activeServiceTypes[0]?.id ?? '',
      date: getDefaultNewScheduleDateTime(),
      title: '',
      notes: '',
      status: 'DRAFT',
      slots:
        serviceRoles.length > 0
          ? [
              {
                localId: createLocalId(),
                roleId: serviceRoles[0].id,
                personId: '',
                confirmed: false,
                notes: '',
              },
            ]
          : [],
    })
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
  }

  function openEditEditor(schedule: ScheduleRecord) {
    setFeedback(null)
    setDuplicatingId(null)
    setEditor({
      mode: 'edit',
      scheduleId: schedule.id,
      serviceTypeId: schedule.serviceTypeId,
      date: toDateTimeLocalValue(schedule.date),
      title: schedule.title ?? '',
      notes: schedule.notes ?? '',
      status: schedule.status,
      slots: schedule.slots.map((slot) => ({
        localId: slot.id,
        id: slot.id,
        roleId: slot.roleId,
        personId: slot.personId ?? '',
        confirmed: slot.confirmed,
        notes: slot.notes ?? '',
      })),
    })
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
  }

  function addEditorSlot() {
    if (!editor) return
    setEditor({
      ...editor,
      slots: [
        ...editor.slots,
        {
          localId: createLocalId(),
          roleId: serviceRoles[0]?.id ?? '',
          personId: '',
          confirmed: false,
          notes: '',
        },
      ],
    })
  }

  function updateEditorSlot(localId: string, patch: Partial<SlotDraft>) {
    if (!editor) return
    setEditor({
      ...editor,
      slots: editor.slots.map((slot) => {
        if (slot.localId !== localId) return slot
        const updated = { ...slot, ...patch }
        if (!updated.personId) {
          updated.confirmed = false
        }
        return updated
      }),
    })
  }

  function removeEditorSlot(localId: string) {
    if (!editor) return
    setEditor({
      ...editor,
      slots: editor.slots.filter((slot) => slot.localId !== localId),
    })
  }

  function handleBranchSwitch(nextBranchId: string) {
    setSelectedBranchId(nextBranchId)
    setServiceTypeFilter('')
    setEditor(null)
    setDuplicatingId(null)
    setFeedback(null)
  }

  // KPI metrics
  const publishedCount = schedules.filter((item) => item.status === 'PUBLISHED').length
  const totalSlotsCount = schedules.reduce((acc, item) => acc + item.summary.totalSlots, 0)
  const filledSlotsCount = schedules.reduce((acc, item) => acc + item.summary.filledSlots, 0)
  const confirmedSlotsCount = schedules.reduce((acc, item) => acc + item.summary.confirmedSlots, 0)

  const editorDayOfWeek = editor ? getDayOfWeekFromDate(editor.date) : null
  const editorConflictsCount = useMemo(() => {
    if (!editor || editorDayOfWeek === null) return 0
    return editor.slots.filter((slot) =>
      Boolean(getUnavailabilityEntry(availabilityMap, slot.personId, editorDayOfWeek)),
    ).length
  }, [availabilityMap, editor, editorDayOfWeek])

  const editorServiceTypeOptions = useMemo(() => {
    if (!editor) return activeServiceTypes
    const current = serviceTypes.find((item) => item.id === editor.serviceTypeId)
    if (current && !current.isActive) {
      return [current, ...activeServiceTypes]
    }
    return activeServiceTypes
  }, [activeServiceTypes, editor, serviceTypes])

  function handleSaveEditor(event: React.FormEvent) {
    event.preventDefault()
    if (!editor) return
    setFeedback(null)

    if (!editor.serviceTypeId) {
      setFeedback({ type: 'error', message: 'Selecione um tipo de culto antes de salvar.' })
      return
    }
    if (!editor.date || Number.isNaN(Date.parse(editor.date))) {
      setFeedback({ type: 'error', message: 'Informe uma data e horario validos.' })
      return
    }
    const invalidSlot = editor.slots.find((slot) => !slot.roleId)
    if (invalidSlot) {
      setFeedback({ type: 'error', message: 'Selecione a funcao de todas as vagas adicionadas.' })
      return
    }

    saveScheduleMutation.mutate(editor)
  }

  return (
    <div className="page-grid">
      {/* Navegacao por abas */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={activeTab === 'schedules' ? 'default' : 'secondary'}
            onClick={() => setActiveTab('schedules')}
          >
            <CalendarDays className="h-4 w-4" />
            Escalas
          </Button>
          <Button
            type="button"
            variant={activeTab === 'availability' ? 'default' : 'secondary'}
            onClick={() => setActiveTab('availability')}
          >
            <CalendarCheck2 className="h-4 w-4" />
            Disponibilidade
          </Button>
          <Button
            type="button"
            variant={activeTab === 'config' ? 'default' : 'secondary'}
            onClick={() => setActiveTab('config')}
          >
            <Settings2 className="h-4 w-4" />
            Tipos de culto e funcoes
          </Button>
        </div>

        {canManageAllBranches && lookups && lookups.branches.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Filial
            </span>
            <Select
              value={branchId}
              onChange={(e) => handleBranchSwitch(e.target.value)}
              className="h-9 min-w-[200px]"
            >
              {lookups.branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      {/* Aviso se faltam tipos de culto ou funcoes */}
      {activeTab === 'schedules' &&
        canManageSchedules &&
        lookups &&
        (activeServiceTypes.length === 0 || serviceRoles.length === 0) && (
          <Card className="border-amber-500/30 bg-amber-500/5">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <div className="text-sm">
                  <p className="font-semibold text-foreground">
                    Configure tipos de culto e funcoes antes de montar escalas
                  </p>
                  <p className="text-muted-foreground">
                    {activeServiceTypes.length === 0
                      ? 'Cadastre ao menos um tipo de culto ativo nesta filial.'
                      : 'Cadastre funcoes (ex.: Louvor, Som, Recepcao) para atribuir vagas.'}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setActiveTab('config')}
              >
                Abrir configuracoes
              </Button>
            </CardContent>
          </Card>
        )}

      {/* ABA 1: ESCALAS */}
      {activeTab === 'schedules' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Escalas no periodo
                </p>
                <p className="mt-2 font-display text-3xl font-semibold text-foreground">
                  {schedules.length}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Publicadas
                </p>
                <p className="mt-2 font-display text-3xl font-semibold text-success">
                  {publishedCount}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Vagas preenchidas
                </p>
                <p className="mt-2 font-display text-3xl font-semibold text-primary">
                  {filledSlotsCount}
                  <span className="text-base font-normal text-muted-foreground">
                    /{totalSlotsCount}
                  </span>
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Confirmadas
                </p>
                <p className="mt-2 font-display text-3xl font-semibold text-foreground">
                  {confirmedSlotsCount}
                  <span className="text-base font-normal text-muted-foreground">
                    /{filledSlotsCount}
                  </span>
                </p>
              </CardContent>
            </Card>
          </div>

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

          {/* Painel de criacao / edicao */}
          {editor && canManageSchedules && (
            <div ref={editorRef}>
              <Card className="border-primary/35 shadow-panel">
                <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <CardTitle>
                      {editor.mode === 'create' ? 'Nova escala' : 'Editar escala'}
                    </CardTitle>
                    <CardDescription>
                      Defina o culto, data/horario e as vagas da equipe. Integrantes indisponiveis
                      no dia da semana selecionado serao sinalizados automaticamente.
                    </CardDescription>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setEditor(null)}
                  >
                    <X className="h-4 w-4" />
                    Fechar
                  </Button>
                </CardHeader>

                <CardContent>
                  <form className="space-y-5" onSubmit={handleSaveEditor}>
                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                      <div className="space-y-1.5">
                        <Label htmlFor="schedule-service-type">Tipo de culto</Label>
                        <Select
                          id="schedule-service-type"
                          value={editor.serviceTypeId}
                          onChange={(e) =>
                            setEditor({ ...editor, serviceTypeId: e.target.value })
                          }
                        >
                          <option value="">Selecione o tipo de culto</option>
                          {editorServiceTypeOptions.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                              {!item.isActive ? ' (Inativo)' : ''}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor="schedule-date">Data e horario</Label>
                          {editorDayOfWeek !== null && (
                            <Badge variant="info">{labels.diaDaSemana[editorDayOfWeek]}</Badge>
                          )}
                        </div>
                        <Input
                          id="schedule-date"
                          type="datetime-local"
                          value={editor.date}
                          onChange={(e) => setEditor({ ...editor, date: e.target.value })}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="schedule-status">Status</Label>
                        <Select
                          id="schedule-status"
                          value={editor.status}
                          onChange={(e) =>
                            setEditor({
                              ...editor,
                              status: e.target.value as ScheduleStatusValue,
                            })
                          }
                        >
                          {(Object.keys(labels.statusEscala) as ScheduleStatusValue[]).map(
                            (statusKey) => (
                              <option key={statusKey} value={statusKey}>
                                {labels.statusEscala[statusKey]}
                              </option>
                            ),
                          )}
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="schedule-title">Titulo (opcional)</Label>
                        <Input
                          id="schedule-title"
                          value={editor.title}
                          onChange={(e) => setEditor({ ...editor, title: e.target.value })}
                          placeholder="Ex.: Culto de Santa Ceia"
                          maxLength={160}
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="schedule-notes">Observacoes gerais</Label>
                      <Textarea
                        id="schedule-notes"
                        rows={2}
                        value={editor.notes}
                        onChange={(e) => setEditor({ ...editor, notes: e.target.value })}
                        placeholder="Horario de chegada da equipe, ensaio previo ou instrucoes especiais..."
                        maxLength={2000}
                      />
                    </div>

                    {/* Gestao dinamica de slots */}
                    <div className="space-y-3 rounded-2xl border border-border/60 bg-surface/55 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-foreground">
                            Vagas e equipe ({editor.slots.length})
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Adicione as funcoes necessarias e escale os integrantes da filial.
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={serviceRoles.length === 0}
                          onClick={addEditorSlot}
                        >
                          <Plus className="h-4 w-4" />
                          Adicionar vaga
                        </Button>
                      </div>

                      {editor.slots.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-border/80 p-5 text-center text-sm text-muted-foreground">
                          {serviceRoles.length === 0
                            ? 'Cadastre funcoes na aba "Tipos de culto e funcoes" para montar vagas.'
                            : 'Nenhuma vaga adicionada ainda. Clique em "Adicionar vaga" para escalar a equipe.'}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {editor.slots.map((slot, index) => {
                            const unavailability = getUnavailabilityEntry(
                              availabilityMap,
                              slot.personId,
                              editorDayOfWeek,
                            )

                            return (
                              <div
                                key={slot.localId}
                                className={`space-y-2.5 rounded-2xl border p-3.5 transition-colors ${
                                  unavailability
                                    ? 'border-amber-500/60 bg-amber-500/5'
                                    : 'border-border/60 bg-background/70'
                                }`}
                              >
                                <div className="grid gap-3 md:grid-cols-12 md:items-end">
                                  <div className="space-y-1 md:col-span-3">
                                    <Label
                                      htmlFor={`slot-role-${slot.localId}`}
                                      className="text-xs"
                                    >
                                      Funcao #{index + 1}
                                    </Label>
                                    <Select
                                      id={`slot-role-${slot.localId}`}
                                      value={slot.roleId}
                                      onChange={(e) =>
                                        updateEditorSlot(slot.localId, { roleId: e.target.value })
                                      }
                                    >
                                      <option value="">Selecione a funcao</option>
                                      {serviceRoles.map((role) => (
                                        <option key={role.id} value={role.id}>
                                          {role.name}
                                        </option>
                                      ))}
                                    </Select>
                                  </div>

                                  <div className="space-y-1 md:col-span-4">
                                    <Label
                                      htmlFor={`slot-person-${slot.localId}`}
                                      className="text-xs"
                                    >
                                      Integrante
                                    </Label>
                                    <Select
                                      id={`slot-person-${slot.localId}`}
                                      value={slot.personId}
                                      onChange={(e) =>
                                        updateEditorSlot(slot.localId, {
                                          personId: e.target.value,
                                        })
                                      }
                                    >
                                      <option value="">Vaga em aberto</option>
                                      {people.map((person) => {
                                        const personUnavail = getUnavailabilityEntry(
                                          availabilityMap,
                                          person.id,
                                          editorDayOfWeek,
                                        )
                                        return (
                                          <option key={person.id} value={person.id}>
                                            {person.fullName}
                                            {personUnavail ? ' (Indisponivel)' : ''}
                                          </option>
                                        )
                                      })}
                                    </Select>
                                  </div>

                                  <div className="space-y-1 md:col-span-3">
                                    <Label
                                      htmlFor={`slot-notes-${slot.localId}`}
                                      className="text-xs"
                                    >
                                      Observacao
                                    </Label>
                                    <Input
                                      id={`slot-notes-${slot.localId}`}
                                      value={slot.notes}
                                      onChange={(e) =>
                                        updateEditorSlot(slot.localId, { notes: e.target.value })
                                      }
                                      placeholder="Ex.: Violao, Porta A"
                                      maxLength={300}
                                    />
                                  </div>

                                  <div className="flex items-center justify-between gap-2 md:col-span-2 md:justify-end">
                                    <label
                                      className={`flex items-center gap-1.5 text-xs font-medium ${
                                        slot.personId
                                          ? 'cursor-pointer text-foreground'
                                          : 'cursor-not-allowed text-muted-foreground opacity-60'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={slot.confirmed}
                                        disabled={!slot.personId}
                                        onChange={(e) =>
                                          updateEditorSlot(slot.localId, {
                                            confirmed: e.target.checked,
                                          })
                                        }
                                        className="h-4 w-4 rounded border-input text-primary"
                                      />
                                      Confirmado
                                    </label>

                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                      title="Remover vaga"
                                      onClick={() => removeEditorSlot(slot.localId)}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </div>
                                </div>

                                {unavailability && editorDayOfWeek !== null && (
                                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                                    <span>
                                      <strong>
                                        Alerta de indisponibilidade ({labels.diaDaSemana[editorDayOfWeek]}):
                                      </strong>{' '}
                                      este integrante esta marcado como indisponivel neste dia da
                                      semana
                                      {unavailability.notes ? ` — "${unavailability.notes}"` : '.'}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>

                    {editorConflictsCount > 0 && (
                      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <span>
                          Existem <strong>{editorConflictsCount}</strong> vaga(s) com alerta de
                          indisponibilidade para este dia da semana. Voce pode trocar o integrante ou
                          salvar mesmo assim caso ja tenha alinhado com a equipe.
                        </span>
                      </div>
                    )}

                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setEditor(null)}
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="submit"
                        disabled={saveScheduleMutation.isPending}
                        loading={saveScheduleMutation.isPending}
                      >
                        {saveScheduleMutation.isPending ? (
                          <RefreshCcw className="h-4 w-4 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )}
                        {editor.mode === 'create' ? 'Criar escala' : 'Salvar alteracoes'}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Filtros e listagem de escalas */}
          <Card>
            <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-primary" />
                  Escalas de culto e equipes
                </CardTitle>
                <CardDescription>
                  Organize as escalas por culto, acompanhe preenchimento de vagas e confirmacoes de
                  participacao.
                </CardDescription>
              </div>
              {canManageSchedules && (
                <Button
                  type="button"
                  size="sm"
                  disabled={activeServiceTypes.length === 0}
                  onClick={openCreateEditor}
                >
                  <Plus className="h-4 w-4" />
                  Nova escala
                </Button>
              )}
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar culto, titulo, funcao ou membro"
                    className="pl-11"
                  />
                </div>

                <Select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as 'all' | ScheduleStatusValue)
                  }
                >
                  <option value="all">Todos os status</option>
                  {(Object.keys(labels.statusEscala) as ScheduleStatusValue[]).map((statusKey) => (
                    <option key={statusKey} value={statusKey}>
                      {labels.statusEscala[statusKey]}
                    </option>
                  ))}
                </Select>

                <Select
                  value={serviceTypeFilter}
                  onChange={(e) => setServiceTypeFilter(e.target.value)}
                >
                  <option value="">Todos os tipos de culto</option>
                  {serviceTypes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>

                <div className="flex items-center gap-2">
                  <Input
                    type="month"
                    value={monthFilter}
                    onChange={(e) => setMonthFilter(e.target.value)}
                    className="flex-1"
                  />
                  {monthFilter ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      title="Exibir todos os meses"
                      onClick={() => setMonthFilter('')}
                    >
                      Todos
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      title="Voltar ao mes atual"
                      onClick={() => setMonthFilter(getCurrentMonthValue())}
                    >
                      Mes atual
                    </Button>
                  )}
                </div>
              </div>

              {schedulesQuery.isLoading || lookupsQuery.isLoading ? (
                <div className="rounded-2xl border border-border/60 p-6 text-sm text-muted-foreground">
                  Carregando escalas...
                </div>
              ) : schedulesQuery.isError || lookupsQuery.isError ? (
                <div className="rounded-2xl border border-destructive/25 bg-destructive/10 p-6 text-sm text-destructive">
                  <p className="font-semibold">Nao foi possivel carregar as escalas.</p>
                  <p className="mt-1">
                    {getErrorMessage(schedulesQuery.error ?? lookupsQuery.error)}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="mt-3"
                    onClick={refreshAll}
                  >
                    <RefreshCcw className="h-3.5 w-3.5" />
                    Tentar novamente
                  </Button>
                </div>
              ) : schedules.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border/80 p-8 text-center">
                  <p className="text-sm font-semibold text-foreground">
                    Nenhuma escala encontrada para os filtros selecionados
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {canManageSchedules
                      ? 'Clique em "Nova escala" ou ajuste o mes/status para visualizar outros registros.'
                      : 'Tente alterar o filtro de mes ou status para consultar outras escalas.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {schedules.map((schedule) => {
                    const dt = formatScheduleDateTime(schedule.date)
                    const isDuplicating = duplicatingId === schedule.id

                    return (
                      <div
                        key={schedule.id}
                        className="rounded-2xl border border-border/60 bg-surface/75 p-4 transition-colors hover:border-primary/25 sm:p-5"
                      >
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={statusBadgeVariant[schedule.status]}>
                                {labels.statusEscala[schedule.status]}
                              </Badge>
                              <Badge variant="info">{schedule.serviceType.name}</Badge>
                              <span className="text-xs font-medium text-muted-foreground">
                                {schedule.summary.filledSlots}/{schedule.summary.totalSlots}{' '}
                                preenchida(s) · {schedule.summary.confirmedSlots} confirmada(s)
                              </span>
                            </div>

                            <h3 className="font-display text-lg font-semibold text-foreground">
                              {schedule.title || schedule.serviceType.name}
                            </h3>

                            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                                <CalendarDays className="h-4 w-4 text-primary" />
                                {dt.weekday}, {dt.dateText} as {dt.timeText}
                              </span>
                              <span>· {schedule.branch.name}</span>
                            </p>

                            {schedule.notes && (
                              <p className="text-sm text-muted-foreground">{schedule.notes}</p>
                            )}
                          </div>

                          {canManageSchedules && (
                            <div className="flex flex-wrap items-center gap-2">
                              {schedule.status !== 'PUBLISHED' && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="soft"
                                  disabled={statusMutation.isPending}
                                  onClick={() =>
                                    statusMutation.mutate({
                                      id: schedule.id,
                                      status: 'PUBLISHED',
                                    })
                                  }
                                >
                                  <Send className="h-3.5 w-3.5" />
                                  Publicar
                                </Button>
                              )}
                              {schedule.status !== 'ARCHIVED' && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={statusMutation.isPending}
                                  onClick={() =>
                                    statusMutation.mutate({
                                      id: schedule.id,
                                      status: 'ARCHIVED',
                                    })
                                  }
                                >
                                  <Archive className="h-3.5 w-3.5" />
                                  Arquivar
                                </Button>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  if (isDuplicating) {
                                    setDuplicatingId(null)
                                    return
                                  }
                                  setDuplicatingId(schedule.id)
                                  setDuplicateDate(addDaysToDateTimeLocal(schedule.date, 7))
                                  setDuplicateTitle(schedule.title ?? '')
                                }}
                              >
                                <Copy className="h-3.5 w-3.5" />
                                Duplicar
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => openEditEditor(schedule)}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Editar
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                disabled={deleteMutation.isPending}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Excluir a escala "${schedule.title || schedule.serviceType.name}" de ${dt.dateText}?`,
                                    )
                                  ) {
                                    deleteMutation.mutate(schedule.id)
                                  }
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          )}
                        </div>

                        {/* Painel inline de duplicacao */}
                        {isDuplicating && canManageSchedules && (
                          <form
                            className="mt-4 flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-3.5 sm:flex-row sm:items-end"
                            onSubmit={(e) => {
                              e.preventDefault()
                              if (!duplicateDate) return
                              setFeedback(null)
                              duplicateMutation.mutate({
                                id: schedule.id,
                                date: duplicateDate,
                                title: duplicateTitle,
                              })
                            }}
                          >
                            <div className="space-y-1">
                              <Label htmlFor={`dup-date-${schedule.id}`} className="text-xs">
                                Nova data e horario
                              </Label>
                              <Input
                                id={`dup-date-${schedule.id}`}
                                type="datetime-local"
                                value={duplicateDate}
                                onChange={(e) => setDuplicateDate(e.target.value)}
                                required
                              />
                            </div>
                            <div className="flex-1 space-y-1">
                              <Label htmlFor={`dup-title-${schedule.id}`} className="text-xs">
                                Titulo (opcional)
                              </Label>
                              <Input
                                id={`dup-title-${schedule.id}`}
                                value={duplicateTitle}
                                onChange={(e) => setDuplicateTitle(e.target.value)}
                                placeholder={schedule.serviceType.name}
                                maxLength={160}
                              />
                            </div>
                            <div className="flex gap-2">
                              <Button
                                type="submit"
                                size="sm"
                                disabled={!duplicateDate || duplicateMutation.isPending}
                                loading={duplicateMutation.isPending}
                              >
                                <Copy className="h-3.5 w-3.5" />
                                Confirmar copia
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => setDuplicatingId(null)}
                              >
                                Cancelar
                              </Button>
                            </div>
                          </form>
                        )}

                        {/* Lista de slots */}
                        <div className="mt-4 border-t border-border/50 pt-3.5">
                          {schedule.slots.length === 0 ? (
                            <p className="text-xs text-muted-foreground">
                              Nenhuma vaga definida para esta escala.
                            </p>
                          ) : (
                            <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                              {schedule.slots.map((slot) => {
                                const canToggleConfirm =
                                  Boolean(slot.personId) &&
                                  (canManageSchedules || slot.personId === currentPersonId)
                                const slotUnavailability = getUnavailabilityEntry(
                                  availabilityMap,
                                  slot.personId,
                                  dt.dayOfWeek,
                                )

                                return (
                                  <div
                                    key={slot.id}
                                    className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 ${
                                      slotUnavailability
                                        ? 'border-amber-500/45 bg-amber-500/5'
                                        : 'border-border/60 bg-background/70'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-primary">
                                          {slot.role.name}
                                        </span>
                                        {slotUnavailability && (
                                          <span
                                            className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300"
                                            title={
                                              slotUnavailability.notes ||
                                              `Indisponivel em ${dt.weekday}`
                                            }
                                          >
                                            <AlertTriangle className="h-3 w-3" />
                                            Indisponivel
                                          </span>
                                        )}
                                      </div>

                                      <p
                                        className={`truncate text-sm font-medium ${
                                          slot.person
                                            ? 'text-foreground'
                                            : 'italic text-muted-foreground'
                                        }`}
                                      >
                                        {slot.person ? slot.person.fullName : 'Vaga em aberto'}
                                      </p>

                                      {slot.notes && (
                                        <p className="truncate text-xs text-muted-foreground">
                                          {slot.notes}
                                        </p>
                                      )}
                                    </div>

                                    <div className="shrink-0">
                                      {!slot.personId ? (
                                        <Badge variant="outline">Em aberto</Badge>
                                      ) : canToggleConfirm ? (
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant={slot.confirmed ? 'soft' : 'outline'}
                                          className={`h-8 px-2.5 text-xs ${
                                            slot.confirmed
                                              ? 'bg-success/15 text-success hover:bg-success/20'
                                              : ''
                                          }`}
                                          disabled={confirmSlotMutation.isPending}
                                          onClick={() =>
                                            confirmSlotMutation.mutate({
                                              scheduleId: schedule.id,
                                              slotId: slot.id,
                                              confirmed: !slot.confirmed,
                                            })
                                          }
                                        >
                                          {slot.confirmed ? (
                                            <>
                                              <CheckCircle2 className="h-3.5 w-3.5" />
                                              Confirmado
                                            </>
                                          ) : (
                                            <>
                                              <Clock className="h-3.5 w-3.5" />
                                              Confirmar
                                            </>
                                          )}
                                        </Button>
                                      ) : (
                                        <Badge variant={slot.confirmed ? 'success' : 'secondary'}>
                                          {slot.confirmed ? (
                                            <span className="inline-flex items-center gap-1">
                                              <UserCheck className="h-3 w-3" />
                                              Confirmado
                                            </span>
                                          ) : (
                                            'Pendente'
                                          )}
                                        </Badge>
                                      )}
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {/* ABA 2: DISPONIBILIDADE */}
      {activeTab === 'availability' && (
        <AvailabilityTab
          people={people}
          availabilities={availabilities}
          canManageSchedules={canManageSchedules}
          currentPersonId={currentPersonId}
          onSaved={() => queryClient.invalidateQueries({ queryKey: ['schedules-lookups'] })}
        />
      )}

      {/* ABA 3: TIPOS DE CULTO E FUNCOES */}
      {activeTab === 'config' && (
        <ScheduleConfigTab
          branchId={branchId}
          branches={lookups?.branches ?? []}
          canManageAllBranches={canManageAllBranches}
          canManageSchedules={canManageSchedules}
          serviceTypes={serviceTypes}
          serviceRoles={serviceRoles}
          onBranchChange={handleBranchSwitch}
          onUpdated={refreshAll}
        />
      )}
    </div>
  )
}
