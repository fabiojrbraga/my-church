import { useDeferredValue, useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { labels } from '@my-church/shared'
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  FileMusic,
  ListMusic,
  Mic2,
  Play,
  Plus,
  RefreshCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
  Youtube,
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
  COMMON_MUSICAL_KEYS,
  formatScheduleDateTime,
  getEffectiveKey,
  getErrorMessage,
  getPersonDisplayName,
  getPersonShortName,
  getScheduleStatusBadgeVariant,
  toDateTimeLocalValue,
  type FeedbackMessage,
  type ScheduleStatusKey,
  type WorshipLookupsResponse,
  type WorshipScheduleRecord,
} from './types'

interface SchedulesTabProps {
  branchId: string
  lookups: WorshipLookupsResponse
  schedules: WorshipScheduleRecord[]
  isLoadingSchedules: boolean
  schedulesError: unknown
  search: string
  onSearchChange: (value: string) => void
  statusFilter: ScheduleStatusKey | 'ALL'
  onStatusFilterChange: (value: ScheduleStatusKey | 'ALL') => void
  includeArchived: boolean
  onIncludeArchivedChange: (value: boolean) => void
  onFeedback: (feedback: FeedbackMessage | null) => void
  onDataChanged: () => void
  onOpenRehearsal: (schedule: WorshipScheduleRecord) => void
}

interface DraftSetlistItem {
  localId: string
  songId: string
  keyOverride: string
  leaderPersonId: string
  notes: string
}

interface DraftSlotItem {
  localId: string
  roleId: string
  personId: string
  confirmed: boolean
  notes: string
}

const NEW_SERVICE_TYPE_SENTINEL = '__NEW__'

function makeLocalId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function nextSundayAtNineLocal() {
  const now = new Date()
  const day = now.getDay()
  const diff = day === 0 ? 7 : 7 - day
  const next = new Date(now)
  next.setDate(now.getDate() + diff)
  next.setHours(9, 0, 0, 0)
  return toDateTimeLocalValue(next)
}

export function SchedulesTab({
  branchId,
  lookups,
  schedules,
  isLoadingSchedules,
  schedulesError,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  includeArchived,
  onIncludeArchivedChange,
  onFeedback,
  onDataChanged,
  onOpenRehearsal,
}: SchedulesTabProps) {
  const { canManage, currentPersonId, serviceTypes, serviceRoles, people, songs } = lookups
  const deferredSearch = useDeferredValue(search)

  const [selectedScheduleId, setSelectedScheduleId] = useState<string | null>(null)
  const [isCreatingSchedule, setIsCreatingSchedule] = useState(false)

  // New schedule form state
  const [newServiceTypeId, setNewServiceTypeId] = useState('')
  const [newServiceTypeName, setNewServiceTypeName] = useState('')
  const [newDate, setNewDate] = useState(() => nextSundayAtNineLocal())
  const [newTitle, setNewTitle] = useState('')
  const [newNotes, setNewNotes] = useState('')
  const [newStatus, setNewStatus] = useState<ScheduleStatusKey>('DRAFT')
  const [newSlots, setNewSlots] = useState<DraftSlotItem[]>([])
  const [newSetlist, setNewSetlist] = useState<DraftSetlistItem[]>([])
  const [newSongToAdd, setNewSongToAdd] = useState('')

  // Inline editors for selected schedule
  const [isEditingSetlist, setIsEditingSetlist] = useState(false)
  const [draftSetlist, setDraftSetlist] = useState<DraftSetlistItem[]>([])
  const [songToAdd, setSongToAdd] = useState('')

  const [isEditingSlots, setIsEditingSlots] = useState(false)
  const [draftSlots, setDraftSlots] = useState<DraftSlotItem[]>([])

  const selectedSchedule =
    schedules.find((schedule) => schedule.id === selectedScheduleId) ?? schedules[0] ?? null

  const isNewServiceType =
    newServiceTypeId === NEW_SERVICE_TYPE_SENTINEL ||
    (serviceTypes.length === 0 && !newServiceTypeId)

  useEffect(() => {
    if (newServiceTypeId === NEW_SERVICE_TYPE_SENTINEL) return
    if (serviceTypes.length > 0 && !serviceTypes.some((type) => type.id === newServiceTypeId)) {
      setNewServiceTypeId(serviceTypes[0].id)
    }
  }, [serviceTypes, newServiceTypeId])

  useEffect(() => {
    setIsEditingSetlist(false)
    setIsEditingSlots(false)
  }, [selectedSchedule?.id])

  const bootstrapRolesMutation = useMutation({
    mutationFn: () =>
      api
        .post<{
          created: Array<{ id: string; name: string }>
          serviceRoles: Array<{ id: string; name: string }>
        }>('/worship/bootstrap-roles')
        .then((res) => res.data),
    onSuccess: (data) => {
      onDataChanged()
      onFeedback({
        type: 'success',
        message:
          data.created.length > 0
            ? `${data.created.length} função(ões) musical(is) padrão criada(s): ${data.created.map((r) => r.name).join(', ')}.`
            : 'Todas as funções musicais padrão já estão cadastradas.',
      })
    },
    onError: (error) => {
      onFeedback({ type: 'error', message: getErrorMessage(error) })
    },
  })

  const createScheduleMutation = useMutation({
    mutationFn: () =>
      api
        .post<{ item: WorshipScheduleRecord }>('/worship/schedules', {
          branchId,
          serviceTypeId: !isNewServiceType ? newServiceTypeId : undefined,
          serviceTypeName: isNewServiceType ? newServiceTypeName.trim() : undefined,
          date: new Date(newDate).toISOString(),
          title: newTitle.trim() || null,
          notes: newNotes.trim() || null,
          status: newStatus,
          slots: newSlots
            .filter((slot) => slot.roleId)
            .map((slot) => ({
              roleId: slot.roleId,
              personId: slot.personId || null,
              confirmed: slot.personId ? slot.confirmed : false,
              notes: slot.notes.trim() || null,
            })),
          setlistItems: newSetlist
            .filter((item) => item.songId)
            .map((item, index) => ({
              songId: item.songId,
              order: index,
              keyOverride: item.keyOverride.trim() || null,
              leaderPersonId: item.leaderPersonId || null,
              notes: item.notes.trim() || null,
            })),
        })
        .then((res) => res.data.item),
    onSuccess: (created) => {
      onDataChanged()
      setIsCreatingSchedule(false)
      setSelectedScheduleId(created.id)
      setNewTitle('')
      setNewNotes('')
      setNewServiceTypeId(created.serviceTypeId)
      setNewServiceTypeName('')
      setNewSlots([])
      setNewSetlist([])
      setNewSongToAdd('')
      onFeedback({ type: 'success', message: 'Escala de louvor criada com sucesso.' })
    },
    onError: (error) => {
      onFeedback({ type: 'error', message: getErrorMessage(error) })
    },
  })

  const updateScheduleStatusMutation = useMutation({
    mutationFn: (input: { scheduleId: string; status: ScheduleStatusKey }) =>
      api
        .patch<{ item: WorshipScheduleRecord }>(`/worship/schedules/${input.scheduleId}`, {
          status: input.status,
        })
        .then((res) => res.data.item),
    onSuccess: () => {
      onDataChanged()
      onFeedback({ type: 'success', message: 'Status da escala atualizado.' })
    },
    onError: (error) => {
      onFeedback({ type: 'error', message: getErrorMessage(error) })
    },
  })

  const saveSetlistMutation = useMutation({
    mutationFn: () =>
      api
        .put<{ item: WorshipScheduleRecord }>(
          `/worship/schedules/${selectedSchedule!.id}/setlist`,
          {
            items: draftSetlist.map((item, index) => ({
              songId: item.songId,
              order: index,
              keyOverride: item.keyOverride.trim() || null,
              leaderPersonId: item.leaderPersonId || null,
              notes: item.notes.trim() || null,
            })),
          },
        )
        .then((res) => res.data.item),
    onSuccess: () => {
      onDataChanged()
      setIsEditingSetlist(false)
      onFeedback({ type: 'success', message: 'Repertório do culto salvo com sucesso.' })
    },
    onError: (error) => {
      onFeedback({ type: 'error', message: getErrorMessage(error) })
    },
  })

  const saveSlotsMutation = useMutation({
    mutationFn: () =>
      api
        .put<{ item: WorshipScheduleRecord }>(`/worship/schedules/${selectedSchedule!.id}/slots`, {
          slots: draftSlots
            .filter((slot) => slot.roleId)
            .map((slot) => ({
              roleId: slot.roleId,
              personId: slot.personId || null,
              confirmed: slot.personId ? slot.confirmed : false,
              notes: slot.notes.trim() || null,
            })),
        })
        .then((res) => res.data.item),
    onSuccess: () => {
      onDataChanged()
      setIsEditingSlots(false)
      onFeedback({ type: 'success', message: 'Equipe de músicos atualizada com sucesso.' })
    },
    onError: (error) => {
      onFeedback({ type: 'error', message: getErrorMessage(error) })
    },
  })

  const confirmSlotMutation = useMutation({
    mutationFn: (input: { scheduleId: string; slotId: string; confirmed: boolean }) =>
      api.patch(`/worship/schedules/${input.scheduleId}/slots/${input.slotId}/confirm`, {
        confirmed: input.confirmed,
      }),
    onSuccess: () => {
      onDataChanged()
    },
    onError: (error) => {
      onFeedback({ type: 'error', message: getErrorMessage(error) })
    },
  })

  const songById = new Map(songs.map((song) => [song.id, song]))

  function openSetlistEditor() {
    if (!selectedSchedule) return
    setDraftSetlist(
      selectedSchedule.setlistItems.map((item) => ({
        localId: item.id,
        songId: item.songId,
        keyOverride: item.keyOverride ?? '',
        leaderPersonId: item.leaderPersonId ?? '',
        notes: item.notes ?? '',
      })),
    )
    setSongToAdd('')
    setIsEditingSetlist(true)
  }

  function openSlotsEditor() {
    if (!selectedSchedule) return
    setDraftSlots(
      selectedSchedule.slots.map((slot) => ({
        localId: slot.id,
        roleId: slot.roleId,
        personId: slot.personId ?? '',
        confirmed: slot.confirmed,
        notes: slot.notes ?? '',
      })),
    )
    setIsEditingSlots(true)
  }

  function moveItem<T>(list: T[], index: number, direction: -1 | 1): T[] {
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= list.length) return list
    const next = [...list]
    const [removed] = next.splice(index, 1)
    next.splice(targetIndex, 0, removed)
    return next
  }

  function loadAllRolesInto(setter: React.Dispatch<React.SetStateAction<DraftSlotItem[]>>) {
    if (serviceRoles.length === 0) return
    setter((prev) => {
      const existingRoleIds = new Set(prev.map((slot) => slot.roleId))
      const toAdd = serviceRoles
        .filter((role) => !existingRoleIds.has(role.id))
        .map((role) => ({
          localId: makeLocalId(),
          roleId: role.id,
          personId: '',
          confirmed: false,
          notes: '',
        }))
      return [...prev, ...toAdd]
    })
  }

  function handleCreateScheduleSubmit(event: React.FormEvent) {
    event.preventDefault()
    onFeedback(null)

    if (!newDate) {
      onFeedback({ type: 'error', message: 'Informe a data e horário do culto.' })
      return
    }
    if (isNewServiceType && !newServiceTypeName.trim()) {
      onFeedback({
        type: 'error',
        message: 'Selecione um tipo de culto ou informe o nome de um novo tipo de culto.',
      })
      return
    }
    if (!isNewServiceType && !newServiceTypeId) {
      onFeedback({
        type: 'error',
        message: 'Selecione um tipo de culto ou informe o nome de um novo tipo de culto.',
      })
      return
    }

    createScheduleMutation.mutate()
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              Escalas e Repertório de Cultos
            </CardTitle>
            <CardDescription>
              Organize a equipe musical, confirme participações, defina a ordem das músicas e abra
              o Modo Ensaio para a equipe.
            </CardDescription>
          </div>

          {canManage && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                loading={bootstrapRolesMutation.isPending}
                onClick={() => {
                  onFeedback(null)
                  bootstrapRolesMutation.mutate()
                }}
              >
                <Sparkles className="h-4 w-4" />
                Gerar funções padrão
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onFeedback(null)
                  setIsCreatingSchedule((prev) => !prev)
                }}
              >
                {isCreatingSchedule ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {isCreatingSchedule ? 'Fechar formulário' : 'Nova escala de louvor'}
              </Button>
            </div>
          )}
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="relative xl:col-span-2">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Buscar escala por título, tipo de culto ou observação..."
                className="pl-11"
              />
            </div>

            <Select
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value as ScheduleStatusKey | 'ALL')}
            >
              <option value="ALL">Todos os status</option>
              {(Object.keys(labels.statusEscala) as ScheduleStatusKey[]).map((statusKey) => (
                <option key={statusKey} value={statusKey}>
                  {labels.statusEscala[statusKey]}
                </option>
              ))}
            </Select>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-border/60 bg-surface/60 px-4 py-2.5 text-sm font-medium text-foreground">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => onIncludeArchivedChange(e.target.checked)}
                className="h-4 w-4 rounded border-input text-primary"
              />
              Incluir arquivadas
            </label>
          </div>
        </CardContent>
      </Card>

      {canManage && isCreatingSchedule && (
        <Card className="border-primary/35">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-primary" />
              Nova escala de louvor
            </CardTitle>
            <CardDescription>
              Crie o culto já com a equipe musical e o repertório inicial, ou salve e ajuste depois.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-6" onSubmit={handleCreateScheduleSubmit}>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div className="space-y-2">
                  <Label htmlFor="new-schedule-type">Tipo de culto *</Label>
                  <Select
                    id="new-schedule-type"
                    value={isNewServiceType ? NEW_SERVICE_TYPE_SENTINEL : newServiceTypeId}
                    onChange={(e) => setNewServiceTypeId(e.target.value)}
                  >
                    {serviceTypes.map((serviceType) => (
                      <option key={serviceType.id} value={serviceType.id}>
                        {serviceType.name}
                      </option>
                    ))}
                    <option value={NEW_SERVICE_TYPE_SENTINEL}>+ Criar novo tipo de culto</option>
                  </Select>
                </div>

                {isNewServiceType && (
                  <div className="space-y-2">
                    <Label htmlFor="new-schedule-type-name">Nome do novo tipo de culto *</Label>
                    <Input
                      id="new-schedule-type-name"
                      value={newServiceTypeName}
                      onChange={(e) => setNewServiceTypeName(e.target.value)}
                      placeholder="Ex.: Culto de Domingo, Culto de Jovens"
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="new-schedule-date">Data e horário *</Label>
                  <Input
                    id="new-schedule-date"
                    type="datetime-local"
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="new-schedule-title">Título / tema (opcional)</Label>
                  <Input
                    id="new-schedule-title"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Ex.: Culto da Família, Santa Ceia"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="new-schedule-status">Status inicial</Label>
                  <Select
                    id="new-schedule-status"
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as ScheduleStatusKey)}
                  >
                    <option value="DRAFT">{labels.statusEscala.DRAFT}</option>
                    <option value="PUBLISHED">{labels.statusEscala.PUBLISHED}</option>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="new-schedule-notes">Observações gerais do culto</Label>
                <Textarea
                  id="new-schedule-notes"
                  rows={2}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Ex.: Passagem de som às 17h30, dress code, observações de transição..."
                />
              </div>

              <div className="grid gap-6 xl:grid-cols-2">
                {/* Initial team slots */}
                <div className="space-y-3 rounded-2xl border border-border/60 bg-surface/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        Equipe de louvor ({newSlots.length})
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Defina funções musicais e músicos escalados.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {serviceRoles.length === 0 ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          loading={bootstrapRolesMutation.isPending}
                          onClick={() => bootstrapRolesMutation.mutate()}
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          Gerar funções padrão
                        </Button>
                      ) : (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => loadAllRolesInto(setNewSlots)}
                          >
                            Carregar funções
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setNewSlots((prev) => [
                                ...prev,
                                {
                                  localId: makeLocalId(),
                                  roleId: serviceRoles[0]?.id ?? '',
                                  personId: '',
                                  confirmed: false,
                                  notes: '',
                                },
                              ])
                            }
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Função
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {newSlots.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border/70 p-4 text-center text-xs text-muted-foreground">
                      Nenhuma função adicionada ainda. Você pode adicionar agora ou depois.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {newSlots.map((slot) => (
                        <div
                          key={slot.localId}
                          className="grid gap-2 rounded-xl border border-border/60 bg-background/80 p-3 sm:grid-cols-[1fr_1.2fr_auto]"
                        >
                          <Select
                            value={slot.roleId}
                            onChange={(e) =>
                              setNewSlots((prev) =>
                                prev.map((item) =>
                                  item.localId === slot.localId
                                    ? { ...item, roleId: e.target.value }
                                    : item,
                                ),
                              )
                            }
                          >
                            <option value="">Função...</option>
                            {serviceRoles.map((role) => (
                              <option key={role.id} value={role.id}>
                                {role.name}
                              </option>
                            ))}
                          </Select>
                          <Select
                            value={slot.personId}
                            onChange={(e) =>
                              setNewSlots((prev) =>
                                prev.map((item) =>
                                  item.localId === slot.localId
                                    ? { ...item, personId: e.target.value }
                                    : item,
                                ),
                              )
                            }
                          >
                            <option value="">Em aberto</option>
                            {people.map((person) => (
                              <option key={person.id} value={person.id}>
                                {getPersonDisplayName(person)}
                              </option>
                            ))}
                          </Select>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label="Remover função"
                            onClick={() =>
                              setNewSlots((prev) =>
                                prev.filter((item) => item.localId !== slot.localId),
                              )
                            }
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Initial setlist */}
                <div className="space-y-3 rounded-2xl border border-border/60 bg-surface/50 p-4">
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      Repertório inicial ({newSetlist.length})
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Adicione músicas do banco de músicas desta filial.
                    </p>
                  </div>

                  <div className="flex gap-2">
                    <Select
                      value={newSongToAdd}
                      onChange={(e) => setNewSongToAdd(e.target.value)}
                      className="flex-1"
                    >
                      <option value="">Selecione uma música do banco...</option>
                      {songs.map((song) => (
                        <option key={song.id} value={song.id}>
                          {song.title}
                          {song.artist ? ` — ${song.artist}` : ''}
                          {song.musicalKey ? ` (${song.musicalKey})` : ''}
                        </option>
                      ))}
                    </Select>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={!newSongToAdd}
                      onClick={() => {
                        if (!newSongToAdd) return
                        setNewSetlist((prev) => [
                          ...prev,
                          {
                            localId: makeLocalId(),
                            songId: newSongToAdd,
                            keyOverride: '',
                            leaderPersonId: '',
                            notes: '',
                          },
                        ])
                        setNewSongToAdd('')
                      }}
                    >
                      <Plus className="h-4 w-4" />
                      Adicionar
                    </Button>
                  </div>

                  {newSetlist.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border/70 p-4 text-center text-xs text-muted-foreground">
                      Nenhuma música adicionada ainda.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {newSetlist.map((item, index) => {
                        const song = songById.get(item.songId)
                        return (
                          <div
                            key={item.localId}
                            className="space-y-2 rounded-xl border border-border/60 bg-background/80 p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-sm font-semibold text-foreground">
                                {index + 1}. {song?.title ?? 'Música'}
                                {song?.musicalKey ? (
                                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                                    (padrão: {song.musicalKey})
                                  </span>
                                ) : null}
                              </p>
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8"
                                  disabled={index === 0}
                                  onClick={() =>
                                    setNewSetlist((prev) => moveItem(prev, index, -1))
                                  }
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8"
                                  disabled={index === newSetlist.length - 1}
                                  onClick={() =>
                                    setNewSetlist((prev) => moveItem(prev, index, 1))
                                  }
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8"
                                  onClick={() =>
                                    setNewSetlist((prev) =>
                                      prev.filter((entry) => entry.localId !== item.localId),
                                    )
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                                </Button>
                              </div>
                            </div>

                            <div className="grid gap-2 sm:grid-cols-2">
                              <Input
                                value={item.keyOverride}
                                onChange={(e) =>
                                  setNewSetlist((prev) =>
                                    prev.map((entry) =>
                                      entry.localId === item.localId
                                        ? { ...entry, keyOverride: e.target.value }
                                        : entry,
                                    ),
                                  )
                                }
                                placeholder={`Tom do culto (padrão: ${song?.musicalKey || '—'})`}
                              />
                              <Select
                                value={item.leaderPersonId}
                                onChange={(e) =>
                                  setNewSetlist((prev) =>
                                    prev.map((entry) =>
                                      entry.localId === item.localId
                                        ? { ...entry, leaderPersonId: e.target.value }
                                        : entry,
                                    ),
                                  )
                                }
                              >
                                <option value="">Ministro (opcional)</option>
                                {people.map((person) => (
                                  <option key={person.id} value={person.id}>
                                    {getPersonDisplayName(person)}
                                  </option>
                                ))}
                              </Select>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setIsCreatingSchedule(false)}
                >
                  Cancelar
                </Button>
                <Button type="submit" loading={createScheduleMutation.isPending}>
                  {createScheduleMutation.isPending ? (
                    <RefreshCcw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Criar escala de louvor
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {isLoadingSchedules ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            Carregando escalas de louvor...
          </CardContent>
        </Card>
      ) : schedulesError ? (
        <Card>
          <CardContent className="p-6 text-sm text-destructive">
            {getErrorMessage(schedulesError)}
          </CardContent>
        </Card>
      ) : schedules.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center">
            <p className="text-base font-semibold text-foreground">
              {deferredSearch
                ? 'Nenhuma escala encontrada para o filtro informado'
                : 'Nenhuma escala cadastrada nesta filial'}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {canManage
                ? 'Clique em "Nova escala de louvor" para programar o próximo culto e seu repertório.'
                : 'Assim que a liderança publicar uma escala, ela aparecerá aqui.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,0.42fr)_minmax(0,0.58fr)]">
          {/* Left column: Schedule list */}
          <div className="space-y-3">
            {schedules.map((schedule) => {
              const isSelected = selectedSchedule?.id === schedule.id
              const confirmedCount = schedule.slots.filter(
                (slot) => slot.personId && slot.confirmed,
              ).length
              const assignedCount = schedule.slots.filter((slot) => Boolean(slot.personId)).length

              return (
                <div
                  key={schedule.id}
                  onClick={() => {
                    setSelectedScheduleId(schedule.id)
                    onFeedback(null)
                  }}
                  className={`cursor-pointer rounded-2xl border p-4 transition-all ${
                    isSelected
                      ? 'border-primary/50 bg-primary/5 shadow-panel'
                      : 'border-border/60 bg-surface/75 hover:border-primary/25'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant={getScheduleStatusBadgeVariant(schedule.status)}>
                      {labels.statusEscala[schedule.status]}
                    </Badge>
                    <span className="text-xs font-medium text-muted-foreground">
                      {formatScheduleDateTime(schedule.date)}
                    </span>
                  </div>

                  <p className="mt-2 font-display text-base font-semibold text-foreground">
                    {schedule.title || schedule.serviceType.name}
                  </p>
                  {schedule.title && (
                    <p className="text-xs text-muted-foreground">{schedule.serviceType.name}</p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <ListMusic className="h-3.5 w-3.5 text-primary" />
                      {schedule.setlistItems.length} música(s)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 text-primary" />
                      {assignedCount}/{schedule.slots.length} escalado(s)
                    </span>
                    {assignedCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-success">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {confirmedCount} confirmado(s)
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Right column: Selected schedule detail */}
          {selectedSchedule && (
            <div className="space-y-6">
              <Card>
                <CardHeader className="gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={getScheduleStatusBadgeVariant(selectedSchedule.status)}>
                        {labels.statusEscala[selectedSchedule.status]}
                      </Badge>
                      <Badge variant="outline">{selectedSchedule.serviceType.name}</Badge>
                    </div>
                    <CardTitle className="pt-1">
                      {selectedSchedule.title || selectedSchedule.serviceType.name}
                    </CardTitle>
                    <CardDescription className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" />
                      {formatScheduleDateTime(selectedSchedule.date)} · {selectedSchedule.branch.name}
                    </CardDescription>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canManage && (
                      <Select
                        aria-label="Status da escala"
                        value={selectedSchedule.status}
                        disabled={updateScheduleStatusMutation.isPending}
                        onChange={(e) =>
                          updateScheduleStatusMutation.mutate({
                            scheduleId: selectedSchedule.id,
                            status: e.target.value as ScheduleStatusKey,
                          })
                        }
                        className="h-9 w-36 text-xs"
                      >
                        {(Object.keys(labels.statusEscala) as ScheduleStatusKey[]).map(
                          (statusKey) => (
                            <option key={statusKey} value={statusKey}>
                              {labels.statusEscala[statusKey]}
                            </option>
                          ),
                        )}
                      </Select>
                    )}

                    <Button
                      type="button"
                      size="sm"
                      onClick={() => onOpenRehearsal(selectedSchedule)}
                    >
                      <Play className="h-4 w-4" />
                      Modo Ensaio
                    </Button>
                  </div>
                </CardHeader>

                {selectedSchedule.notes && (
                  <CardContent className="pt-0">
                    <div className="rounded-xl border border-border/60 bg-surface/60 px-4 py-3 text-sm text-foreground">
                      <span className="font-semibold text-muted-foreground">Observações: </span>
                      {selectedSchedule.notes}
                    </div>
                  </CardContent>
                )}
              </Card>

              {/* Setlist section */}
              <Card>
                <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <ListMusic className="h-5 w-5 text-primary" />
                      Repertório do culto ({selectedSchedule.setlistItems.length})
                    </CardTitle>
                    <CardDescription>
                      Ordem das músicas, tom efetivo para este culto, ministro e links de referência.
                    </CardDescription>
                  </div>

                  {canManage && !isEditingSetlist && (
                    <Button type="button" size="sm" variant="outline" onClick={openSetlistEditor}>
                      <Edit3 className="h-4 w-4" />
                      Editar repertório
                    </Button>
                  )}
                </CardHeader>

                <CardContent className="space-y-4">
                  {isEditingSetlist ? (
                    <div className="space-y-4">
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Select
                          value={songToAdd}
                          onChange={(e) => setSongToAdd(e.target.value)}
                          className="flex-1"
                        >
                          <option value="">Adicionar música do banco...</option>
                          {songs.map((song) => (
                            <option key={song.id} value={song.id}>
                              {song.title}
                              {song.artist ? ` — ${song.artist}` : ''}
                              {song.musicalKey ? ` (Tom ${song.musicalKey})` : ''}
                            </option>
                          ))}
                        </Select>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={!songToAdd}
                          onClick={() => {
                            if (!songToAdd) return
                            setDraftSetlist((prev) => [
                              ...prev,
                              {
                                localId: makeLocalId(),
                                songId: songToAdd,
                                keyOverride: '',
                                leaderPersonId: '',
                                notes: '',
                              },
                            ])
                            setSongToAdd('')
                          }}
                        >
                          <Plus className="h-4 w-4" />
                          Adicionar
                        </Button>
                      </div>

                      {draftSetlist.length === 0 ? (
                        <p className="rounded-2xl border border-dashed border-border/80 p-6 text-center text-sm text-muted-foreground">
                          Nenhuma música no repertório. Selecione músicas acima ou salve vazio.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {draftSetlist.map((item, index) => {
                            const songFromLookup = songById.get(item.songId)
                            const songFromExisting = selectedSchedule.setlistItems.find(
                              (entry) => entry.songId === item.songId,
                            )?.song
                            const song = songFromLookup ?? songFromExisting

                            return (
                              <div
                                key={item.localId}
                                className="space-y-3 rounded-2xl border border-border/70 bg-surface/65 p-4"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-semibold text-foreground">
                                      {index + 1}. {song?.title ?? 'Música'}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                      {song?.artist || 'Artista não informado'}
                                      {song?.musicalKey ? ` · Tom padrão: ${song.musicalKey}` : ''}
                                      {song?.bpm ? ` · ${song.bpm} BPM` : ''}
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-1">
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="outline"
                                      className="h-8 w-8"
                                      disabled={index === 0}
                                      aria-label="Mover para cima"
                                      onClick={() =>
                                        setDraftSetlist((prev) => moveItem(prev, index, -1))
                                      }
                                    >
                                      <ArrowUp className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="outline"
                                      className="h-8 w-8"
                                      disabled={index === draftSetlist.length - 1}
                                      aria-label="Mover para baixo"
                                      onClick={() =>
                                        setDraftSetlist((prev) => moveItem(prev, index, 1))
                                      }
                                    >
                                      <ArrowDown className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      className="h-8 w-8"
                                      aria-label="Remover música"
                                      onClick={() =>
                                        setDraftSetlist((prev) =>
                                          prev.filter((entry) => entry.localId !== item.localId),
                                        )
                                      }
                                    >
                                      <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                  </div>
                                </div>

                                <div className="grid gap-3 md:grid-cols-3">
                                  <div className="space-y-1">
                                    <Label className="text-xs">Tom no culto</Label>
                                    <Input
                                      list="setlist-musical-keys"
                                      value={item.keyOverride}
                                      onChange={(e) =>
                                        setDraftSetlist((prev) =>
                                          prev.map((entry) =>
                                            entry.localId === item.localId
                                              ? { ...entry, keyOverride: e.target.value }
                                              : entry,
                                          ),
                                        )
                                      }
                                      placeholder={song?.musicalKey || 'Padrão'}
                                    />
                                  </div>

                                  <div className="space-y-1">
                                    <Label className="text-xs">Ministro / líder</Label>
                                    <Select
                                      value={item.leaderPersonId}
                                      onChange={(e) =>
                                        setDraftSetlist((prev) =>
                                          prev.map((entry) =>
                                            entry.localId === item.localId
                                              ? { ...entry, leaderPersonId: e.target.value }
                                              : entry,
                                          ),
                                        )
                                      }
                                    >
                                      <option value="">Sem ministro definido</option>
                                      {people.map((person) => (
                                        <option key={person.id} value={person.id}>
                                          {getPersonDisplayName(person)}
                                        </option>
                                      ))}
                                    </Select>
                                  </div>

                                  <div className="space-y-1">
                                    <Label className="text-xs">Observação</Label>
                                    <Input
                                      value={item.notes}
                                      onChange={(e) =>
                                        setDraftSetlist((prev) =>
                                          prev.map((entry) =>
                                            entry.localId === item.localId
                                              ? { ...entry, notes: e.target.value }
                                              : entry,
                                          ),
                                        )
                                      }
                                      placeholder="Ex.: Emendar com a próxima..."
                                    />
                                  </div>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}

                      <datalist id="setlist-musical-keys">
                        {COMMON_MUSICAL_KEYS.map((key) => (
                          <option key={key} value={key} />
                        ))}
                      </datalist>

                      <div className="flex justify-end gap-2 pt-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => setIsEditingSetlist(false)}
                        >
                          Cancelar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          loading={saveSetlistMutation.isPending}
                          onClick={() => {
                            onFeedback(null)
                            saveSetlistMutation.mutate()
                          }}
                        >
                          <Save className="h-4 w-4" />
                          Salvar repertório
                        </Button>
                      </div>
                    </div>
                  ) : selectedSchedule.setlistItems.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border/80 p-6 text-center">
                      <p className="text-sm font-semibold text-foreground">
                        Repertório ainda não definido
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {canManage
                          ? 'Clique em "Editar repertório" para adicionar músicas do banco.'
                          : 'Nenhuma música foi adicionada a esta escala ainda.'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {selectedSchedule.setlistItems.map((item, index) => {
                        const effectiveKey = getEffectiveKey(item)
                        const isOverridden = Boolean(
                          item.keyOverride &&
                            item.song.musicalKey &&
                            item.keyOverride !== item.song.musicalKey,
                        )

                        return (
                          <div
                            key={item.id}
                            className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-surface/75 p-4 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                                  {index + 1}
                                </span>
                                <p className="truncate font-display text-sm font-semibold text-foreground sm:text-base">
                                  {item.song.title}
                                </p>
                                {effectiveKey && (
                                  <Badge variant="info">
                                    Tom {effectiveKey}
                                    {isOverridden ? ` (orig. ${item.song.musicalKey})` : ''}
                                  </Badge>
                                )}
                                {item.song.bpm && (
                                  <Badge variant="secondary">{item.song.bpm} BPM</Badge>
                                )}
                              </div>

                              <p className="text-xs text-muted-foreground">
                                {item.song.artist || 'Artista não informado'}
                                {item.leaderPerson
                                  ? ` · Ministro: ${getPersonShortName(item.leaderPerson)}`
                                  : ''}
                              </p>

                              {item.notes && (
                                <p className="text-xs text-foreground/85">Obs.: {item.notes}</p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {item.song.youtubeUrl && (
                                <Button type="button" size="sm" variant="outline" asChild>
                                  <a
                                    href={item.song.youtubeUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    <Youtube className="h-4 w-4 text-destructive" />
                                    YouTube
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                </Button>
                              )}
                              {item.song.chordChartUrl && (
                                <Button type="button" size="sm" variant="outline" asChild>
                                  <a
                                    href={item.song.chordChartUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    <FileMusic className="h-4 w-4 text-primary" />
                                    Cifra
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                </Button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Musicians / Slots section */}
              <Card>
                <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Mic2 className="h-5 w-5 text-primary" />
                      Equipe de músicos ({selectedSchedule.slots.length})
                    </CardTitle>
                    <CardDescription>
                      Instrumentistas, vocais e equipe técnica com status de confirmação.
                    </CardDescription>
                  </div>

                  {canManage && !isEditingSlots && (
                    <Button type="button" size="sm" variant="outline" onClick={openSlotsEditor}>
                      <Edit3 className="h-4 w-4" />
                      Editar equipe
                    </Button>
                  )}
                </CardHeader>

                <CardContent className="space-y-4">
                  {isEditingSlots ? (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-muted-foreground">
                          Adicione ou edite as posições da banda e equipe técnica.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            loading={bootstrapRolesMutation.isPending}
                            onClick={() => bootstrapRolesMutation.mutate()}
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Funções padrão
                          </Button>
                          {serviceRoles.length > 0 && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => loadAllRolesInto(setDraftSlots)}
                              >
                                Carregar todas
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() =>
                                  setDraftSlots((prev) => [
                                    ...prev,
                                    {
                                      localId: makeLocalId(),
                                      roleId: serviceRoles[0]?.id ?? '',
                                      personId: '',
                                      confirmed: false,
                                      notes: '',
                                    },
                                  ])
                                }
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Adicionar função
                              </Button>
                            </>
                          )}
                        </div>
                      </div>

                      {draftSlots.length === 0 ? (
                        <p className="rounded-2xl border border-dashed border-border/80 p-6 text-center text-sm text-muted-foreground">
                          Nenhuma posição na equipe. Clique em "Adicionar função" ou "Carregar todas".
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {draftSlots.map((slot) => (
                            <div
                              key={slot.localId}
                              className="space-y-2.5 rounded-2xl border border-border/70 bg-surface/65 p-3.5"
                            >
                              <div className="grid gap-2.5 md:grid-cols-[1fr_1.3fr_auto]">
                                <Select
                                  value={slot.roleId}
                                  onChange={(e) =>
                                    setDraftSlots((prev) =>
                                      prev.map((entry) =>
                                        entry.localId === slot.localId
                                          ? { ...entry, roleId: e.target.value }
                                          : entry,
                                      ),
                                    )
                                  }
                                >
                                  <option value="">Selecione a função...</option>
                                  {serviceRoles.map((role) => (
                                    <option key={role.id} value={role.id}>
                                      {role.name}
                                    </option>
                                  ))}
                                </Select>

                                <Select
                                  value={slot.personId}
                                  onChange={(e) =>
                                    setDraftSlots((prev) =>
                                      prev.map((entry) =>
                                        entry.localId === slot.localId
                                          ? {
                                              ...entry,
                                              personId: e.target.value,
                                              confirmed: e.target.value ? entry.confirmed : false,
                                            }
                                          : entry,
                                      ),
                                    )
                                  }
                                >
                                  <option value="">Em aberto</option>
                                  {people.map((person) => (
                                    <option key={person.id} value={person.id}>
                                      {getPersonDisplayName(person)}
                                    </option>
                                  ))}
                                </Select>

                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  aria-label="Remover posição"
                                  onClick={() =>
                                    setDraftSlots((prev) =>
                                      prev.filter((entry) => entry.localId !== slot.localId),
                                    )
                                  }
                                >
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              </div>

                              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                <Input
                                  value={slot.notes}
                                  onChange={(e) =>
                                    setDraftSlots((prev) =>
                                      prev.map((entry) =>
                                        entry.localId === slot.localId
                                          ? { ...entry, notes: e.target.value }
                                          : entry,
                                      ),
                                    )
                                  }
                                  placeholder="Observação da função (ex.: Backing, 2ª voz, Violão base...)"
                                  className="flex-1"
                                />
                                <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap text-xs font-medium text-foreground">
                                  <input
                                    type="checkbox"
                                    disabled={!slot.personId}
                                    checked={slot.confirmed}
                                    onChange={(e) =>
                                      setDraftSlots((prev) =>
                                        prev.map((entry) =>
                                          entry.localId === slot.localId
                                            ? { ...entry, confirmed: e.target.checked }
                                            : entry,
                                        ),
                                      )
                                    }
                                    className="h-4 w-4 rounded border-input text-primary"
                                  />
                                  Confirmado
                                </label>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex justify-end gap-2 pt-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => setIsEditingSlots(false)}
                        >
                          Cancelar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          loading={saveSlotsMutation.isPending}
                          onClick={() => {
                            onFeedback(null)
                            saveSlotsMutation.mutate()
                          }}
                        >
                          <Save className="h-4 w-4" />
                          Salvar equipe
                        </Button>
                      </div>
                    </div>
                  ) : selectedSchedule.slots.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border/80 p-6 text-center">
                      <p className="text-sm font-semibold text-foreground">
                        Nenhum músico escalado ainda
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {canManage
                          ? 'Clique em "Editar equipe" para escalar vocais, banda e equipe técnica.'
                          : 'A equipe desta escala ainda está sendo definida.'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {selectedSchedule.slots.map((slot) => {
                        const canToggleConfirm =
                          Boolean(slot.personId) &&
                          (canManage || (currentPersonId !== null && slot.personId === currentPersonId))

                        return (
                          <div
                            key={slot.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-surface/75 px-4 py-3"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="outline">{slot.role.name}</Badge>
                                <p className="truncate text-sm font-semibold text-foreground">
                                  {getPersonDisplayName(slot.person)}
                                </p>
                              </div>
                              {slot.notes && (
                                <p className="mt-1 text-xs text-muted-foreground">{slot.notes}</p>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              {!slot.personId ? (
                                <Badge variant="secondary">Vaga aberta</Badge>
                              ) : slot.confirmed ? (
                                <Badge variant="success">Confirmado</Badge>
                              ) : (
                                <Badge variant="warning">Pendente</Badge>
                              )}

                              {canToggleConfirm && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={slot.confirmed ? 'outline' : 'soft'}
                                  disabled={confirmSlotMutation.isPending}
                                  onClick={() =>
                                    confirmSlotMutation.mutate({
                                      scheduleId: selectedSchedule.id,
                                      slotId: slot.id,
                                      confirmed: !slot.confirmed,
                                    })
                                  }
                                >
                                  <CheckCircle2 className="h-4 w-4" />
                                  {slot.confirmed ? 'Desconfirmar' : 'Confirmar'}
                                </Button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
