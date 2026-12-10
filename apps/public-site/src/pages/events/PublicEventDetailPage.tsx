import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import axios from 'axios'
import QRCode from 'qrcode'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  Church,
  Copy,
  MapPin,
  Users,
} from 'lucide-react'
import { api } from '@/lib/api'
import { useBranding } from '@/components/BrandingProvider'
import { getReadableTextColor } from '@/lib/branding'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { PublicEventPix, PublicEventRecord } from './types'

const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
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

interface PublicRegistrationResult {
  item: {
    id: string
    status: string
    paymentStatus: string
    amount: number | null
  }
  pixAddress: PublicEventPix | null
}

function getErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message ?? 'Não foi possível concluir sua inscrição.'
  }
  return 'Não foi possível concluir sua inscrição.'
}

export function PublicEventDetailPage() {
  const { id } = useParams<{ id: string }>()
  const queryClient = useQueryClient()
  const branding = useBranding()
  const logo = branding.logoUrl ?? branding.iconUrl
  const logoForegroundColor = getReadableTextColor(branding.logoBackgroundColor)

  const [fullName, setFullName] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [email, setEmail] = useState('')
  const [cpf, setCpf] = useState('')
  const [notes, setNotes] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [registrationResult, setRegistrationResult] = useState<PublicRegistrationResult | null>(
    null,
  )
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [copiedPix, setCopiedPix] = useState(false)

  const eventQuery = useQuery({
    queryKey: ['public-event', id],
    enabled: Boolean(id),
    queryFn: () =>
      api
        .get<{ item: PublicEventRecord }>(`/events/public/${id}`)
        .then((response) => response.data.item),
  })

  const registerMutation = useMutation({
    mutationFn: () =>
      api
        .post<PublicRegistrationResult>(`/events/public/${id}/register`, {
          fullName,
          whatsapp: whatsapp || null,
          email: email || null,
          cpf: cpf || null,
          notes: notes || null,
        })
        .then((response) => response.data),
    onSuccess: (data) => {
      setErrorMessage(null)
      setRegistrationResult(data)
      queryClient.invalidateQueries({ queryKey: ['public-event', id] })
      queryClient.invalidateQueries({ queryKey: ['public-events'] })
    },
    onError: (error) => {
      setErrorMessage(getErrorMessage(error))
    },
  })

  const activePix = registrationResult?.pixAddress ?? eventQuery.data?.pixAddress ?? null

  useEffect(() => {
    let isMounted = true
    if (!activePix?.copyPasteCode) {
      setQrDataUrl(null)
      return
    }

    QRCode.toDataURL(activePix.copyPasteCode, {
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    }).then((dataUrl) => {
      if (isMounted) setQrDataUrl(dataUrl)
    })

    return () => {
      isMounted = false
    }
  }, [activePix?.copyPasteCode])

  async function handleCopyPix() {
    if (!activePix?.copyPasteCode) return
    await navigator.clipboard.writeText(activePix.copyPasteCode)
    setCopiedPix(true)
    window.setTimeout(() => setCopiedPix(false), 1800)
  }

  const event = eventQuery.data
  const isPaid = (event?.registrationFee ?? 0) > 0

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
              <p className="truncate text-xs font-medium text-slate-500">Detalhes do evento</p>
            </div>
          </Link>

          <Link
            to="/eventos"
            className="ml-auto inline-flex items-center gap-2 rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Todos os eventos
          </Link>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        {eventQuery.isLoading ? (
          <div className="rounded-[8px] border border-slate-200 bg-white p-6 text-sm text-slate-600">
            Carregando detalhes do evento...
          </div>
        ) : !event ? (
          <div className="rounded-[8px] border border-slate-200 bg-white p-8 text-center">
            <Calendar className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-4 font-display text-xl font-semibold text-slate-950">
              Evento não encontrado ou indisponível
            </p>
            <Button asChild className="mt-5 rounded-[8px]">
              <Link to="/eventos">Voltar para a agenda</Link>
            </Button>
          </div>
        ) : (
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(20rem,0.75fr)]">
            <div className="space-y-6">
              {event.coverImageUrl && (
                <div className="aspect-video overflow-hidden rounded-[8px] border border-slate-200 bg-slate-950">
                  <img
                    src={event.coverImageUrl}
                    alt={event.title}
                    className="h-full w-full object-cover"
                  />
                </div>
              )}

              <div className="rounded-[8px] border border-slate-200 bg-white p-6 space-y-5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={isPaid ? 'warning' : 'success'}>
                    {isPaid
                      ? currencyFormatter.format(event.registrationFee ?? 0)
                      : 'Evento gratuito'}
                  </Badge>
                  <Badge variant="secondary">{event.branch.name}</Badge>
                  {event.requiresRegistration && (
                    <Badge variant={event.isFull ? 'info' : 'default'}>
                      {event.isFull
                        ? 'Lista de espera'
                        : event.availableSpots !== null
                          ? `${event.availableSpots} vaga(s) restante(s)`
                          : 'Inscrições abertas'}
                    </Badge>
                  )}
                </div>

                <h1 className="font-display text-3xl font-semibold text-slate-950 sm:text-4xl">
                  {event.title}
                </h1>

                <div className="grid gap-3 rounded-[8px] border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 sm:grid-cols-2">
                  <div className="flex items-start gap-2.5">
                    <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">
                        Data e horário
                      </p>
                      <p className="mt-0.5 font-medium">
                        {dateTimeFormatter.format(new Date(event.startDate))}
                      </p>
                      {event.endDate && (
                        <p className="mt-0.5 text-xs text-slate-500">
                          Até {dateTimeFormatter.format(new Date(event.endDate))}
                        </p>
                      )}
                    </div>
                  </div>

                  {event.location && (
                    <div className="flex items-start gap-2.5">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">
                          Local
                        </p>
                        <p className="mt-0.5 font-medium">{event.location}</p>
                      </div>
                    </div>
                  )}

                  {event.requiresRegistration && (
                    <div className="flex items-start gap-2.5 sm:col-span-2">
                      <Users className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">
                          Vagas
                        </p>
                        <p className="mt-0.5 font-medium">
                          {event.occupiedCount} inscrito(s)
                          {event.maxCapacity ? ` · Limite de ${event.maxCapacity} vagas` : ''}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {event.description && (
                  <div className="whitespace-pre-line text-base leading-7 text-slate-700">
                    {event.description}
                  </div>
                )}
              </div>

              {event.images && event.images.length > 0 && (
                <div className="rounded-[8px] border border-slate-200 bg-white p-6 space-y-4">
                  <h2 className="font-display text-xl font-semibold text-slate-950">Galeria</h2>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {event.images.map((image) => (
                      <div
                        key={image.id}
                        className="aspect-video overflow-hidden rounded-[8px] border border-slate-200 bg-slate-100"
                      >
                        <img
                          src={image.url}
                          alt={image.caption ?? event.title}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start">
              {!event.requiresRegistration ? (
                <div className="rounded-[8px] border border-slate-200 bg-white p-6 space-y-3">
                  <Badge variant="success">Entrada aberta</Badge>
                  <h2 className="font-display text-xl font-semibold text-slate-950">
                    Não exige inscrição prévia
                  </h2>
                  <p className="text-sm leading-6 text-slate-600">
                    Basta comparecer no horário e local indicados. Esperamos por você!
                  </p>
                </div>
              ) : registrationResult ? (
                <div className="rounded-[8px] border border-slate-200 bg-white p-6 space-y-5">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
                    <div>
                      <h2 className="font-display text-xl font-semibold text-slate-950">
                        {registrationResult.item.status === 'WAITLISTED'
                          ? 'Inscrição na lista de espera!'
                          : registrationResult.item.status === 'CONFIRMED'
                            ? 'Inscrição confirmada!'
                            : 'Inscrição registrada!'}
                      </h2>
                      <p className="mt-1 text-sm leading-6 text-slate-600">
                        {registrationResult.item.status === 'WAITLISTED'
                          ? 'As vagas foram preenchidas, mas seu nome já está na lista de espera.'
                          : registrationResult.item.paymentStatus === 'PENDING'
                            ? 'Realize o pagamento via Pix abaixo para concluir sua confirmação junto à secretaria.'
                            : 'Sua participação foi registrada com sucesso.'}
                      </p>
                    </div>
                  </div>

                  {registrationResult.pixAddress && (
                    <div className="rounded-[8px] border border-slate-200 bg-slate-50 p-4 space-y-4">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
                          Pagamento via Pix
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-950">
                          {registrationResult.pixAddress.purpose} ·{' '}
                          {currencyFormatter.format(event.registrationFee ?? 0)}
                        </p>
                      </div>

                      {qrDataUrl && (
                        <div className="mx-auto w-48 rounded-[8px] border border-slate-200 bg-white p-3">
                          <img src={qrDataUrl} alt="QR Code Pix" className="h-full w-full" />
                        </div>
                      )}

                      <Button
                        type="button"
                        onClick={handleCopyPix}
                        className="w-full rounded-[8px]"
                      >
                        {copiedPix ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                        {copiedPix ? 'Código Pix copiado' : 'Copiar código Pix'}
                      </Button>
                    </div>
                  )}
                </div>
              ) : !event.isRegistrationOpen ? (
                <div className="rounded-[8px] border border-slate-200 bg-white p-6 space-y-2">
                  <Badge variant="warning">Inscrições encerradas</Badge>
                  <h2 className="font-display text-xl font-semibold text-slate-950">
                    Prazo encerrado
                  </h2>
                  <p className="text-sm leading-6 text-slate-600">
                    O período para novas inscrições online já foi finalizado.
                  </p>
                </div>
              ) : (
                <div className="rounded-[8px] border border-slate-200 bg-white p-6 space-y-5">
                  <div>
                    <Badge variant={event.isFull ? 'info' : 'success'}>
                      {event.isFull ? 'Lista de espera' : 'Inscrição online'}
                    </Badge>
                    <h2 className="mt-3 font-display text-2xl font-semibold text-slate-950">
                      {event.isFull ? 'Entrar na lista de espera' : 'Garanta sua vaga'}
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Preencha seus dados abaixo para confirmar seu registro.
                    </p>
                  </div>

                  {errorMessage && (
                    <div className="rounded-[8px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                      {errorMessage}
                    </div>
                  )}

                  <form
                    className="space-y-4"
                    onSubmit={(e) => {
                      e.preventDefault()
                      setErrorMessage(null)
                      registerMutation.mutate()
                    }}
                  >
                    <div className="space-y-1.5">
                      <label htmlFor="pub-fullName" className="text-sm font-semibold text-slate-800">
                        Nome completo
                      </label>
                      <Input
                        id="pub-fullName"
                        required
                        minLength={2}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Seu nome completo"
                        className="rounded-[8px] bg-white"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="pub-whatsapp" className="text-sm font-semibold text-slate-800">
                        WhatsApp
                      </label>
                      <Input
                        id="pub-whatsapp"
                        value={whatsapp}
                        onChange={(e) => setWhatsapp(e.target.value)}
                        placeholder="(00) 00000-0000"
                        className="rounded-[8px] bg-white"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="pub-email" className="text-sm font-semibold text-slate-800">
                        E-mail
                      </label>
                      <Input
                        id="pub-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="voce@exemplo.com"
                        className="rounded-[8px] bg-white"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="pub-cpf" className="text-sm font-semibold text-slate-800">
                        CPF (opcional)
                      </label>
                      <Input
                        id="pub-cpf"
                        value={cpf}
                        onChange={(e) => setCpf(e.target.value)}
                        placeholder="000.000.000-00"
                        className="rounded-[8px] bg-white"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="pub-notes" className="text-sm font-semibold text-slate-800">
                        Observações (opcional)
                      </label>
                      <Input
                        id="pub-notes"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Alguma observação importante?"
                        className="rounded-[8px] bg-white"
                      />
                    </div>

                    <Button
                      type="submit"
                      loading={registerMutation.isPending}
                      className="w-full rounded-[8px]"
                    >
                      {event.isFull ? 'Entrar na lista de espera' : 'Confirmar inscrição'}
                    </Button>
                  </form>
                </div>
              )}
            </aside>
          </div>
        )}
      </main>
    </div>
  )
}
