import { useDeferredValue, useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { z } from 'zod'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { labels } from '@my-church/shared'
import {
  Calendar,
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  ImagePlus,
  MapPin,
  Plus,
  RefreshCcw,
  Save,
  Search,
  Trash2,
  Upload,
  Users,
} from 'lucide-react'
import { api } from '@/lib/api'
import { useBranding } from '@/components/BrandingProvider'
import { buildPublicSiteUrl } from '@/config/links'
import { useAuthStore } from '@/stores/auth.store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { EventRegistrationsPanel } from './EventRegistrationsPanel'
import type { EventOptionsResponse, EventRecord, EventStatusKey } from './types'

type EventPeriodFilter = 'all' | 'upcoming' | 'past'
type EventVisibilityFilter = 'all' | 'public' | 'internal'
type FeedbackMessage = { type: 'success' | 'error'; message: string }
type ActiveTab = 'details' | 'registrations'

const MANAGEMENT_ROLES = [
  'SUPER_ADMIN',
  'BOARD_MEMBER',
  'BRANCH_ADMIN',
  'SECRETARY',
  'MINISTRY_LEADER',
]

const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

const statusBadgeVariants: Record<
  EventStatusKey,
  'secondary' | 'success' | 'destructive' | 'info'
> = {
  DRAFT: 'secondary',
  PUBLISHED: 'success',
  CANCELLED: 'destructive',
  FINISHED: 'info',
}

const eventFormSchema = z
  .object({
    branchId: z.string().optional(),
    title: z.string().trim().min(2, 'Informe o titulo do evento').max(160),
    description: z.string().max(4000).optional(),
    location: z.string().max(240).optional(),
    startDate: z.string().min(1, 'Informe a data e horario de inicio'),
    endDate: z.string().optional(),
    coverImageUrl: z
      .string()
      .optional()
      .refine(
        (value) => !value || /^https?:\/\//i.test(value) || value.startsWith('/'),
        'Informe uma URL valida ou envie uma imagem',
      ),
    status: z.enum(['DRAFT', 'PUBLISHED', 'CANCELLED', 'FINISHED']),
    maxCapacity: z.string().optional(),
    registrationFee: z.string().optional(),
    requiresRegistration: z.boolean(),
    registrationDeadline: z.string().optional(),
    pixAddressId: z.string().optional(),
    isPublic: z.boolean(),
  })
  .superRefine((values, ctx) => {
    const startMs = Date.parse(values.startDate)
    if (Number.isNaN(startMs)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startDate'],
        message: 'Data de inicio invalida',
      })
      return
    }

    if (values.endDate) {
      const endMs = Date.parse(values.endDate)
      if (Number.isNaN(endMs) || endMs < startMs) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endDate'],
          message: 'O termino deve ser igual ou posterior ao inicio',
        })
      }
    }

    if (values.registrationDeadline) {
      const deadlineMs = Date.parse(values.registrationDeadline)
      if (Number.isNaN(deadlineMs) || deadlineMs > startMs) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['registrationDeadline'],
          message: 'O prazo nao pode ser posterior ao inicio do evento',
        })
      }
    }

    if (values.maxCapacity) {
      const parsedCap = Number(values.maxCapacity)
      if (!Number.isInteger(parsedCap) || parsedCap <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['maxCapacity'],
          message: 'Informe um numero inteiro maior que zero',
        })
      }
    }

    if (values.registrationFee) {
      const parsedFee = Number(values.registrationFee.replace(',', '.'))
      if (Number.isNaN(parsedFee) || parsedFee < 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['registrationFee'],
          message: 'Informe um valor valido',
        })
      }
    }
  })

type EventFormValues = z.infer<typeof eventFormSchema>

function toLocalDateTimeInput(isoString: string | null | undefined) {
  if (!isoString) return ''
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function toIsoOrNull(localDateTime: string | undefined) {
  if (!localDateTime?.trim()) return null
  const date = new Date(localDateTime)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function getDefaultValues(branchId?: string): EventFormValues {
  return {
    branchId: branchId ?? '',
    title: '',
    description: '',
    location: '',
    startDate: '',
    endDate: '',
    coverImageUrl: '',
    status: 'DRAFT',
    maxCapacity: '',
    registrationFee: '',
    requiresRegistration: false,
    registrationDeadline: '',
    pixAddressId: '',
    isPublic: true,
  }
}

function mapEventToForm(event: EventRecord): EventFormValues {
  return {
    branchId: event.branchId,
    title: event.title,
    description: event.description ?? '',
    location: event.location ?? '',
    startDate: toLocalDateTimeInput(event.startDate),
    endDate: toLocalDateTimeInput(event.endDate),
    coverImageUrl: event.coverImageUrl ?? '',
    status: event.status,
    maxCapacity: event.maxCapacity !== null ? String(event.maxCapacity) : '',
    registrationFee:
      event.registrationFee !== null && event.registrationFee > 0
        ? String(event.registrationFee)
        : '',
    requiresRegistration: event.requiresRegistration,
    registrationDeadline: toLocalDateTimeInput(event.registrationDeadline),
    pixAddressId: event.pixAddressId ?? '',
    isPublic: event.isPublic,
  }
}

function getErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message ?? 'Nao foi possivel concluir a operacao.'
  }
  return 'Nao foi possivel concluir a operacao.'
}

async function uploadImageToStorage(file: File, folder: 'events/covers' | 'events/gallery') {
  const formData = new FormData()
  formData.append('file', file)

  const response = await api.post<{
    item: { key: string; url: string; contentType: string; size: number }
  }>(`/uploads/images?folder=${encodeURIComponent(folder)}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })

  return response.data.item.url
}

export function EventsPage() {
  const queryClient = useQueryClient()
  const branding = useBranding()
  const userRole = useAuthStore((s) => s.user?.role ?? '')
  const canManageEvents = MANAGEMENT_ROLES.includes(userRole)

  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [statusFilter, setStatusFilter] = useState<'all' | EventStatusKey>('all')
  const [periodFilter, setPeriodFilter] = useState<EventPeriodFilter>('all')
  const [visibilityFilter, setVisibilityFilter] = useState<EventVisibilityFilter>('all')
  const [branchFilter, setBranchFilter] = useState('all')
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [activeTab, setActiveTab] = useState<ActiveTab>('details')
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)
  const [copiedEventId, setCopiedEventId] = useState<string | null>(null)
  const [uploadingCover, setUploadingCover] = useState(false)
  const [uploadingGallery, setUploadingGallery] = useState(false)
  const coverInputRef = useRef<HTMLInputElement | null>(null)
  const galleryInputRef = useRef<HTMLInputElement | null>(null)

  const optionsQuery = useQuery({
    queryKey: ['events-options'],
    queryFn: () => api.get<EventOptionsResponse>('/events/options').then((r) => r.data),
  })

  const eventsQuery = useQuery({
    queryKey: [
      'events',
      deferredSearch,
      statusFilter,
      periodFilter,
      visibilityFilter,
      branchFilter,
    ],
    queryFn: () =>
      api
        .get<{ items: EventRecord[] }>('/events', {
          params: {
            search: deferredSearch || undefined,
            status: statusFilter,
            period: periodFilter,
            visibility: visibilityFilter,
            branchId: branchFilter !== 'all' ? branchFilter : undefined,
          },
        })
        .then((r) => r.data.items),
  })

  const events = eventsQuery.data ?? []
  const selectedEvent = isCreating
    ? null
    : (events.find((item) => item.id === selectedEventId) ?? events[0] ?? null)

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<EventFormValues>({
    resolver: zodResolver(eventFormSchema),
    defaultValues: getDefaultValues(),
  })

  useEffect(() => {
    if (isCreating) {
      reset(getDefaultValues(optionsQuery.data?.currentBranchId))
      return
    }

    if (selectedEvent) {
      reset(mapEventToForm(selectedEvent))
    }
  }, [isCreating, selectedEvent, optionsQuery.data?.currentBranchId, reset])

  function refreshAll() {
    queryClient.invalidateQueries({ queryKey: ['events'] })
  }

  const saveMutation = useMutation({
    mutationFn: (values: EventFormValues) => {
      const feeNumber = values.registrationFee
        ? Number(values.registrationFee.replace(',', '.'))
        : null
      const capacityNumber = values.maxCapacity ? Number(values.maxCapacity) : null

      const payload = {
        branchId: values.branchId || undefined,
        title: values.title.trim(),
        description: values.description?.trim() || null,
        location: values.location?.trim() || null,
        startDate: new Date(values.startDate).toISOString(),
        endDate: toIsoOrNull(values.endDate),
        coverImageUrl: values.coverImageUrl?.trim() || null,
        status: values.status,
        maxCapacity: capacityNumber,
        registrationFee: feeNumber,
        requiresRegistration: values.requiresRegistration,
        registrationDeadline: toIsoOrNull(values.registrationDeadline),
        pixAddressId: values.pixAddressId || null,
        isPublic: values.isPublic,
      }

      if (selectedEvent && !isCreating) {
        return api
          .put<{ item: EventRecord }>(`/events/${selectedEvent.id}`, payload)
          .then((r) => r.data.item)
      }

      return api.post<{ item: EventRecord }>('/events', payload).then((r) => r.data.item)
    },
    onSuccess: (saved) => {
      refreshAll()
      setIsCreating(false)
      setSelectedEventId(saved.id)
      setFeedback({
        type: 'success',
        message: isCreating
          ? 'Evento cadastrado com sucesso.'
          : 'Dados do evento atualizados com sucesso.',
      })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const statusMutation = useMutation({
    mutationFn: (input: { eventId: string; status: EventStatusKey }) =>
      api
        .patch<{ item: EventRecord }>(`/events/${input.eventId}/status`, { status: input.status })
        .then((r) => r.data.item),
    onSuccess: (updated) => {
      refreshAll()
      setFeedback({
        type: 'success',
        message: `Status alterado para ${labels.statusEvento[updated.status]}.`,
      })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const deleteMutation = useMutation({
    mutationFn: (eventId: string) => api.delete(`/events/${eventId}`),
    onSuccess: () => {
      refreshAll()
      setSelectedEventId(null)
      setIsCreating(true)
      setFeedback({ type: 'success', message: 'Evento excluido com sucesso.' })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const deleteGalleryImageMutation = useMutation({
    mutationFn: (input: { eventId: string; imageId: string }) =>
      api.delete(`/events/${input.eventId}/images/${input.imageId}`),
    onSuccess: () => {
      refreshAll()
      setFeedback({ type: 'success', message: 'Imagem removida da galeria.' })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  async function handleCoverUpload(file: File | undefined) {
    if (!file) return
    setFeedback(null)
    setUploadingCover(true)

    try {
      const url = await uploadImageToStorage(file, 'events/covers')
      setValue('coverImageUrl', url, { shouldDirty: true, shouldValidate: true })
    } catch (error) {
      setFeedback({ type: 'error', message: getErrorMessage(error) })
    } finally {
      setUploadingCover(false)
      if (coverInputRef.current) coverInputRef.current.value = ''
    }
  }

  async function handleGalleryUpload(files: FileList | null) {
    if (!files || files.length === 0 || !selectedEvent) return
    setFeedback(null)
    setUploadingGallery(true)

    try {
      for (const file of Array.from(files)) {
        const url = await uploadImageToStorage(file, 'events/gallery')
        await api.post(`/events/${selectedEvent.id}/images`, { url })
      }
      refreshAll()
      setFeedback({ type: 'success', message: 'Imagem(ns) adicionada(s) a galeria.' })
    } catch (error) {
      setFeedback({ type: 'error', message: getErrorMessage(error) })
    } finally {
      setUploadingGallery(false)
      if (galleryInputRef.current) galleryInputRef.current.value = ''
    }
  }

  async function handleCopyPublicLink(eventId: string) {
    const url = buildPublicSiteUrl(`/eventos/${eventId}`, branding.contact.websiteUrl)
    await navigator.clipboard.writeText(url)
    setCopiedEventId(eventId)
    window.setTimeout(() => setCopiedEventId(null), 1800)
  }

  const watchedCoverUrl = watch('coverImageUrl')
  const watchedBranchId = watch('branchId') || selectedEvent?.branchId || optionsQuery.data?.currentBranchId
  const watchedRequiresRegistration = watch('requiresRegistration')
  const watchedFee = watch('registrationFee')
  const availablePixAddresses = (optionsQuery.data?.pixAddresses ?? []).filter(
    (pix) => !watchedBranchId || pix.branchId === watchedBranchId,
  )

  const publishedUpcomingCount = events.filter(
    (ev) => ev.status === 'PUBLISHED' && new Date(ev.startDate).getTime() >= Date.now(),
  ).length
  const totalConfirmedCount = events.reduce((acc, ev) => acc + ev.counts.confirmed, 0)
  const openRegistrationsCount = events.filter(
    (ev) => ev.status === 'PUBLISHED' && ev.requiresRegistration,
  ).length

  return (
    <div className="page-grid">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Eventos cadastrados
            </p>
            <p className="mt-2 font-display text-3xl font-semibold text-foreground">
              {events.length}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Na visao filtrada atual</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Proximos publicados
            </p>
            <p className="mt-2 font-display text-3xl font-semibold text-success">
              {publishedUpcomingCount}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Disponiveis na agenda publica</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Inscricoes confirmadas
            </p>
            <p className="mt-2 font-display text-3xl font-semibold text-primary">
              {totalConfirmedCount}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Somando todos os eventos</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Com inscricoes abertas
            </p>
            <p className="mt-2 font-display text-3xl font-semibold text-foreground">
              {openRegistrationsCount}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Link publico: <code className="font-mono">/eventos</code>
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              Agenda e eventos
            </CardTitle>
            <CardDescription>
              Cadastre eventos, envie capas para o Google Cloud Storage e gerencie inscritos.
            </CardDescription>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button asChild type="button" variant="secondary" size="sm">
              <a
                href={buildPublicSiteUrl('/eventos', branding.contact.websiteUrl)}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink className="h-4 w-4" />
                Abrir /eventos
              </a>
            </Button>
            {canManageEvents && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setFeedback(null)
                  setIsCreating(true)
                  setActiveTab('details')
                }}
              >
                <Plus className="h-4 w-4" />
                Novo evento
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <div className="relative xl:col-span-2">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por titulo, local ou descricao"
                className="pl-11"
              />
            </div>

            {optionsQuery.data?.canManageAllBranches && (
              <Select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)}>
                <option value="all">Todas as filiais</option>
                {optionsQuery.data.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            )}

            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | EventStatusKey)}
            >
              <option value="all">Todos os status</option>
              {Object.entries(labels.statusEvento).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>

            <div className="grid grid-cols-2 gap-2">
              <Select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value as EventPeriodFilter)}
              >
                <option value="all">Todo periodo</option>
                <option value="upcoming">Proximos</option>
                <option value="past">Passados</option>
              </Select>
              <Select
                value={visibilityFilter}
                onChange={(e) => setVisibilityFilter(e.target.value as EventVisibilityFilter)}
              >
                <option value="all">Visibilidade</option>
                <option value="public">Publicos</option>
                <option value="internal">Internos</option>
              </Select>
            </div>
          </div>

          {eventsQuery.isLoading ? (
            <div className="rounded-2xl border border-border/60 p-6 text-sm text-muted-foreground">
              Carregando eventos...
            </div>
          ) : events.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/80 p-8 text-center">
              <p className="text-sm font-semibold text-foreground">Nenhum evento encontrado</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Clique em "Novo evento" para criar o primeiro evento da agenda.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {events.map((event) => {
                const isSelected = !isCreating && selectedEvent?.id === event.id
                const isPaid = (event.registrationFee ?? 0) > 0

                return (
                  <div
                    key={event.id}
                    onClick={() => {
                      setIsCreating(false)
                      setSelectedEventId(event.id)
                      setFeedback(null)
                    }}
                    className={`cursor-pointer rounded-2xl border p-4 transition-all ${
                      isSelected
                        ? 'border-primary/50 bg-primary/5 shadow-panel'
                        : 'border-border/60 bg-surface/75 hover:border-primary/25'
                    }`}
                  >
                    <div className="flex gap-3">
                      <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl border border-border/60 bg-slate-900/10">
                        {event.coverImageUrl ? (
                          <img
                            src={event.coverImageUrl}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                            <Calendar className="h-5 w-5" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={statusBadgeVariants[event.status]}>
                            {labels.statusEvento[event.status]}
                          </Badge>
                          <Badge variant={event.isPublic ? 'info' : 'secondary'}>
                            {event.isPublic ? 'Publico' : 'Interno'}
                          </Badge>
                        </div>
                        <p className="truncate font-display text-base font-semibold text-foreground">
                          {event.title}
                        </p>
                        <p className="flex items-center gap-1 text-xs text-muted-foreground">
                          <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                          {dateTimeFormatter.format(new Date(event.startDate))}
                        </p>
                        {event.location && (
                          <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                            {event.location}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3 text-xs text-muted-foreground">
                      <span>
                        {isPaid
                          ? currencyFormatter.format(event.registrationFee ?? 0)
                          : 'Gratuito'}{' '}
                        · {event.counts.confirmed} confirmado(s)
                        {event.maxCapacity ? ` / ${event.maxCapacity}` : ''}
                      </span>

                      <div
                        className="flex items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {event.isPublic && event.status === 'PUBLISHED' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            onClick={() => handleCopyPublicLink(event.id)}
                          >
                            {copiedEventId === event.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-success" />
                                Copiado
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                Link
                              </>
                            )}
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() => {
                            setIsCreating(false)
                            setSelectedEventId(event.id)
                            setActiveTab('registrations')
                          }}
                        >
                          <Users className="h-3.5 w-3.5" />
                          Inscritos ({event.counts.total})
                        </Button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {(isCreating || selectedEvent) && (
        <div className="space-y-4">
          {!isCreating && selectedEvent && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={activeTab === 'details' ? 'default' : 'secondary'}
                  onClick={() => setActiveTab('details')}
                >
                  Dados do evento & Galeria
                </Button>
                <Button
                  type="button"
                  variant={activeTab === 'registrations' ? 'default' : 'secondary'}
                  onClick={() => setActiveTab('registrations')}
                >
                  <Users className="h-4 w-4" />
                  Inscricoes e Pagamentos ({selectedEvent.counts.total})
                </Button>
              </div>

              {canManageEvents && (
                <div className="flex flex-wrap items-center gap-2">
                  {selectedEvent.status === 'DRAFT' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="soft"
                      disabled={statusMutation.isPending}
                      onClick={() =>
                        statusMutation.mutate({ eventId: selectedEvent.id, status: 'PUBLISHED' })
                      }
                    >
                      Publicar evento
                    </Button>
                  )}
                  {selectedEvent.status === 'PUBLISHED' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={statusMutation.isPending}
                      onClick={() =>
                        statusMutation.mutate({ eventId: selectedEvent.id, status: 'FINISHED' })
                      }
                    >
                      Encerrar
                    </Button>
                  )}
                  {selectedEvent.status !== 'CANCELLED' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={statusMutation.isPending}
                      onClick={() =>
                        statusMutation.mutate({ eventId: selectedEvent.id, status: 'CANCELLED' })
                      }
                    >
                      Cancelar evento
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={!selectedEvent.canDelete || deleteMutation.isPending}
                    title={
                      selectedEvent.canDelete
                        ? 'Excluir evento'
                        : 'Nao e possivel excluir evento com inscricoes'
                    }
                    onClick={() => {
                      if (window.confirm(`Excluir o evento "${selectedEvent.title}"?`)) {
                        deleteMutation.mutate(selectedEvent.id)
                      }
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                    Excluir
                  </Button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'registrations' && selectedEvent && !isCreating ? (
            <EventRegistrationsPanel
              event={selectedEvent}
              canManageEvents={canManageEvents}
              onChanged={refreshAll}
            />
          ) : (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>
                      {isCreating ? 'Novo evento' : `Editar: ${selectedEvent?.title}`}
                    </CardTitle>
                    <CardDescription>
                      Configure informacoes gerais, imagem de capa no Google Cloud Storage e regras
                      de inscricao.
                    </CardDescription>
                  </div>

                  {selectedEvent && !isCreating && selectedEvent.isPublic && (
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => handleCopyPublicLink(selectedEvent.id)}
                      >
                        {copiedEventId === selectedEvent.id ? (
                          <Check className="h-4 w-4 text-success" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                        Copiar link publico
                      </Button>
                      <Button asChild type="button" size="sm" variant="outline">
                        <a
                          href={buildPublicSiteUrl(
                            `/eventos/${selectedEvent.id}`,
                            branding.contact.websiteUrl,
                          )}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <ExternalLink className="h-4 w-4" />
                          Ver pagina
                        </a>
                      </Button>
                    </div>
                  )}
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

                <form
                  className="space-y-6"
                  onSubmit={handleSubmit((values) => {
                    setFeedback(null)
                    saveMutation.mutate(values)
                  })}
                >
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2 md:col-span-2">
                      <Label htmlFor="event-title">Titulo do evento</Label>
                      <Input
                        id="event-title"
                        placeholder="Ex.: Retiro de Jovens 2027"
                        error={!!errors.title}
                        disabled={!canManageEvents}
                        {...register('title')}
                      />
                      {errors.title && (
                        <p className="text-xs text-destructive">{errors.title.message}</p>
                      )}
                    </div>

                    {optionsQuery.data?.canManageAllBranches && (
                      <div className="space-y-2">
                        <Label htmlFor="event-branch">Filial responsavel</Label>
                        <Select
                          id="event-branch"
                          disabled={!canManageEvents}
                          {...register('branchId')}
                        >
                          {optionsQuery.data.branches.map((branch) => (
                            <option key={branch.id} value={branch.id}>
                              {branch.name}
                            </option>
                          ))}
                        </Select>
                      </div>
                    )}

                    <div className="space-y-2">
                      <Label htmlFor="event-status">Status</Label>
                      <Select
                        id="event-status"
                        disabled={!canManageEvents}
                        {...register('status')}
                      >
                        {Object.entries(labels.statusEvento).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="event-startDate">Inicio</Label>
                      <Input
                        id="event-startDate"
                        type="datetime-local"
                        error={!!errors.startDate}
                        disabled={!canManageEvents}
                        {...register('startDate')}
                      />
                      {errors.startDate && (
                        <p className="text-xs text-destructive">{errors.startDate.message}</p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="event-endDate">Termino (opcional)</Label>
                      <Input
                        id="event-endDate"
                        type="datetime-local"
                        error={!!errors.endDate}
                        disabled={!canManageEvents}
                        {...register('endDate')}
                      />
                      {errors.endDate && (
                        <p className="text-xs text-destructive">{errors.endDate.message}</p>
                      )}
                    </div>

                    <div className="space-y-2 md:col-span-2">
                      <Label htmlFor="event-location">Local</Label>
                      <Input
                        id="event-location"
                        placeholder="Ex.: Templo Sede - Rua Principal, 120"
                        disabled={!canManageEvents}
                        {...register('location')}
                      />
                    </div>

                    <div className="space-y-2 md:col-span-2">
                      <Label htmlFor="event-description">Descricao</Label>
                      <Textarea
                        id="event-description"
                        rows={4}
                        placeholder="Programacao, orientacoes, publico-alvo..."
                        disabled={!canManageEvents}
                        {...register('description')}
                      />
                    </div>
                  </div>

                  <div className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-foreground">Imagem de capa</p>
                        <p className="text-xs text-muted-foreground">
                          Envie uma imagem (JPG, PNG, WebP até 5 MB) para o bucket GCS ou informe
                          uma URL.
                        </p>
                      </div>

                      {canManageEvents && (
                        <div className="flex gap-2">
                          <input
                            ref={coverInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                            className="hidden"
                            onChange={(e) => handleCoverUpload(e.target.files?.[0])}
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={uploadingCover}
                            onClick={() => coverInputRef.current?.click()}
                          >
                            <Upload className="h-4 w-4" />
                            Enviar imagem
                          </Button>
                          {watchedCoverUrl && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setValue('coverImageUrl', '', {
                                  shouldDirty: true,
                                  shouldValidate: true,
                                })
                              }
                            >
                              Remover capa
                            </Button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)] sm:items-center">
                      <div className="aspect-video overflow-hidden rounded-xl border border-border/60 bg-slate-900/10">
                        {watchedCoverUrl ? (
                          <img
                            src={watchedCoverUrl}
                            alt="Capa do evento"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
                            Sem capa
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="event-coverImageUrl">URL da imagem de capa</Label>
                        <Input
                          id="event-coverImageUrl"
                          placeholder="/api/v1/uploads/files/... ou https://..."
                          error={!!errors.coverImageUrl}
                          disabled={!canManageEvents}
                          {...register('coverImageUrl')}
                        />
                        {errors.coverImageUrl && (
                          <p className="text-xs text-destructive">{errors.coverImageUrl.message}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="flex items-start gap-3 rounded-xl border border-border/60 bg-background/60 p-3 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 rounded border-input text-primary"
                          disabled={!canManageEvents}
                          {...register('isPublic')}
                        />
                        <div>
                          <p className="text-sm font-semibold text-foreground">
                            Exibir na pagina publica (/eventos)
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Quando publicado e marcado como publico, fica visivel para visitantes.
                          </p>
                        </div>
                      </label>

                      <label className="flex items-start gap-3 rounded-xl border border-border/60 bg-background/60 p-3 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 rounded border-input text-primary"
                          disabled={!canManageEvents}
                          {...register('requiresRegistration')}
                        />
                        <div>
                          <p className="text-sm font-semibold text-foreground">
                            Habilitar inscricoes
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Libera formulario publico, controle de vagas e lista de espera.
                          </p>
                        </div>
                      </label>
                    </div>

                    {watchedRequiresRegistration && (
                      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4 pt-2">
                        <div className="space-y-2">
                          <Label htmlFor="event-maxCapacity">Limite de vagas (opcional)</Label>
                          <Input
                            id="event-maxCapacity"
                            type="number"
                            min={1}
                            placeholder="Sem limite"
                            error={!!errors.maxCapacity}
                            disabled={!canManageEvents}
                            {...register('maxCapacity')}
                          />
                          {errors.maxCapacity && (
                            <p className="text-xs text-destructive">{errors.maxCapacity.message}</p>
                          )}
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="event-deadline">Prazo de inscricao</Label>
                          <Input
                            id="event-deadline"
                            type="datetime-local"
                            error={!!errors.registrationDeadline}
                            disabled={!canManageEvents}
                            {...register('registrationDeadline')}
                          />
                          {errors.registrationDeadline && (
                            <p className="text-xs text-destructive">
                              {errors.registrationDeadline.message}
                            </p>
                          )}
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="event-fee">Taxa de inscricao (R$)</Label>
                          <Input
                            id="event-fee"
                            type="number"
                            step="0.01"
                            min={0}
                            placeholder="0.00 (gratuito)"
                            error={!!errors.registrationFee}
                            disabled={!canManageEvents}
                            {...register('registrationFee')}
                          />
                          {errors.registrationFee && (
                            <p className="text-xs text-destructive">
                              {errors.registrationFee.message}
                            </p>
                          )}
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="event-pix">Chave Pix vinculada</Label>
                          <Select
                            id="event-pix"
                            disabled={!canManageEvents || !(Number(watchedFee || 0) > 0)}
                            {...register('pixAddressId')}
                          >
                            <option value="">Sem Pix vinculado</option>
                            {availablePixAddresses.map((pix) => (
                              <option key={pix.id} value={pix.id}>
                                {pix.purpose} (#{pix.identifier})
                              </option>
                            ))}
                          </Select>
                        </div>
                      </div>
                    )}
                  </div>

                  {canManageEvents && (
                    <div className="flex flex-wrap justify-end gap-3">
                      {isCreating && events.length > 0 && (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setIsCreating(false)
                            setSelectedEventId(events[0]?.id ?? null)
                          }}
                        >
                          Cancelar
                        </Button>
                      )}
                      <Button type="submit" loading={saveMutation.isPending}>
                        {saveMutation.isPending ? (
                          <RefreshCcw className="h-4 w-4 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )}
                        {isCreating ? 'Criar evento' : 'Salvar alteracoes'}
                      </Button>
                    </div>
                  )}
                </form>

                {!isCreating && selectedEvent && (
                  <div className="border-t border-border/60 pt-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-foreground">Galeria do evento</p>
                        <p className="text-xs text-muted-foreground">
                          Fotos extras exibidas na pagina publica de detalhes do evento.
                        </p>
                      </div>

                      {canManageEvents && (
                        <>
                          <input
                            ref={galleryInputRef}
                            type="file"
                            multiple
                            accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                            className="hidden"
                            onChange={(e) => handleGalleryUpload(e.target.files)}
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={uploadingGallery}
                            onClick={() => galleryInputRef.current?.click()}
                          >
                            <ImagePlus className="h-4 w-4" />
                            Adicionar fotos
                          </Button>
                        </>
                      )}
                    </div>

                    {selectedEvent.images.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-border/70 p-4 text-xs text-muted-foreground">
                        Nenhuma foto adicionada na galeria ainda.
                      </p>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
                        {selectedEvent.images.map((image) => (
                          <div
                            key={image.id}
                            className="group relative aspect-video overflow-hidden rounded-xl border border-border/60 bg-slate-900/10"
                          >
                            <img
                              src={image.url}
                              alt={image.caption ?? ''}
                              className="h-full w-full object-cover"
                            />
                            {canManageEvents && (
                              <button
                                type="button"
                                aria-label="Remover foto"
                                onClick={() =>
                                  deleteGalleryImageMutation.mutate({
                                    eventId: selectedEvent.id,
                                    imageId: image.id,
                                  })
                                }
                                className="absolute right-2 top-2 rounded-lg bg-slate-950/75 p-1.5 text-white opacity-90 transition hover:bg-destructive"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}
