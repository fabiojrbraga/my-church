import { useDeferredValue, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, ListMusic, Music, Music2 } from 'lucide-react'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select } from '@/components/ui/select'
import { RehearsalModeModal } from './RehearsalModeModal'
import { SchedulesTab } from './SchedulesTab'
import { SongBankTab } from './SongBankTab'
import {
  formatScheduleDateOnly,
  getErrorMessage,
  type FeedbackMessage,
  type ScheduleStatusKey,
  type WorshipLookupsResponse,
  type WorshipScheduleRecord,
} from './types'

type ActiveTab = 'schedules' | 'songs'

export function WorshipPage() {
  const queryClient = useQueryClient()

  const [activeTab, setActiveTab] = useState<ActiveTab>('schedules')
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)
  const [rehearsalScheduleId, setRehearsalScheduleId] = useState<string | null>(null)

  // Schedule filters lifted here so KPI cards stay aligned with loaded branch schedules
  const [scheduleSearch, setScheduleSearch] = useState('')
  const deferredScheduleSearch = useDeferredValue(scheduleSearch)
  const [scheduleStatusFilter, setScheduleStatusFilter] = useState<ScheduleStatusKey | 'ALL'>('ALL')
  const [includeArchivedSchedules, setIncludeArchivedSchedules] = useState(false)

  const lookupsQuery = useQuery({
    queryKey: ['worship-lookups', selectedBranchId],
    queryFn: () =>
      api
        .get<WorshipLookupsResponse>('/worship/lookups', {
          params: { branchId: selectedBranchId || undefined },
        })
        .then((res) => res.data),
  })

  const effectiveBranchId = lookupsQuery.data?.activeBranchId ?? ''

  const schedulesQuery = useQuery({
    queryKey: [
      'worship-schedules',
      effectiveBranchId,
      deferredScheduleSearch,
      scheduleStatusFilter,
      includeArchivedSchedules,
    ],
    enabled: Boolean(effectiveBranchId),
    queryFn: () =>
      api
        .get<{ items: WorshipScheduleRecord[] }>('/worship/schedules', {
          params: {
            branchId: effectiveBranchId,
            search: deferredScheduleSearch || undefined,
            status: scheduleStatusFilter !== 'ALL' ? scheduleStatusFilter : undefined,
            includeArchived: includeArchivedSchedules,
          },
        })
        .then((res) => res.data.items),
  })

  const schedules = schedulesQuery.data ?? []

  const rehearsalSchedule = useMemo(
    () => schedules.find((schedule) => schedule.id === rehearsalScheduleId) ?? null,
    [schedules, rehearsalScheduleId],
  )

  const kpis = useMemo(() => {
    const now = Date.now()
    const upcoming = schedules
      .filter((schedule) => new Date(schedule.date).getTime() >= now - 6 * 60 * 60 * 1000)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

    const totalAssigned = schedules.reduce(
      (sum, schedule) => sum + schedule.slots.filter((slot) => Boolean(slot.personId)).length,
      0,
    )
    const totalConfirmed = schedules.reduce(
      (sum, schedule) =>
        sum + schedule.slots.filter((slot) => Boolean(slot.personId) && slot.confirmed).length,
      0,
    )

    return {
      totalSchedules: schedules.length,
      nextSchedule: upcoming[0] ?? null,
      activeSongs: lookupsQuery.data?.songs.length ?? 0,
      totalAssigned,
      totalConfirmed,
    }
  }, [schedules, lookupsQuery.data?.songs.length])

  function refreshWorshipData() {
    queryClient.invalidateQueries({ queryKey: ['worship-lookups'] })
    queryClient.invalidateQueries({ queryKey: ['worship-schedules'] })
    queryClient.invalidateQueries({ queryKey: ['worship-songs'] })
  }

  return (
    <div className="page-grid">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Escalas listadas
            </p>
            <p className="mt-2 font-display text-3xl font-semibold text-foreground">
              {kpis.totalSchedules}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Próximo culto
            </p>
            <p className="mt-2 truncate font-display text-xl font-semibold text-primary">
              {kpis.nextSchedule
                ? formatScheduleDateOnly(kpis.nextSchedule.date)
                : 'Nenhum agendado'}
            </p>
            {kpis.nextSchedule && (
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {kpis.nextSchedule.title || kpis.nextSchedule.serviceType.name}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Músicas ativas no banco
            </p>
            <p className="mt-2 font-display text-3xl font-semibold text-foreground">
              {kpis.activeSongs}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Confirmações da equipe
            </p>
            <p className="mt-2 font-display text-3xl font-semibold text-success">
              {kpis.totalConfirmed}
              <span className="text-lg font-normal text-muted-foreground">
                /{kpis.totalAssigned}
              </span>
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Music2 className="h-5 w-5 text-primary" />
              Ministério de Louvor
            </CardTitle>
            <CardDescription>
              Gestão integrada de escalas musicais, repertório de cultos, banco de músicas e modo
              ensaio.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {lookupsQuery.data?.canManageAllBranches && lookupsQuery.data.branches.length > 1 && (
              <Select
                aria-label="Selecionar filial"
                value={effectiveBranchId}
                onChange={(e) => {
                  setSelectedBranchId(e.target.value)
                  setRehearsalScheduleId(null)
                  setFeedback(null)
                }}
                className="w-56"
              >
                {lookupsQuery.data.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            )}

            <div className="inline-flex rounded-2xl border border-border/70 bg-surface/70 p-1">
              <Button
                type="button"
                size="sm"
                variant={activeTab === 'schedules' ? 'default' : 'ghost'}
                onClick={() => {
                  setActiveTab('schedules')
                  setFeedback(null)
                }}
              >
                <Calendar className="h-4 w-4" />
                Escalas e Repertório
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeTab === 'songs' ? 'default' : 'ghost'}
                onClick={() => {
                  setActiveTab('songs')
                  setFeedback(null)
                }}
              >
                <Music className="h-4 w-4" />
                Banco de Músicas
              </Button>
            </div>
          </div>
        </CardHeader>

        {feedback && (
          <CardContent className="pt-0">
            <div
              className={`rounded-[1.25rem] border px-4 py-3 text-sm ${
                feedback.type === 'success'
                  ? 'border-success/20 bg-success/10 text-success'
                  : 'border-destructive/20 bg-destructive/10 text-destructive'
              }`}
            >
              {feedback.message}
            </div>
          </CardContent>
        )}
      </Card>

      {lookupsQuery.isLoading ? (
        <Card>
          <CardContent className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
            <ListMusic className="h-4 w-4 animate-pulse text-primary" />
            Carregando dados do módulo de louvor...
          </CardContent>
        </Card>
      ) : lookupsQuery.isError || !lookupsQuery.data ? (
        <Card>
          <CardContent className="p-6 text-sm text-destructive">
            {getErrorMessage(lookupsQuery.error)}
          </CardContent>
        </Card>
      ) : activeTab === 'schedules' ? (
        <SchedulesTab
          key={effectiveBranchId}
          branchId={effectiveBranchId}
          lookups={lookupsQuery.data}
          schedules={schedules}
          isLoadingSchedules={schedulesQuery.isLoading}
          schedulesError={schedulesQuery.isError ? schedulesQuery.error : null}
          search={scheduleSearch}
          onSearchChange={setScheduleSearch}
          statusFilter={scheduleStatusFilter}
          onStatusFilterChange={setScheduleStatusFilter}
          includeArchived={includeArchivedSchedules}
          onIncludeArchivedChange={setIncludeArchivedSchedules}
          onFeedback={setFeedback}
          onDataChanged={refreshWorshipData}
          onOpenRehearsal={(schedule) => setRehearsalScheduleId(schedule.id)}
        />
      ) : (
        <SongBankTab
          key={effectiveBranchId}
          branchId={effectiveBranchId}
          canManage={lookupsQuery.data.canManage}
          onFeedback={setFeedback}
          onSongsChanged={refreshWorshipData}
        />
      )}

      {rehearsalSchedule && (
        <RehearsalModeModal
          schedule={rehearsalSchedule}
          onClose={() => setRehearsalScheduleId(null)}
        />
      )}
    </div>
  )
}
