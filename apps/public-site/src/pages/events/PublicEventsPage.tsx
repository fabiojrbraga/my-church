import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Calendar, CalendarClock, Church, MapPin, Users } from 'lucide-react'
import { api } from '@/lib/api'
import { useBranding } from '@/components/BrandingProvider'
import { getReadableTextColor } from '@/lib/branding'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { PublicEventRecord } from './types'

const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

export function PublicEventsPage() {
  const branding = useBranding()
  const logo = branding.logoUrl ?? branding.iconUrl
  const logoForegroundColor = getReadableTextColor(branding.logoBackgroundColor)

  const eventsQuery = useQuery({
    queryKey: ['public-events'],
    queryFn: () =>
      api
        .get<{ items: PublicEventRecord[] }>('/events/public', {
          params: { period: 'upcoming' },
        })
        .then((response) => response.data.items),
  })

  const items = eventsQuery.data ?? []

  return (
    <div className="min-h-screen bg-background text-slate-950">
      <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
        <nav className="mx-auto flex w-full max-w-7xl items-center gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="flex min-w-0 items-center gap-3"
            aria-label={`${branding.shortName} página inicial`}
          >
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-slate-200/70"
              style={{ backgroundColor: branding.logoBackgroundColor, color: logoForegroundColor }}
            >
              {logo ? (
                <img src={logo} alt="" className="h-7 w-7 object-contain" />
              ) : (
                <Church className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <p className="font-display text-lg font-semibold tracking-normal text-slate-950">
                {branding.shortName}
              </p>
              <p className="truncate text-xs font-medium text-slate-500">Agenda de eventos</p>
            </div>
          </Link>

          <div className="ml-auto flex items-center gap-2">
            <Link
              className="rounded-[8px] bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-950"
              to="/eventos"
            >
              Eventos
            </Link>
          </div>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <Badge variant="info" className="w-fit">
            Agenda oficial
          </Badge>
          <h1 className="mt-4 font-display text-3xl font-semibold leading-tight tracking-normal text-slate-950 sm:text-5xl">
            Próximos eventos
          </h1>
          <p className="mt-4 text-base leading-7 text-slate-600">
            Confira os encontros, conferências e programações abertas da {branding.shortName} e
            faça sua inscrição online quando disponível.
          </p>
        </div>

        {eventsQuery.isLoading ? (
          <div className="mt-8 rounded-[8px] border border-slate-200 bg-white p-6 text-sm text-slate-600">
            Carregando agenda de eventos...
          </div>
        ) : items.length === 0 ? (
          <div className="mt-8 rounded-[8px] border border-slate-200 bg-white p-8 text-center">
            <Calendar className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-4 font-display text-xl font-semibold text-slate-950">
              Nenhum evento público programado no momento
            </p>
            <p className="mt-2 text-sm text-slate-600">
              Acompanhe os canais oficiais da {branding.shortName} para novidades em breve.
            </p>
          </div>
        ) : (
          <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {items.map((event) => {
              const isPaid = (event.registrationFee ?? 0) > 0

              return (
                <article
                  key={event.id}
                  className="flex flex-col overflow-hidden rounded-[8px] border border-slate-200 bg-white shadow-sm shadow-slate-950/5 transition-all hover:border-primary/40 hover:shadow-md"
                >
                  <div className="aspect-video w-full overflow-hidden bg-slate-900">
                    {event.coverImageUrl ? (
                      <img
                        src={event.coverImageUrl}
                        alt={event.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-slate-950 text-white/40">
                        <Calendar className="h-10 w-10" />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={isPaid ? 'warning' : 'success'}>
                        {isPaid
                          ? currencyFormatter.format(event.registrationFee ?? 0)
                          : 'Gratuito'}
                      </Badge>
                      {event.requiresRegistration && (
                        <Badge variant={event.isFull ? 'info' : 'secondary'}>
                          {event.isFull
                            ? 'Lista de espera'
                            : event.availableSpots !== null
                              ? `${event.availableSpots} vaga(s)`
                              : 'Inscrições abertas'}
                        </Badge>
                      )}
                    </div>

                    <h2 className="mt-3 font-display text-xl font-semibold text-slate-950">
                      {event.title}
                    </h2>

                    {event.description && (
                      <p className="mt-2 line-clamp-2 text-sm leading-6 text-slate-600">
                        {event.description}
                      </p>
                    )}

                    <div className="mt-4 space-y-2 text-xs font-medium text-slate-600">
                      <p className="flex items-center gap-2">
                        <CalendarClock className="h-4 w-4 shrink-0 text-primary" />
                        <span>{dateFormatter.format(new Date(event.startDate))}</span>
                      </p>
                      {event.location && (
                        <p className="flex items-center gap-2">
                          <MapPin className="h-4 w-4 shrink-0 text-primary" />
                          <span className="truncate">{event.location}</span>
                        </p>
                      )}
                      {event.requiresRegistration && (
                        <p className="flex items-center gap-2">
                          <Users className="h-4 w-4 shrink-0 text-primary" />
                          <span>
                            {event.occupiedCount} inscrito(s)
                            {event.maxCapacity ? ` de ${event.maxCapacity}` : ''}
                          </span>
                        </p>
                      )}
                    </div>

                    <div className="mt-6 pt-2">
                      <Button asChild className="w-full rounded-[8px]">
                        <Link to={`/eventos/${event.id}`}>
                          {event.isRegistrationOpen ? 'Ver detalhes e inscrever-se' : 'Ver detalhes'}
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </Button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </main>
    </div>
  )
}
