import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { z } from 'zod'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  ExternalLink,
  FileMusic,
  Music,
  Plus,
  Power,
  RefreshCcw,
  Save,
  Search,
  Trash2,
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
  COMMON_SONG_CATEGORIES,
  getErrorMessage,
  type FeedbackMessage,
  type WorshipSongRecord,
} from './types'

interface SongBankTabProps {
  branchId: string
  canManage: boolean
  onFeedback: (feedback: FeedbackMessage | null) => void
  onSongsChanged: () => void
}

const songFormSchema = z.object({
  title: z.string().trim().min(1, 'Informe o título da música').max(160),
  artist: z.string().max(120).optional(),
  musicalKey: z.string().max(20).optional(),
  bpm: z
    .string()
    .optional()
    .refine(
      (value) => {
        if (!value || !value.trim()) return true
        const parsed = Number(value)
        return Number.isInteger(parsed) && parsed >= 30 && parsed <= 300
      },
      'BPM deve ser um inteiro entre 30 e 300',
    ),
  category: z.string().max(80).optional(),
  youtubeUrl: z
    .string()
    .optional()
    .refine(
      (value) => !value || !value.trim() || /^https?:\/\/.+/i.test(value.trim()),
      'Informe uma URL válida iniciada por http:// ou https://',
    ),
  chordChartUrl: z
    .string()
    .optional()
    .refine(
      (value) => !value || !value.trim() || /^https?:\/\/.+/i.test(value.trim()),
      'Informe uma URL válida iniciada por http:// ou https://',
    ),
  notes: z.string().max(2000).optional(),
  lyrics: z.string().max(30000).optional(),
  isActive: z.boolean(),
})

type SongFormValues = z.infer<typeof songFormSchema>

function getDefaultSongValues(): SongFormValues {
  return {
    title: '',
    artist: '',
    musicalKey: '',
    bpm: '',
    category: '',
    youtubeUrl: '',
    chordChartUrl: '',
    notes: '',
    lyrics: '',
    isActive: true,
  }
}

function mapSongToForm(song: WorshipSongRecord): SongFormValues {
  return {
    title: song.title,
    artist: song.artist ?? '',
    musicalKey: song.musicalKey ?? '',
    bpm: song.bpm !== null ? String(song.bpm) : '',
    category: song.category ?? '',
    youtubeUrl: song.youtubeUrl ?? '',
    chordChartUrl: song.chordChartUrl ?? '',
    notes: song.notes ?? '',
    lyrics: song.lyrics ?? '',
    isActive: song.isActive,
  }
}

export function SongBankTab({
  branchId,
  canManage,
  onFeedback,
  onSongsChanged,
}: SongBankTabProps) {
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [keyFilter, setKeyFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [includeInactive, setIncludeInactive] = useState(false)
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)

  const songsQuery = useQuery({
    queryKey: [
      'worship-songs',
      branchId,
      deferredSearch,
      keyFilter,
      categoryFilter,
      includeInactive,
    ],
    enabled: Boolean(branchId),
    queryFn: () =>
      api
        .get<{ items: WorshipSongRecord[] }>('/worship/songs', {
          params: {
            branchId,
            search: deferredSearch || undefined,
            musicalKey: keyFilter || undefined,
            category: categoryFilter || undefined,
            includeInactive,
          },
        })
        .then((res) => res.data.items),
  })

  const songs = songsQuery.data ?? []
  const selectedSong = isCreating
    ? null
    : (songs.find((song) => song.id === selectedSongId) ?? songs[0] ?? null)

  const availableKeys = useMemo(() => {
    const keys = new Set<string>()
    songs.forEach((song) => {
      if (song.musicalKey) keys.add(song.musicalKey)
    })
    return Array.from(keys).sort((a, b) => a.localeCompare(b))
  }, [songs])

  const availableCategories = useMemo(() => {
    const categories = new Set<string>(COMMON_SONG_CATEGORIES)
    songs.forEach((song) => {
      if (song.category) categories.add(song.category)
    })
    return Array.from(categories).sort((a, b) => a.localeCompare(b))
  }, [songs])

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<SongFormValues>({
    resolver: zodResolver(songFormSchema),
    defaultValues: getDefaultSongValues(),
  })

  useEffect(() => {
    if (isCreating) {
      reset(getDefaultSongValues())
      return
    }
    if (selectedSong) {
      reset(mapSongToForm(selectedSong))
    }
  }, [isCreating, selectedSong, reset])

  const saveSongMutation = useMutation({
    mutationFn: (values: SongFormValues) => {
      const payload = {
        branchId,
        title: values.title.trim(),
        artist: values.artist?.trim() || null,
        musicalKey: values.musicalKey?.trim() || null,
        bpm: values.bpm?.trim() ? Number(values.bpm.trim()) : null,
        category: values.category?.trim() || null,
        youtubeUrl: values.youtubeUrl?.trim() || null,
        chordChartUrl: values.chordChartUrl?.trim() || null,
        notes: values.notes?.trim() || null,
        lyrics: values.lyrics?.trim() || null,
        isActive: values.isActive,
      }

      if (selectedSong && !isCreating) {
        const { branchId: _ignored, ...patchPayload } = payload
        return api
          .patch<{ item: WorshipSongRecord }>(`/worship/songs/${selectedSong.id}`, patchPayload)
          .then((res) => res.data.item)
      }

      return api
        .post<{ item: WorshipSongRecord }>('/worship/songs', payload)
        .then((res) => res.data.item)
    },
    onSuccess: (saved) => {
      onSongsChanged()
      setIsCreating(false)
      setSelectedSongId(saved.id)
      onFeedback({
        type: 'success',
        message: isCreating ? 'Música cadastrada com sucesso.' : 'Música atualizada com sucesso.',
      })
    },
    onError: (error) => {
      onFeedback({ type: 'error', message: getErrorMessage(error) })
    },
  })

  const toggleActiveMutation = useMutation({
    mutationFn: (input: { id: string; isActive: boolean }) =>
      api
        .patch<{ item: WorshipSongRecord }>(`/worship/songs/${input.id}`, {
          isActive: input.isActive,
        })
        .then((res) => res.data.item),
    onSuccess: (updated) => {
      onSongsChanged()
      onFeedback({
        type: 'success',
        message: updated.isActive ? 'Música reativada no banco.' : 'Música desativada.',
      })
    },
    onError: (error) => {
      onFeedback({ type: 'error', message: getErrorMessage(error) })
    },
  })

  const deleteSongMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/worship/songs/${id}`),
    onSuccess: () => {
      onSongsChanged()
      setSelectedSongId(null)
      setIsCreating(false)
      onFeedback({ type: 'success', message: 'Música excluída do banco.' })
    },
    onError: (error) => {
      onFeedback({ type: 'error', message: getErrorMessage(error) })
    },
  })

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Music className="h-5 w-5 text-primary" />
              Banco de Músicas
            </CardTitle>
            <CardDescription>
              Gerencie o repertório da igreja com tom padrão, BPM, links de cifra/vídeo e letras
              para o modo ensaio.
            </CardDescription>
          </div>
          {canManage && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onFeedback(null)
                setIsCreating(true)
              }}
            >
              <Plus className="h-4 w-4" />
              Nova música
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
                placeholder="Buscar título, artista, tom..."
                className="pl-11"
              />
            </div>

            <Select value={keyFilter} onChange={(e) => setKeyFilter(e.target.value)}>
              <option value="">Todos os tons</option>
              {(availableKeys.length > 0 ? availableKeys : [...COMMON_MUSICAL_KEYS]).map((key) => (
                <option key={key} value={key}>
                  Tom: {key}
                </option>
              ))}
            </Select>

            <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="">Todas as categorias</option>
              {availableCategories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </Select>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-border/60 bg-surface/60 px-4 py-2.5 text-sm font-medium text-foreground">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
                className="h-4 w-4 rounded border-input text-primary"
              />
              Mostrar inativas
            </label>
          </div>

          {songsQuery.isLoading ? (
            <div className="rounded-2xl border border-border/60 p-6 text-sm text-muted-foreground">
              Carregando banco de músicas...
            </div>
          ) : songsQuery.isError ? (
            <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive">
              {getErrorMessage(songsQuery.error)}
            </div>
          ) : songs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/80 p-8 text-center">
              <p className="text-sm font-semibold text-foreground">Nenhuma música encontrada</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {canManage
                  ? 'Ajuste os filtros ou clique em "Nova música" para cadastrar a primeira.'
                  : 'Ajuste os filtros de busca para visualizar o repertório cadastrado.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {songs.map((song) => {
                const isSelected = !isCreating && selectedSong?.id === song.id

                return (
                  <div
                    key={song.id}
                    onClick={() => {
                      setIsCreating(false)
                      setSelectedSongId(song.id)
                      onFeedback(null)
                    }}
                    className={`cursor-pointer rounded-2xl border p-4 transition-all ${
                      isSelected
                        ? 'border-primary/50 bg-primary/5 shadow-panel'
                        : 'border-border/60 bg-surface/75 hover:border-primary/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-display text-base font-semibold text-foreground">
                          {song.title}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {song.artist || 'Artista não informado'}
                        </p>
                      </div>
                      {!song.isActive && <Badge variant="warning">Inativa</Badge>}
                    </div>

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {song.musicalKey && <Badge variant="info">Tom {song.musicalKey}</Badge>}
                      {song.bpm && <Badge variant="secondary">{song.bpm} BPM</Badge>}
                      {song.category && <Badge variant="outline">{song.category}</Badge>}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2.5 text-xs text-muted-foreground">
                      <span>Usada em {song.usageCount} culto(s)</span>
                      <div
                        className="flex items-center gap-2"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {song.youtubeUrl && (
                          <a
                            href={song.youtubeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-destructive hover:underline"
                          >
                            <Youtube className="h-3.5 w-3.5" />
                            Vídeo
                          </a>
                        )}
                        {song.chordChartUrl && (
                          <a
                            href={song.chordChartUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                          >
                            <FileMusic className="h-3.5 w-3.5" />
                            Cifra
                          </a>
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

      {(isCreating || selectedSong) && (
        <Card>
          <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle>
                {isCreating
                  ? 'Nova música'
                  : canManage
                    ? `Editar música: ${selectedSong?.title}`
                    : selectedSong?.title}
              </CardTitle>
              <CardDescription>
                {canManage
                  ? 'Informe tom, andamento, categoria, referências e letra para uso nas escalas.'
                  : 'Detalhes, links de referência e letra da música selecionada.'}
              </CardDescription>
            </div>

            {canManage && !isCreating && selectedSong && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={toggleActiveMutation.isPending}
                  onClick={() =>
                    toggleActiveMutation.mutate({
                      id: selectedSong.id,
                      isActive: !selectedSong.isActive,
                    })
                  }
                >
                  <Power className="h-4 w-4" />
                  {selectedSong.isActive ? 'Desativar' : 'Ativar'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={!selectedSong.canDelete || deleteSongMutation.isPending}
                  title={
                    selectedSong.canDelete
                      ? 'Excluir música permanentemente'
                      : 'Música vinculada a repertórios de escalas; desative em vez de excluir'
                  }
                  onClick={() => {
                    if (window.confirm(`Excluir a música "${selectedSong.title}"?`)) {
                      deleteSongMutation.mutate(selectedSong.id)
                    }
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                  Excluir
                </Button>
              </div>
            )}
          </CardHeader>

          <CardContent>
            {canManage ? (
              <form
                className="space-y-4"
                onSubmit={handleSubmit((values) => {
                  onFeedback(null)
                  saveSongMutation.mutate(values)
                })}
              >
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="song-title">Título da música *</Label>
                    <Input
                      id="song-title"
                      placeholder="Ex.: Bondade de Deus"
                      error={!!errors.title}
                      {...register('title')}
                    />
                    {errors.title && (
                      <p className="text-xs text-destructive">{errors.title.message}</p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="song-artist">Artista / Ministério</Label>
                    <Input
                      id="song-artist"
                      placeholder="Ex.: Isaías Saad, Morada, Fernandinho..."
                      {...register('artist')}
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-2">
                    <Label htmlFor="song-key">Tom musical</Label>
                    <Input
                      id="song-key"
                      list="worship-musical-keys"
                      placeholder="Ex.: G, Am, D"
                      {...register('musicalKey')}
                    />
                    <datalist id="worship-musical-keys">
                      {COMMON_MUSICAL_KEYS.map((key) => (
                        <option key={key} value={key} />
                      ))}
                    </datalist>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="song-bpm">BPM</Label>
                    <Input
                      id="song-bpm"
                      type="number"
                      min={30}
                      max={300}
                      placeholder="Ex.: 72"
                      error={!!errors.bpm}
                      {...register('bpm')}
                    />
                    {errors.bpm && <p className="text-xs text-destructive">{errors.bpm.message}</p>}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="song-category">Categoria</Label>
                    <Input
                      id="song-category"
                      list="worship-song-categories"
                      placeholder="Ex.: Adoração, Celebração, Ceia"
                      {...register('category')}
                    />
                    <datalist id="worship-song-categories">
                      {COMMON_SONG_CATEGORIES.map((category) => (
                        <option key={category} value={category} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="song-youtube">Link do YouTube</Label>
                    <Input
                      id="song-youtube"
                      type="url"
                      placeholder="https://www.youtube.com/watch?v=..."
                      error={!!errors.youtubeUrl}
                      {...register('youtubeUrl')}
                    />
                    {errors.youtubeUrl && (
                      <p className="text-xs text-destructive">{errors.youtubeUrl.message}</p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="song-chord">Link da cifra / partitura</Label>
                    <Input
                      id="song-chord"
                      type="url"
                      placeholder="https://www.cifraclub.com.br/..."
                      error={!!errors.chordChartUrl}
                      {...register('chordChartUrl')}
                    />
                    {errors.chordChartUrl && (
                      <p className="text-xs text-destructive">{errors.chordChartUrl.message}</p>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="song-notes">Anotações técnicas / arranjo</Label>
                  <Textarea
                    id="song-notes"
                    rows={2}
                    placeholder="Ex.: Começar só no piano, repetir ponte 2x, entrada com pad..."
                    {...register('notes')}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="song-lyrics">Letra (exibida no Modo Ensaio)</Label>
                  <Textarea
                    id="song-lyrics"
                    rows={8}
                    placeholder="Cole aqui a letra completa ou estrutura da música..."
                    {...register('lyrics')}
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border/60 bg-surface/60 p-3">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-input text-primary"
                    {...register('isActive')}
                  />
                  <span className="text-sm font-medium text-foreground">
                    Música ativa no banco (disponível para novos repertórios)
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  {isCreating && songs.length > 0 && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setIsCreating(false)
                        setSelectedSongId(songs[0]?.id ?? null)
                      }}
                    >
                      Cancelar
                    </Button>
                  )}
                  <Button type="submit" loading={saveSongMutation.isPending}>
                    {saveSongMutation.isPending ? (
                      <RefreshCcw className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    {isCreating ? 'Cadastrar música' : 'Salvar alterações'}
                  </Button>
                </div>
              </form>
            ) : (
              selectedSong && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedSong.musicalKey && (
                      <Badge variant="info">Tom: {selectedSong.musicalKey}</Badge>
                    )}
                    {selectedSong.bpm && <Badge variant="secondary">{selectedSong.bpm} BPM</Badge>}
                    {selectedSong.category && (
                      <Badge variant="outline">{selectedSong.category}</Badge>
                    )}
                    {selectedSong.youtubeUrl && (
                      <Button type="button" size="sm" variant="outline" asChild>
                        <a href={selectedSong.youtubeUrl} target="_blank" rel="noopener noreferrer">
                          <Youtube className="h-4 w-4 text-destructive" />
                          YouTube
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </Button>
                    )}
                    {selectedSong.chordChartUrl && (
                      <Button type="button" size="sm" variant="outline" asChild>
                        <a
                          href={selectedSong.chordChartUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <FileMusic className="h-4 w-4 text-primary" />
                          Cifra
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </Button>
                    )}
                  </div>

                  {selectedSong.notes && (
                    <div className="rounded-2xl border border-border/60 bg-surface/60 p-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                        Anotações
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
                        {selectedSong.notes}
                      </p>
                    </div>
                  )}

                  <div className="rounded-2xl border border-border/60 bg-surface/60 p-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                      Letra
                    </p>
                    <pre className="mt-2 whitespace-pre-wrap font-sans text-sm leading-relaxed text-foreground">
                      {selectedSong.lyrics || 'Nenhuma letra cadastrada.'}
                    </pre>
                  </div>
                </div>
              )
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
