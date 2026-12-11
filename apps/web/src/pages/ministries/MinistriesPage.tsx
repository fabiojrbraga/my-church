import { useDeferredValue, useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { z } from 'zod'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { labels } from '@my-church/shared'
import {
  Church,
  Crown,
  Plus,
  Power,
  RefreshCcw,
  Save,
  Search,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

type FeedbackMessage = { type: 'success' | 'error'; message: string }

interface MinistryMemberRecord {
  id: string
  ministryId: string
  personId: string
  isLeader: boolean
  startDate: string
  endDate: string | null
  person: {
    id: string
    fullName: string
    email: string | null
    whatsapp: string | null
    phone: string | null
    category: keyof typeof labels.tipoPessoa
  }
}

interface MinistryRecord {
  id: string
  branchId: string
  name: string
  description: string | null
  coverImageUrl: string | null
  isPublic: boolean
  isActive: boolean
  createdAt: string
  updatedAt: string
  branch: {
    id: string
    name: string
    type: keyof typeof labels.tipoFilial
    isActive: boolean
  }
  members: MinistryMemberRecord[]
  leaders: MinistryMemberRecord[]
  counts: {
    members: number
    eventLinks: number
    transactions: number
    reconciliationEntries: number
    total: number
  }
  canDelete: boolean
}

interface MinistryOptionsResponse {
  branches: Array<{
    id: string
    name: string
    type: keyof typeof labels.tipoFilial
    isActive: boolean
  }>
  people: Array<{
    id: string
    branchId: string
    fullName: string
    email: string | null
    whatsapp: string | null
    category: keyof typeof labels.tipoPessoa
  }>
  canManageAllBranches: boolean
  currentBranchId: string
}

const ministryFormSchema = z.object({
  branchId: z.string().optional(),
  name: z.string().trim().min(2, 'Informe o nome do ministerio').max(120),
  description: z.string().max(2000).optional(),
  coverImageUrl: z
    .string()
    .optional()
    .refine(
      (value) => !value || /^https?:\/\//i.test(value) || value.startsWith('/'),
      'Informe uma URL valida ou envie uma imagem',
    ),
  isPublic: z.boolean(),
  isActive: z.boolean(),
})

type MinistryFormValues = z.infer<typeof ministryFormSchema>

function getDefaultValues(branchId?: string): MinistryFormValues {
  return {
    branchId: branchId ?? '',
    name: '',
    description: '',
    coverImageUrl: '',
    isPublic: true,
    isActive: true,
  }
}

function mapMinistryToForm(ministry: MinistryRecord): MinistryFormValues {
  return {
    branchId: ministry.branchId,
    name: ministry.name,
    description: ministry.description ?? '',
    coverImageUrl: ministry.coverImageUrl ?? '',
    isPublic: ministry.isPublic,
    isActive: ministry.isActive,
  }
}

function getErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message ?? 'Nao foi possivel concluir a operacao.'
  }
  return 'Nao foi possivel concluir a operacao.'
}

async function uploadCoverImage(file: File) {
  const formData = new FormData()
  formData.append('file', file)
  const response = await api.post<{ item: { url: string } }>(
    '/uploads/images?folder=ministries',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return response.data.item.url
}

export function MinistriesPage() {
  const queryClient = useQueryClient()
  const coverInputRef = useRef<HTMLInputElement | null>(null)

  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'public' | 'internal'>('all')
  const [branchFilter, setBranchFilter] = useState('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)
  const [uploadingCover, setUploadingCover] = useState(false)
  const [selectedPersonId, setSelectedPersonId] = useState('')
  const [newMemberIsLeader, setNewMemberIsLeader] = useState(false)

  const optionsQuery = useQuery({
    queryKey: ['ministries-options'],
    queryFn: () => api.get<MinistryOptionsResponse>('/ministries/options').then((r) => r.data),
  })

  const ministriesQuery = useQuery({
    queryKey: ['ministries', deferredSearch, statusFilter, visibilityFilter, branchFilter],
    queryFn: () =>
      api
        .get<{ items: MinistryRecord[] }>('/ministries', {
          params: {
            search: deferredSearch || undefined,
            status: statusFilter,
            visibility: visibilityFilter,
            branchId: branchFilter !== 'all' ? branchFilter : undefined,
          },
        })
        .then((r) => r.data.items),
  })

  const ministries = ministriesQuery.data ?? []
  const selectedMinistry = isCreating
    ? null
    : (ministries.find((m) => m.id === selectedId) ?? ministries[0] ?? null)

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<MinistryFormValues>({
    resolver: zodResolver(ministryFormSchema),
    defaultValues: getDefaultValues(),
  })

  useEffect(() => {
    if (isCreating) {
      reset(getDefaultValues(optionsQuery.data?.currentBranchId))
      return
    }
    if (selectedMinistry) {
      reset(mapMinistryToForm(selectedMinistry))
    }
  }, [isCreating, selectedMinistry, optionsQuery.data?.currentBranchId, reset])

  function refreshAll() {
    queryClient.invalidateQueries({ queryKey: ['ministries'] })
    queryClient.invalidateQueries({ queryKey: ['treasury-lookups'] })
  }

  const saveMutation = useMutation({
    mutationFn: (values: MinistryFormValues) => {
      const payload = {
        branchId: values.branchId || undefined,
        name: values.name.trim(),
        description: values.description?.trim() || null,
        coverImageUrl: values.coverImageUrl?.trim() || null,
        isPublic: values.isPublic,
        isActive: values.isActive,
      }
      if (selectedMinistry && !isCreating) {
        return api
          .put<{ item: MinistryRecord }>(`/ministries/${selectedMinistry.id}`, payload)
          .then((r) => r.data.item)
      }
      return api.post<{ item: MinistryRecord }>('/ministries', payload).then((r) => r.data.item)
    },
    onSuccess: (saved) => {
      refreshAll()
      setIsCreating(false)
      setSelectedId(saved.id)
      setFeedback({
        type: 'success',
        message: isCreating ? 'Ministerio cadastrado com sucesso.' : 'Ministerio atualizado.',
      })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const toggleStatusMutation = useMutation({
    mutationFn: (input: { id: string; isActive: boolean }) =>
      api.patch<{ item: MinistryRecord }>(`/ministries/${input.id}/status`, {
        isActive: input.isActive,
      }),
    onSuccess: () => {
      refreshAll()
      setFeedback({ type: 'success', message: 'Status do ministerio atualizado.' })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/ministries/${id}`),
    onSuccess: () => {
      refreshAll()
      setSelectedId(null)
      setIsCreating(true)
      setFeedback({ type: 'success', message: 'Ministerio excluido com sucesso.' })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const addMemberMutation = useMutation({
    mutationFn: () =>
      api.post(`/ministries/${selectedMinistry!.id}/members`, {
        personId: selectedPersonId,
        isLeader: newMemberIsLeader,
      }),
    onSuccess: () => {
      refreshAll()
      setSelectedPersonId('')
      setNewMemberIsLeader(false)
      setFeedback({ type: 'success', message: 'Membro vinculado ao ministerio.' })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const toggleLeaderMutation = useMutation({
    mutationFn: (input: { memberId: string; isLeader: boolean }) =>
      api.patch(`/ministries/${selectedMinistry!.id}/members/${input.memberId}`, {
        isLeader: input.isLeader,
      }),
    onSuccess: () => refreshAll(),
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const removeMemberMutation = useMutation({
    mutationFn: (memberId: string) =>
      api.delete(`/ministries/${selectedMinistry!.id}/members/${memberId}`),
    onSuccess: () => {
      refreshAll()
      setFeedback({ type: 'success', message: 'Membro removido do ministerio.' })
    },
    onError: (error) => setFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  async function handleCoverUpload(file: File | undefined) {
    if (!file) return
    setFeedback(null)
    setUploadingCover(true)
    try {
      const url = await uploadCoverImage(file)
      setValue('coverImageUrl', url, { shouldDirty: true, shouldValidate: true })
    } catch (error) {
      setFeedback({ type: 'error', message: getErrorMessage(error) })
    } finally {
      setUploadingCover(false)
      if (coverInputRef.current) coverInputRef.current.value = ''
    }
  }

  const watchedCoverUrl = watch('coverImageUrl')
  const activeCount = ministries.filter((m) => m.isActive).length
  const publicCount = ministries.filter((m) => m.isPublic).length
  const totalMemberLinks = ministries.reduce((acc, m) => acc + m.counts.members, 0)

  const linkedPersonIds = new Set(selectedMinistry?.members.map((m) => m.personId) ?? [])
  const availablePeople = (optionsQuery.data?.people ?? []).filter(
    (p) =>
      (!selectedMinistry || p.branchId === selectedMinistry.branchId) &&
      !linkedPersonIds.has(p.id),
  )

  return (
    <div className="page-grid">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Total de ministerios
            </p>
            <p className="mt-2 font-display text-3xl font-semibold text-foreground">
              {ministries.length}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Ativos
            </p>
            <p className="mt-2 font-display text-3xl font-semibold text-success">{activeCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Publicos
            </p>
            <p className="mt-2 font-display text-3xl font-semibold text-primary">{publicCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Vinculos de equipe
            </p>
            <p className="mt-2 font-display text-3xl font-semibold text-foreground">
              {totalMemberLinks}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Church className="h-5 w-5 text-primary" />
              Ministerios e equipes
            </CardTitle>
            <CardDescription>
              Cadastre os ministerios da igreja, defina liderancas e habilite-os para eventos e
              conciliacao financeira.
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setFeedback(null)
              setIsCreating(true)
            }}
          >
            <Plus className="h-4 w-4" />
            Novo ministerio
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar ministerio"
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
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
            >
              <option value="all">Todos os status</option>
              <option value="active">Ativos</option>
              <option value="inactive">Inativos</option>
            </Select>

            <Select
              value={visibilityFilter}
              onChange={(e) =>
                setVisibilityFilter(e.target.value as 'all' | 'public' | 'internal')
              }
            >
              <option value="all">Toda visibilidade</option>
              <option value="public">Publicos</option>
              <option value="internal">Internos</option>
            </Select>
          </div>

          {ministriesQuery.isLoading ? (
            <div className="rounded-2xl border border-border/60 p-6 text-sm text-muted-foreground">
              Carregando ministerios...
            </div>
          ) : ministries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/80 p-8 text-center">
              <p className="text-sm font-semibold text-foreground">Nenhum ministerio cadastrado</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Clique em "Novo ministerio" para iniciar.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {ministries.map((ministry) => {
                const isSelected = !isCreating && selectedMinistry?.id === ministry.id

                return (
                  <div
                    key={ministry.id}
                    onClick={() => {
                      setIsCreating(false)
                      setSelectedId(ministry.id)
                      setFeedback(null)
                    }}
                    className={`cursor-pointer rounded-2xl border p-4 transition-all ${
                      isSelected
                        ? 'border-primary/50 bg-primary/5 shadow-panel'
                        : 'border-border/60 bg-surface/75 hover:border-primary/25'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="h-14 w-16 shrink-0 overflow-hidden rounded-xl border border-border/60 bg-slate-900/10">
                        {ministry.coverImageUrl ? (
                          <img
                            src={ministry.coverImageUrl}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                            <Church className="h-5 w-5" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap gap-1.5">
                          <Badge variant={ministry.isActive ? 'success' : 'warning'}>
                            {ministry.isActive ? 'Ativo' : 'Inativo'}
                          </Badge>
                          <Badge variant={ministry.isPublic ? 'info' : 'secondary'}>
                            {ministry.isPublic ? 'Publico' : 'Interno'}
                          </Badge>
                        </div>
                        <p className="truncate font-display text-base font-semibold text-foreground">
                          {ministry.name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {ministry.branch.name} · {ministry.counts.members} membro(s) ·{' '}
                          {ministry.leaders.length} lider(es)
                        </p>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {(isCreating || selectedMinistry) && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
          <Card>
            <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle>
                  {isCreating ? 'Novo ministerio' : `Editar: ${selectedMinistry?.name}`}
                </CardTitle>
                <CardDescription>
                  Informacoes gerais, capa e visibilidade do ministerio.
                </CardDescription>
              </div>
              {!isCreating && selectedMinistry && (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={toggleStatusMutation.isPending}
                    onClick={() =>
                      toggleStatusMutation.mutate({
                        id: selectedMinistry.id,
                        isActive: !selectedMinistry.isActive,
                      })
                    }
                  >
                    <Power className="h-4 w-4" />
                    {selectedMinistry.isActive ? 'Desativar' : 'Ativar'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={!selectedMinistry.canDelete || deleteMutation.isPending}
                    onClick={() => {
                      if (window.confirm(`Excluir o ministerio "${selectedMinistry.name}"?`)) {
                        deleteMutation.mutate(selectedMinistry.id)
                      }
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                    Excluir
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

              <form
                className="space-y-4"
                onSubmit={handleSubmit((values) => {
                  setFeedback(null)
                  saveMutation.mutate(values)
                })}
              >
                {optionsQuery.data?.canManageAllBranches && (
                  <div className="space-y-2">
                    <Label htmlFor="ministry-branch">Filial</Label>
                    <Select id="ministry-branch" {...register('branchId')}>
                      {optionsQuery.data.branches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {branch.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="ministry-name">Nome do ministerio</Label>
                  <Input
                    id="ministry-name"
                    placeholder="Ex.: Missoes, Louvor, Infantil, Diaconia"
                    error={!!errors.name}
                    {...register('name')}
                  />
                  {errors.name && (
                    <p className="text-xs text-destructive">{errors.name.message}</p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="ministry-description">Descricao</Label>
                  <Textarea
                    id="ministry-description"
                    rows={3}
                    placeholder="Proposito, dias de reuniao ou atuacao..."
                    {...register('description')}
                  />
                </div>

                <div className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor="ministry-cover">Imagem de capa (opcional)</Label>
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
                          onClick={() => setValue('coverImageUrl', '')}
                        >
                          Remover
                        </Button>
                      )}
                    </div>
                  </div>
                  <Input
                    id="ministry-cover"
                    placeholder="/api/v1/uploads/file?key=... ou https://..."
                    error={!!errors.coverImageUrl}
                    {...register('coverImageUrl')}
                  />
                  {watchedCoverUrl && (
                    <div className="aspect-video w-48 overflow-hidden rounded-xl border border-border/60">
                      <img src={watchedCoverUrl} alt="" className="h-full w-full object-cover" />
                    </div>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex items-center gap-2.5 rounded-xl border border-border/60 bg-surface/60 p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-input text-primary"
                      {...register('isPublic')}
                    />
                    <span className="text-sm font-medium text-foreground">Visivel ao publico</span>
                  </label>
                  <label className="flex items-center gap-2.5 rounded-xl border border-border/60 bg-surface/60 p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-input text-primary"
                      {...register('isActive')}
                    />
                    <span className="text-sm font-medium text-foreground">Ministerio ativo</span>
                  </label>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  {isCreating && ministries.length > 0 && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setIsCreating(false)
                        setSelectedId(ministries[0]?.id ?? null)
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
                    {isCreating ? 'Criar ministerio' : 'Salvar alteracoes'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {!isCreating && selectedMinistry && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-primary" />
                  Equipe e lideranca ({selectedMinistry.members.length})
                </CardTitle>
                <CardDescription>
                  Vincule membros participantes e indique os lideres de {selectedMinistry.name}.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-5">
                <div className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-3">
                  <Label htmlFor="ministry-add-person">Adicionar integrante</Label>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <Select
                      id="ministry-add-person"
                      value={selectedPersonId}
                      onChange={(e) => setSelectedPersonId(e.target.value)}
                      className="flex-1"
                    >
                      <option value="">Selecione uma pessoa da filial</option>
                      {availablePeople.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.fullName}
                        </option>
                      ))}
                    </Select>

                    <label className="flex items-center gap-2 text-sm font-medium text-foreground whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={newMemberIsLeader}
                        onChange={(e) => setNewMemberIsLeader(e.target.checked)}
                        className="h-4 w-4 rounded border-input text-primary"
                      />
                      Lider
                    </label>

                    <Button
                      type="button"
                      size="sm"
                      disabled={!selectedPersonId}
                      loading={addMemberMutation.isPending}
                      onClick={() => addMemberMutation.mutate()}
                    >
                      <UserPlus className="h-4 w-4" />
                      Vincular
                    </Button>
                  </div>
                </div>

                {selectedMinistry.members.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-border/80 p-6 text-center text-sm text-muted-foreground">
                    Nenhum integrante vinculado ainda.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {selectedMinistry.members.map((member) => (
                      <div
                        key={member.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-surface/75 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-semibold text-foreground">
                              {member.person.fullName}
                            </p>
                            {member.isLeader && (
                              <Badge variant="warning">
                                <Crown className="mr-1 h-3 w-3" />
                                Lider
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {labels.tipoPessoa[member.person.category]}
                            {member.person.whatsapp ? ` · ${member.person.whatsapp}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant={member.isLeader ? 'secondary' : 'outline'}
                            disabled={toggleLeaderMutation.isPending}
                            onClick={() =>
                              toggleLeaderMutation.mutate({
                                memberId: member.id,
                                isLeader: !member.isLeader,
                              })
                            }
                          >
                            <Crown className="h-3.5 w-3.5" />
                            {member.isLeader ? 'Remover lideranca' : 'Tornar lider'}
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9 text-destructive hover:bg-destructive/10"
                            aria-label="Remover membro do ministerio"
                            disabled={removeMemberMutation.isPending}
                            onClick={() => removeMemberMutation.mutate(member.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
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
