import { useEffect, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileMusic,
  ListMusic,
  Mic2,
  Music2,
  X,
  Youtube,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  formatScheduleDateTime,
  getEffectiveKey,
  getPersonShortName,
  type WorshipScheduleRecord,
  type WorshipSetlistItemRecord,
} from './types'

interface RehearsalModeModalProps {
  schedule: WorshipScheduleRecord
  onClose: () => void
}

const FONT_SIZE_CLASSES = ['text-sm', 'text-base', 'text-lg', 'text-xl'] as const

function RehearsalSongView({
  item,
  index,
  total,
  fontClass,
}: {
  item: WorshipSetlistItemRecord
  index: number
  total: number
  fontClass: string
}) {
  const effectiveKey = getEffectiveKey(item)
  const isTransposed = Boolean(
    item.keyOverride && item.song.musicalKey && item.keyOverride !== item.song.musicalKey,
  )

  return (
    <div className="space-y-4 rounded-2xl border border-border/70 bg-surface/80 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/60 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default">
              Música {index + 1} de {total}
            </Badge>
            {effectiveKey && (
              <Badge variant="info">
                Tom: {effectiveKey}
                {isTransposed ? ` (orig. ${item.song.musicalKey})` : ''}
              </Badge>
            )}
            {item.song.bpm && <Badge variant="secondary">{item.song.bpm} BPM</Badge>}
            {item.song.category && <Badge variant="outline">{item.song.category}</Badge>}
          </div>
          <h3 className="pt-1 font-display text-2xl font-semibold text-foreground">
            {item.song.title}
          </h3>
          <p className="text-sm text-muted-foreground">
            {item.song.artist || 'Artista não informado'}
            {item.leaderPerson ? ` · Ministro: ${getPersonShortName(item.leaderPerson)}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {item.song.youtubeUrl && (
            <Button type="button" size="sm" variant="outline" asChild>
              <a href={item.song.youtubeUrl} target="_blank" rel="noopener noreferrer">
                <Youtube className="h-4 w-4 text-destructive" />
                YouTube
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          )}
          {item.song.chordChartUrl && (
            <Button type="button" size="sm" variant="outline" asChild>
              <a href={item.song.chordChartUrl} target="_blank" rel="noopener noreferrer">
                <FileMusic className="h-4 w-4 text-primary" />
                Cifra
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          )}
        </div>
      </div>

      {(item.notes || item.song.notes) && (
        <div className="grid gap-3 md:grid-cols-2">
          {item.notes && (
            <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-primary">
                Observações deste culto
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{item.notes}</p>
            </div>
          )}
          {item.song.notes && (
            <div className="rounded-xl border border-border/60 bg-background/70 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                Anotações gerais da música
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{item.song.notes}</p>
            </div>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-border/60 bg-background/85 p-5">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Letra e estrutura
        </p>
        {item.song.lyrics ? (
          <pre
            className={`whitespace-pre-wrap font-sans leading-relaxed text-foreground ${fontClass}`}
          >
            {item.song.lyrics}
          </pre>
        ) : (
          <p className="text-sm text-muted-foreground">
            Nenhuma letra cadastrada para esta música. Você pode adicioná-la na aba Banco de Músicas.
          </p>
        )}
      </div>
    </div>
  )
}

export function RehearsalModeModal({ schedule, onClose }: RehearsalModeModalProps) {
  const [activeIndex, setActiveIndex] = useState(0)
  const [viewAll, setViewAll] = useState(false)
  const [fontSizeIndex, setFontSizeIndex] = useState(1)

  const items = schedule.setlistItems

  useEffect(() => {
    setActiveIndex((prev) => (items.length === 0 ? 0 : Math.min(prev, items.length - 1)))
  }, [items.length])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
      if (!viewAll && items.length > 1) {
        if (event.key === 'ArrowRight') {
          setActiveIndex((prev) => Math.min(prev + 1, items.length - 1))
        } else if (event.key === 'ArrowLeft') {
          setActiveIndex((prev) => Math.max(prev - 1, 0))
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [items.length, onClose, viewAll])

  const currentItem = items[activeIndex] ?? null
  const fontClass = FONT_SIZE_CLASSES[fontSizeIndex]

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Modo ensaio do louvor"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-border/80 bg-background shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 bg-surface/90 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Music2 className="h-5 w-5 text-primary" />
              <h2 className="truncate font-display text-lg font-semibold text-foreground sm:text-xl">
                Modo Ensaio · {schedule.title || schedule.serviceType.name}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">
              {schedule.serviceType.name} · {formatScheduleDateTime(schedule.date)} ·{' '}
              {items.length} música(s)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-border/70 bg-background p-0.5">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 px-2.5 text-xs"
                disabled={fontSizeIndex === 0}
                onClick={() => setFontSizeIndex((prev) => Math.max(0, prev - 1))}
              >
                A-
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 px-2.5 text-xs"
                disabled={fontSizeIndex === FONT_SIZE_CLASSES.length - 1}
                onClick={() =>
                  setFontSizeIndex((prev) => Math.min(FONT_SIZE_CLASSES.length - 1, prev + 1))
                }
              >
                A+
              </Button>
            </div>

            {items.length > 1 && (
              <Button
                type="button"
                size="sm"
                variant={viewAll ? 'default' : 'outline'}
                onClick={() => setViewAll((prev) => !prev)}
              >
                <ListMusic className="h-4 w-4" />
                {viewAll ? 'Uma por vez' : 'Ver todas'}
              </Button>
            )}

            <Button type="button" size="sm" variant="secondary" onClick={onClose}>
              <X className="h-4 w-4" />
              Fechar
            </Button>
          </div>
        </div>

        {schedule.slots.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-surface/50 px-5 py-2.5 sm:px-6">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              <Mic2 className="h-3.5 w-3.5" />
              Equipe:
            </span>
            {schedule.slots.map((slot) => (
              <Badge key={slot.id} variant={slot.confirmed ? 'success' : 'secondary'}>
                {slot.role.name}: {getPersonShortName(slot.person)}
              </Badge>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/80 p-10 text-center">
              <p className="text-base font-semibold text-foreground">
                Nenhuma música adicionada ao repertório deste culto
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Feche o modo ensaio e monte o repertório na escala selecionada.
              </p>
            </div>
          ) : viewAll ? (
            <div className="space-y-6">
              {items.map((item, index) => (
                <RehearsalSongView
                  key={item.id}
                  item={item}
                  index={index}
                  total={items.length}
                  fontClass={fontClass}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {items.map((item, index) => {
                  const key = getEffectiveKey(item)
                  const isCurrent = index === activeIndex
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveIndex(index)}
                      className={`rounded-xl border px-3 py-2 text-left text-xs transition-all ${
                        isCurrent
                          ? 'border-primary bg-primary/10 font-semibold text-primary'
                          : 'border-border/60 bg-surface/70 text-foreground hover:border-primary/40'
                      }`}
                    >
                      <span className="mr-1.5 opacity-70">{index + 1}.</span>
                      <span>{item.song.title}</span>
                      {key && <span className="ml-1.5 font-semibold">({key})</span>}
                    </button>
                  )
                })}
              </div>

              {currentItem && (
                <RehearsalSongView
                  item={currentItem}
                  index={activeIndex}
                  total={items.length}
                  fontClass={fontClass}
                />
              )}
            </div>
          )}
        </div>

        {!viewAll && items.length > 1 && (
          <div className="flex items-center justify-between border-t border-border/70 bg-surface/80 px-5 py-3 sm:px-6">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={activeIndex === 0}
              onClick={() => setActiveIndex((prev) => Math.max(0, prev - 1))}
            >
              <ChevronLeft className="h-4 w-4" />
              Anterior
            </Button>
            <span className="text-xs font-medium text-muted-foreground">
              {activeIndex + 1} / {items.length} (use as setas ← → do teclado)
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={activeIndex === items.length - 1}
              onClick={() => setActiveIndex((prev) => Math.min(items.length - 1, prev + 1))}
            >
              Próxima
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
