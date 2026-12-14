import { useEffect, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { labels } from '@my-church/shared'
import { CalendarCheck2, CheckCircle2, RefreshCcw, Save, Search, UserCheck, XCircle } from 'lucide-react'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  DAYS_OF_WEEK,
  SHORT_DAY_LABELS,
  getErrorMessage,
  type DayOfWeekValue,
  type FeedbackMessage,
  type MemberAvailabilityRecord,
  type SchedulePersonOption,
} from './types'

interface AvailabilityTabProps {
  people: SchedulePersonOption[]
  availabilities: MemberAvailabilityRecord[]
  canManageSchedules: boolean
  currentPersonId: string | null
  onSaved: () => void
}

interface DayDraft {
  dayOfWeek: DayOfWeekValue
  isAvailable: boolean
  notes: string
}

function buildWeekDraft(
  personId: string,
  availabilities: MemberAvailabilityRecord[],
): DayDraft[] {
  const byDay = new Map<number, MemberAvailabilityRecord>()
  for (const item of availabilities) {
    if (item.personId === personId) {
      byDay.set(item.dayOfWeek, item)
    }
  }

  return DAYS_OF_WEEK.map((day) => {
    const existing = byDay.get(day)
    return {
      dayOfWeek: day,
      isAvailable: existing ? existing.isAvailable : true,
      notes: existing?.notes ?? '',
    }
  })
}

export function AvailabilityTab({
  people,
  availabilities,
  canManageSchedules,
  currentPersonId,
  onSaved,
}: AvailabilityTabProps) {
  const [personSearch, setPersonSearch] = useState('')
  const [selectedPersonId, setSelectedPersonId] = useState('')
  const [daysDraft, setDaysDraft] = useState<DayDraft[]>([])
  const [dirty, setDirty] = useState(false)
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

  const selectablePeople = useMemo(() => {
    if (canManageSchedules) return people
    if (!currentPersonId) return []
    return people.filter((person) => person.id === currentPersonId)
  }, [canManageSchedules, currentPersonId, people])

  const filteredPeople = useMemo(() => {
    const term = personSearch.trim().toLowerCase()
    if (!term) return selectablePeople
    return selectablePeople.filter((person) => person.fullName.toLowerCase().includes(term))
  }, [personSearch, selectablePeople])

  const unavailableCountByPerson = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of availabilities) {
      if (!item.isAvailable) {
        counts.set(item.personId, (counts.get(item.personId) ?? 0) + 1)
      }
    }
    return counts
  }, [availabilities])

  useEffect(() => {
    if (selectablePeople.length === 0) {
      setSelectedPersonId('')
      return
    }

    const stillExists = selectablePeople.some((person) => person.id === selectedPersonId)
    if (!stillExists) {
      const preferred =
        selectablePeople.find((person) => person.id === currentPersonId)?.id ??
        selectablePeople[0].id
      setSelectedPersonId(preferred)
    }
  }, [selectablePeople, selectedPersonId, currentPersonId])

  useEffect(() => {
    if (!selectedPersonId) {
      setDaysDraft([])
      setDirty(false)
      return
    }
    setDaysDraft(buildWeekDraft(selectedPersonId, availabilities))
    setDirty(false)
  }, [selectedPersonId, availabilities])

  const saveMutation = useMutation({
    mutationFn: () =>
      api.put(`/schedules/availability/${selectedPersonId}`, {
        days: daysDraft.map((day) => ({
          dayOfWeek: day.dayOfWeek,
          isAvailable: day.isAvailable,
          notes: day.notes.trim() || null,
        })),
      }),
    onSuccess: () => {
      setDirty(false)
      setFeedback({ type: 'success', message: 'Disponibilidade semanal salva com sucesso.' })
      onSaved()
    },
    onError: (error) => {
      setFeedback({ type: 'error', message: getErrorMessage(error) })
    },
  })

  const selectedPerson = selectablePeople.find((person) => person.id === selectedPersonId) ?? null
  const unavailableDaysCount = daysDraft.filter((day) => !day.isAvailable).length

  function updateDay(dayOfWeek: DayOfWeekValue, patch: Partial<Omit<DayDraft, 'dayOfWeek'>>) {
    setDaysDraft((prev) =>
      prev.map((day) => (day.dayOfWeek === dayOfWeek ? { ...day, ...patch } : day)),
    )
    setDirty(true)
    setFeedback(null)
  }

  function markAll(isAvailable: boolean) {
    setDaysDraft((prev) => prev.map((day) => ({ ...day, isAvailable })))
    setDirty(true)
    setFeedback(null)
  }

  return (
    <Card>
      <CardHeader className="gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <CalendarCheck2 className="h-5 w-5 text-primary" />
            Disponibilidade semanal dos integrantes
          </CardTitle>
          <CardDescription>
            Defina em quais dias da semana cada membro pode servir. Ao montar uma escala, o sistema
            exibe um alerta visual se alguem estiver indisponivel no dia escolhido.
          </CardDescription>
        </div>
        {selectedPerson && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => markAll(true)}>
              Todos disponiveis
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => markAll(false)}>
              Todos indisponiveis
            </Button>
          </div>
        )}
      </CardHeader>

      <CardContent className="space-y-5">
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

        {selectablePeople.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border/80 p-8 text-center">
            <p className="text-sm font-semibold text-foreground">
              {canManageSchedules
                ? 'Nenhuma pessoa ativa encontrada nesta filial'
                : 'Sua conta ainda nao possui um cadastro de membro vinculado'}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {canManageSchedules
                ? 'Cadastre membros na filial para configurar a disponibilidade semanal.'
                : 'Solicite a secretaria o vinculo da sua conta ao seu cadastro de membro.'}
            </p>
          </div>
        ) : (
          <>
            <div className="grid gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)]">
              {canManageSchedules && (
                <div className="space-y-1.5">
                  <Label htmlFor="availability-search">Filtrar membro</Label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="availability-search"
                      value={personSearch}
                      onChange={(e) => setPersonSearch(e.target.value)}
                      placeholder="Buscar por nome..."
                      className="pl-11"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="availability-person">Membro / integrante</Label>
                <Select
                  id="availability-person"
                  value={selectedPersonId}
                  onChange={(e) => {
                    setSelectedPersonId(e.target.value)
                    setFeedback(null)
                  }}
                  disabled={!canManageSchedules}
                >
                  {filteredPeople.length === 0 ? (
                    <option value="">Nenhum membro encontrado</option>
                  ) : (
                    filteredPeople.map((person) => {
                      const unavailableCount = unavailableCountByPerson.get(person.id) ?? 0
                      return (
                        <option key={person.id} value={person.id}>
                          {person.fullName}
                          {unavailableCount > 0
                            ? ` (${unavailableCount} dia(s) indisponivel)`
                            : ''}
                        </option>
                      )
                    })
                  )}
                </Select>
              </div>
            </div>

            {selectedPerson && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 bg-surface/60 px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <UserCheck className="h-4 w-4 text-primary" />
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        {selectedPerson.fullName}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {labels.tipoPessoa[selectedPerson.category]}
                        {selectedPerson.phone ? ` · ${selectedPerson.phone}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={unavailableDaysCount === 0 ? 'success' : 'warning'}>
                      {7 - unavailableDaysCount} disponivel(is) · {unavailableDaysCount}{' '}
                      indisponivel(is)
                    </Badge>
                    {dirty && <Badge variant="info">Alteracoes nao salvas</Badge>}
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-7">
                  {daysDraft.map((day) => (
                    <div
                      key={day.dayOfWeek}
                      className={`flex flex-col justify-between gap-3 rounded-2xl border p-3.5 transition-colors ${
                        day.isAvailable
                          ? 'border-border/60 bg-surface/75'
                          : 'border-amber-500/45 bg-amber-500/5'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                            {SHORT_DAY_LABELS[day.dayOfWeek]}
                          </span>
                          <Badge variant={day.isAvailable ? 'success' : 'warning'}>
                            {day.isAvailable ? 'Livre' : 'Indisp.'}
                          </Badge>
                        </div>
                        <p className="text-sm font-semibold text-foreground">
                          {labels.diaDaSemana[day.dayOfWeek]}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant={day.isAvailable ? 'default' : 'outline'}
                          className="h-8 px-2 text-xs"
                          onClick={() => updateDay(day.dayOfWeek, { isAvailable: true })}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Sim
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={!day.isAvailable ? 'destructive' : 'outline'}
                          className="h-8 px-2 text-xs"
                          onClick={() => updateDay(day.dayOfWeek, { isAvailable: false })}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Nao
                        </Button>
                      </div>

                      <div className="space-y-1">
                        <Label
                          htmlFor={`availability-note-${day.dayOfWeek}`}
                          className="text-[11px] text-muted-foreground"
                        >
                          Observacao
                        </Label>
                        <Input
                          id={`availability-note-${day.dayOfWeek}`}
                          value={day.notes}
                          onChange={(e) => updateDay(day.dayOfWeek, { notes: e.target.value })}
                          placeholder="Ex.: Apenas a noite"
                          className="h-9 text-xs"
                          maxLength={240}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    type="button"
                    disabled={!selectedPersonId || saveMutation.isPending}
                    loading={saveMutation.isPending}
                    onClick={() => saveMutation.mutate()}
                  >
                    {saveMutation.isPending ? (
                      <RefreshCcw className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Salvar disponibilidade
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
