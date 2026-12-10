import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  EventStatus,
  PaymentMethod,
  PaymentStatus,
  PersonCategory,
  Prisma,
  prisma,
  RegistrationStatus,
  UserRole,
} from '@my-church/database'
import { deleteImageByUrl, normalizeStoredImageUrl } from '../../services/storage.service.js'
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js'

const eventManagementRoles = [
  UserRole.SUPER_ADMIN,
  UserRole.BOARD_MEMBER,
  UserRole.BRANCH_ADMIN,
  UserRole.SECRETARY,
  UserRole.MINISTRY_LEADER,
] as const

const registrationReadWriteRoles = [
  UserRole.SUPER_ADMIN,
  UserRole.BOARD_MEMBER,
  UserRole.BRANCH_ADMIN,
  UserRole.SECRETARY,
  UserRole.MINISTRY_LEADER,
  UserRole.TREASURER,
] as const

const allBranchRoles = [UserRole.SUPER_ADMIN, UserRole.BOARD_MEMBER] as const

const emptyToUndefined = (value: unknown) => {
  if (typeof value !== 'string') return value
  const normalized = value.trim()
  return normalized.length > 0 ? normalized : undefined
}

const emptyToNull = (value: unknown) => {
  if (value === null) return null
  if (typeof value !== 'string') return value
  const normalized = value.trim()
  return normalized.length > 0 ? normalized : null
}

const optionalStringSchema = z.preprocess(emptyToUndefined, z.string().min(1).optional())
const nullableStringSchema = (max = 240) =>
  z.preprocess(emptyToNull, z.string().max(max).nullable().optional())

const nullableAssetUrlSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .refine(
      (value) => /^https?:\/\//i.test(value) || value.startsWith('/'),
      'Informe uma URL absoluta ou um caminho iniciado por /',
    )
    .nullable()
    .optional(),
)

const requiredDateTimeSchema = z
  .string()
  .trim()
  .min(1, 'Informe a data e horario de inicio')
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Data invalida')
  .transform((value) => new Date(value))

const nullableDateTimeSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Data invalida')
    .transform((value) => new Date(value))
    .nullable()
    .optional(),
)

const nullablePositiveIntSchema = z.preprocess((value) => {
  if (value === '' || value === null || value === undefined) return null
  return Number(value)
}, z.number().int().positive('Informe um numero maior que zero').nullable().optional())

const nullableNonNegativeMoneySchema = z.preprocess((value) => {
  if (value === '' || value === null || value === undefined) return null
  return Number(value)
}, z.number().min(0, 'O valor nao pode ser negativo').max(999999.99).nullable().optional())

const normalizeCpf = (value?: string | null) => {
  if (!value) return null
  const digits = value.replace(/\D/g, '')
  return digits.length > 0 ? digits : null
}

const listQuerySchema = z.object({
  search: optionalStringSchema,
  status: z.union([z.literal('all'), z.nativeEnum(EventStatus)]).default('all'),
  period: z.enum(['upcoming', 'past', 'all']).default('all'),
  visibility: z.enum(['all', 'public', 'internal']).default('all'),
  branchId: optionalStringSchema,
})

const publicListQuerySchema = z.object({
  period: z.enum(['upcoming', 'past', 'all']).default('upcoming'),
})

const eventBodySchema = z
  .object({
    branchId: optionalStringSchema,
    title: z.string().trim().min(2, 'Informe o titulo do evento').max(160),
    description: nullableStringSchema(4000),
    location: nullableStringSchema(240),
    startDate: requiredDateTimeSchema,
    endDate: nullableDateTimeSchema,
    coverImageUrl: nullableAssetUrlSchema,
    status: z.nativeEnum(EventStatus).default(EventStatus.DRAFT),
    maxCapacity: nullablePositiveIntSchema,
    registrationFee: nullableNonNegativeMoneySchema,
    requiresRegistration: z.boolean().default(false),
    registrationDeadline: nullableDateTimeSchema,
    pixAddressId: nullableStringSchema(64),
    isPublic: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.endDate && data.endDate.getTime() < data.startDate.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'A data de termino deve ser igual ou posterior ao inicio',
      })
    }

    if (
      data.registrationDeadline &&
      data.registrationDeadline.getTime() > data.startDate.getTime()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['registrationDeadline'],
        message: 'O prazo de inscricao nao pode ser posterior ao inicio do evento',
      })
    }
  })

const eventStatusSchema = z.object({
  status: z.nativeEnum(EventStatus),
})

const eventImageBodySchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, 'Informe a imagem')
    .refine(
      (value) => /^https?:\/\//i.test(value) || value.startsWith('/'),
      'Informe uma URL absoluta ou caminho iniciado por /',
    ),
  caption: nullableStringSchema(180),
  order: z.coerce.number().int().min(0).optional(),
})

const publicRegisterBodySchema = z
  .object({
    fullName: z.string().trim().min(2, 'Informe seu nome completo').max(140),
    whatsapp: nullableStringSchema(40),
    email: z.preprocess(
      emptyToNull,
      z.string().email('Informe um e-mail valido').nullable().optional(),
    ),
    cpf: nullableStringSchema(20),
    notes: nullableStringSchema(400),
  })
  .superRefine((data, ctx) => {
    const whatsappDigits = data.whatsapp?.replace(/\D/g, '') ?? ''
    if (!data.email && whatsappDigits.length < 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['whatsapp'],
        message: 'Informe um WhatsApp valido ou um e-mail para contato',
      })
    }
  })

const registrationsListQuerySchema = z.object({
  search: optionalStringSchema,
  status: z.union([z.literal('all'), z.nativeEnum(RegistrationStatus)]).default('all'),
  paymentStatus: z.union([z.literal('all'), z.nativeEnum(PaymentStatus)]).default('all'),
})

const adminCreateRegistrationSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('existing'),
    personId: z.string().trim().min(1, 'Selecione a pessoa'),
    status: z.nativeEnum(RegistrationStatus).optional(),
    paymentStatus: z.nativeEnum(PaymentStatus).optional(),
    paymentMethod: z.nativeEnum(PaymentMethod).nullable().optional(),
    amount: nullableNonNegativeMoneySchema,
    notes: nullableStringSchema(400),
  }),
  z.object({
    mode: z.literal('visitor'),
    fullName: z.string().trim().min(2, 'Informe o nome completo').max(140),
    whatsapp: nullableStringSchema(40),
    email: z.preprocess(
      emptyToNull,
      z.string().email('Informe um e-mail valido').nullable().optional(),
    ),
    cpf: nullableStringSchema(20),
    status: z.nativeEnum(RegistrationStatus).optional(),
    paymentStatus: z.nativeEnum(PaymentStatus).optional(),
    paymentMethod: z.nativeEnum(PaymentMethod).nullable().optional(),
    amount: nullableNonNegativeMoneySchema,
    notes: nullableStringSchema(400),
  }),
])

const updateRegistrationSchema = z.object({
  status: z.nativeEnum(RegistrationStatus).optional(),
  paymentStatus: z.nativeEnum(PaymentStatus).optional(),
  paymentMethod: z.nativeEnum(PaymentMethod).nullable().optional(),
  amount: nullableNonNegativeMoneySchema,
  notes: nullableStringSchema(400),
})

const peopleSearchQuerySchema = z.object({
  search: optionalStringSchema,
  branchId: optionalStringSchema,
})

const eventSelect = {
  id: true,
  branchId: true,
  title: true,
  description: true,
  location: true,
  startDate: true,
  endDate: true,
  coverImageUrl: true,
  status: true,
  maxCapacity: true,
  registrationFee: true,
  requiresRegistration: true,
  registrationDeadline: true,
  pixAddressId: true,
  isPublic: true,
  createdAt: true,
  updatedAt: true,
  branch: {
    select: {
      id: true,
      name: true,
      type: true,
      isActive: true,
    },
  },
  pixAddress: {
    select: {
      id: true,
      identifier: true,
      purpose: true,
      copyPasteCode: true,
      expiresAt: true,
      isActive: true,
    },
  },
  images: {
    select: {
      id: true,
      url: true,
      caption: true,
      order: true,
      createdAt: true,
    },
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
  },
  registrations: {
    select: {
      status: true,
      paymentStatus: true,
      amount: true,
    },
  },
} satisfies Prisma.EventSelect

type EventWithRelations = Prisma.EventGetPayload<{ select: typeof eventSelect }>

const registrationSelect = {
  id: true,
  eventId: true,
  personId: true,
  status: true,
  paymentStatus: true,
  paymentMethod: true,
  amount: true,
  notes: true,
  registeredAt: true,
  updatedAt: true,
  person: {
    select: {
      id: true,
      fullName: true,
      preferredName: true,
      email: true,
      phone: true,
      whatsapp: true,
      cpf: true,
      category: true,
    },
  },
} satisfies Prisma.EventRegistrationSelect

type RegistrationWithPerson = Prisma.EventRegistrationGetPayload<{
  select: typeof registrationSelect
}>

function canManageAllBranches(role: UserRole) {
  return allBranchRoles.includes(role as (typeof allBranchRoles)[number])
}

function ensureCanAccessBranch(role: UserRole, userBranchId: string, targetBranchId: string) {
  if (canManageAllBranches(role) || userBranchId === targetBranchId) return
  throw new ForbiddenError('Voce nao tem acesso a esta filial')
}

async function ensureBranchIsAvailable(branchId: string) {
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { id: true, isActive: true },
  })

  if (!branch) {
    throw new NotFoundError('Filial')
  }

  if (!branch.isActive) {
    throw new ConflictError('Selecione uma filial ativa')
  }
}

async function ensureValidPixAddress(pixAddressId: string | null | undefined, branchId: string) {
  if (!pixAddressId) return null

  const pix = await prisma.pixAddress.findUnique({
    where: { id: pixAddressId },
    select: { id: true, branchId: true, isActive: true },
  })

  if (!pix) {
    throw new NotFoundError('Endereco Pix')
  }

  if (!pix.isActive) {
    throw new ConflictError('Selecione um endereco Pix ativo')
  }

  if (pix.branchId !== branchId) {
    throw new AppError(
      'O endereco Pix selecionado pertence a outra filial',
      400,
      'INVALID_PIX_BRANCH',
    )
  }

  return pix.id
}

function computeRegistrationCounts(
  registrations: Array<{
    status: RegistrationStatus
    paymentStatus: PaymentStatus
    amount: Prisma.Decimal | null
  }>,
  fallbackFee: number | null,
) {
  let confirmed = 0
  let pending = 0
  let waitlisted = 0
  let cancelled = 0
  let paidCount = 0
  let exemptCount = 0
  let paidAmount = 0
  let pendingAmount = 0
  let expectedAmount = 0

  for (const reg of registrations) {
    if (reg.status === RegistrationStatus.CONFIRMED) confirmed++
    else if (reg.status === RegistrationStatus.PENDING) pending++
    else if (reg.status === RegistrationStatus.WAITLISTED) waitlisted++
    else if (reg.status === RegistrationStatus.CANCELLED) cancelled++

    if (reg.status === RegistrationStatus.CANCELLED) continue

    const amount = reg.amount !== null ? Number(reg.amount) : (fallbackFee ?? 0)

    if (reg.paymentStatus === PaymentStatus.PAID) {
      paidCount++
      paidAmount += amount
      expectedAmount += amount
    } else if (reg.paymentStatus === PaymentStatus.EXEMPT) {
      exemptCount++
    } else if (reg.paymentStatus === PaymentStatus.PENDING) {
      pendingAmount += amount
      expectedAmount += amount
    }
  }

  const occupied = confirmed + pending

  return {
    total: registrations.length,
    confirmed,
    pending,
    waitlisted,
    cancelled,
    occupied,
    paid: paidCount,
    exempt: exemptCount,
    financialSummary: {
      expectedAmount: Number(expectedAmount.toFixed(2)),
      paidAmount: Number(paidAmount.toFixed(2)),
      pendingAmount: Number(pendingAmount.toFixed(2)),
      exemptCount,
      paidCount,
    },
  }
}

function getActivePublicPix(pix: EventWithRelations['pixAddress']) {
  if (!pix || !pix.isActive) return null
  if (pix.expiresAt && pix.expiresAt.getTime() < Date.now()) return null

  return {
    id: pix.id,
    identifier: pix.identifier,
    purpose: pix.purpose,
    copyPasteCode: pix.copyPasteCode,
    expiresAt: pix.expiresAt,
  }
}

function isEventRegistrationCurrentlyOpen(event: {
  status: EventStatus
  requiresRegistration: boolean
  registrationDeadline: Date | null
}) {
  if (event.status !== EventStatus.PUBLISHED || !event.requiresRegistration) {
    return false
  }

  if (event.registrationDeadline && event.registrationDeadline.getTime() < Date.now()) {
    return false
  }

  return true
}

function serializeAdminEvent(event: EventWithRelations) {
  const fee = event.registrationFee !== null ? Number(event.registrationFee) : null
  const stats = computeRegistrationCounts(event.registrations, fee)

  return {
    id: event.id,
    branchId: event.branchId,
    title: event.title,
    description: event.description,
    location: event.location,
    startDate: event.startDate,
    endDate: event.endDate,
    coverImageUrl: normalizeStoredImageUrl(event.coverImageUrl),
    status: event.status,
    maxCapacity: event.maxCapacity,
    registrationFee: fee,
    requiresRegistration: event.requiresRegistration,
    registrationDeadline: event.registrationDeadline,
    pixAddressId: event.pixAddressId,
    isPublic: event.isPublic,
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
    branch: event.branch,
    pixAddress: event.pixAddress
      ? {
          id: event.pixAddress.id,
          identifier: event.pixAddress.identifier,
          purpose: event.pixAddress.purpose,
          isActive: event.pixAddress.isActive,
          expiresAt: event.pixAddress.expiresAt,
        }
      : null,
    images: event.images.map((image) => ({
      ...image,
      url: normalizeStoredImageUrl(image.url) ?? image.url,
    })),
    counts: {
      total: stats.total,
      confirmed: stats.confirmed,
      pending: stats.pending,
      waitlisted: stats.waitlisted,
      cancelled: stats.cancelled,
      occupied: stats.occupied,
      paid: stats.paid,
    },
    financialSummary: stats.financialSummary,
    canDelete: stats.total === 0,
  }
}

function serializePublicEvent(event: EventWithRelations, options: { includeDetails?: boolean } = {}) {
  const fee = event.registrationFee !== null ? Number(event.registrationFee) : null
  const stats = computeRegistrationCounts(event.registrations, fee)
  const availableSpots =
    event.maxCapacity !== null ? Math.max(0, event.maxCapacity - stats.occupied) : null
  const isRegistrationOpen = isEventRegistrationCurrentlyOpen(event)

  const base = {
    id: event.id,
    title: event.title,
    description: event.description,
    location: event.location,
    startDate: event.startDate,
    endDate: event.endDate,
    coverImageUrl: normalizeStoredImageUrl(event.coverImageUrl),
    status: event.status,
    maxCapacity: event.maxCapacity,
    registrationFee: fee,
    requiresRegistration: event.requiresRegistration,
    registrationDeadline: event.registrationDeadline,
    isRegistrationOpen,
    occupiedCount: stats.occupied,
    waitlistedCount: stats.waitlisted,
    availableSpots,
    isFull: availableSpots !== null && availableSpots === 0,
    branch: {
      id: event.branch.id,
      name: event.branch.name,
    },
  }

  if (!options.includeDetails) return base

  return {
    ...base,
    images: event.images.map((image) => ({
      ...image,
      url: normalizeStoredImageUrl(image.url) ?? image.url,
    })),
    pixAddress: fee && fee > 0 ? getActivePublicPix(event.pixAddress) : null,
  }
}

function serializeRegistration(reg: RegistrationWithPerson) {
  return {
    id: reg.id,
    eventId: reg.eventId,
    personId: reg.personId,
    status: reg.status,
    paymentStatus: reg.paymentStatus,
    paymentMethod: reg.paymentMethod,
    amount: reg.amount !== null ? Number(reg.amount) : null,
    notes: reg.notes,
    registeredAt: reg.registeredAt,
    updatedAt: reg.updatedAt,
    person: reg.person,
  }
}

async function getEventOrThrow(id: string) {
  const event = await prisma.event.findUnique({
    where: { id },
    select: eventSelect,
  })

  if (!event) {
    throw new NotFoundError('Evento')
  }

  return event
}

function buildPeriodFilter(period: 'upcoming' | 'past' | 'all'): Prisma.EventWhereInput {
  if (period === 'all') return {}

  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)

  if (period === 'upcoming') {
    return {
      OR: [{ startDate: { gte: startOfToday } }, { endDate: { gte: startOfToday } }],
    }
  }

  return {
    AND: [
      { startDate: { lt: startOfToday } },
      { OR: [{ endDate: null }, { endDate: { lt: startOfToday } }] },
    ],
  }
}

async function findOrCreateVisitorPerson(input: {
  branchId: string
  fullName: string
  whatsapp?: string | null
  email?: string | null
  cpf?: string | null
}) {
  const normalizedCpf = normalizeCpf(input.cpf)
  const normalizedEmail = input.email?.trim().toLowerCase() || null
  const normalizedWhatsapp = input.whatsapp?.trim() || null

  if (normalizedCpf) {
    const byCpf = await prisma.person.findUnique({
      where: { cpf: normalizedCpf },
      select: { id: true, branchId: true },
    })

    if (byCpf) {
      return byCpf
    }
  }

  if (normalizedEmail) {
    const byEmail = await prisma.person.findFirst({
      where: {
        branchId: input.branchId,
        email: { equals: normalizedEmail, mode: 'insensitive' },
      },
      select: { id: true, branchId: true },
    })

    if (byEmail) {
      return byEmail
    }
  }

  return prisma.person.create({
    data: {
      branchId: input.branchId,
      fullName: input.fullName.trim(),
      cpf: normalizedCpf,
      email: normalizedEmail,
      whatsapp: normalizedWhatsapp,
      phone: normalizedWhatsapp,
      category: PersonCategory.VISITOR_OCCASIONAL,
      isActive: true,
    },
    select: { id: true, branchId: true },
  })
}

export async function eventRoutes(app: FastifyInstance) {
  const managementGuard = app.authorize(...eventManagementRoles)
  const registrationGuard = app.authorize(...registrationReadWriteRoles)

  // ── ROTAS PÚBLICAS (devem ficar antes de /:id) ──────────────

  app.get('/public', async (request) => {
    const query = publicListQuerySchema.parse(request.query)

    const events = await prisma.event.findMany({
      where: {
        status: EventStatus.PUBLISHED,
        isPublic: true,
        branch: { isActive: true },
        ...buildPeriodFilter(query.period),
      },
      select: eventSelect,
      orderBy: [{ startDate: query.period === 'past' ? 'desc' : 'asc' }],
    })

    return {
      items: events.map((event) => serializePublicEvent(event)),
    }
  })

  app.get('/public/:id', async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)

    const event = await prisma.event.findFirst({
      where: {
        id: params.id,
        status: EventStatus.PUBLISHED,
        isPublic: true,
        branch: { isActive: true },
      },
      select: eventSelect,
    })

    if (!event) {
      throw new NotFoundError('Evento')
    }

    return {
      item: serializePublicEvent(event, { includeDetails: true }),
    }
  })

  app.post('/public/:id/register', async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = publicRegisterBodySchema.parse(request.body)

    const event = await prisma.event.findFirst({
      where: {
        id: params.id,
        status: EventStatus.PUBLISHED,
        isPublic: true,
        branch: { isActive: true },
      },
      select: eventSelect,
    })

    if (!event) {
      throw new NotFoundError('Evento')
    }

    if (!event.requiresRegistration) {
      throw new AppError('Este evento nao exige inscricao previa.', 400, 'REGISTRATION_DISABLED')
    }

    if (event.registrationDeadline && event.registrationDeadline.getTime() < Date.now()) {
      throw new AppError(
        'O prazo de inscricoes para este evento ja foi encerrado.',
        400,
        'REGISTRATION_CLOSED',
      )
    }

    const person = await findOrCreateVisitorPerson({
      branchId: event.branchId,
      fullName: payload.fullName,
      whatsapp: payload.whatsapp,
      email: payload.email,
      cpf: payload.cpf,
    })

    const existing = await prisma.eventRegistration.findUnique({
      where: {
        eventId_personId: {
          eventId: event.id,
          personId: person.id,
        },
      },
      select: { id: true, status: true },
    })

    if (existing && existing.status !== RegistrationStatus.CANCELLED) {
      throw new ConflictError('Voce ja possui uma inscricao ativa neste evento.')
    }

    const fee = event.registrationFee !== null ? Number(event.registrationFee) : 0
    const isFree = fee <= 0
    const stats = computeRegistrationCounts(event.registrations, fee)
    const isFull = event.maxCapacity !== null && stats.occupied >= event.maxCapacity

    const nextStatus = isFull
      ? RegistrationStatus.WAITLISTED
      : isFree
        ? RegistrationStatus.CONFIRMED
        : RegistrationStatus.PENDING

    const nextPaymentStatus = isFree ? PaymentStatus.EXEMPT : PaymentStatus.PENDING
    const nextPaymentMethod = isFree ? PaymentMethod.EXEMPT : null
    const nextAmount = isFree ? 0 : fee

    const registration = existing
      ? await prisma.eventRegistration.update({
          where: { id: existing.id },
          data: {
            status: nextStatus,
            paymentStatus: nextPaymentStatus,
            paymentMethod: nextPaymentMethod,
            amount: nextAmount,
            notes: payload.notes ?? null,
          },
          select: registrationSelect,
        })
      : await prisma.eventRegistration.create({
          data: {
            eventId: event.id,
            personId: person.id,
            status: nextStatus,
            paymentStatus: nextPaymentStatus,
            paymentMethod: nextPaymentMethod,
            amount: nextAmount,
            notes: payload.notes ?? null,
          },
          select: registrationSelect,
        })

    return reply.status(201).send({
      item: serializeRegistration(registration),
      pixAddress: !isFree && !isFull ? getActivePublicPix(event.pixAddress) : null,
    })
  })

  // ── ROTAS AUXILIARES (devem ficar antes de /:id) ────────────

  app.get('/options', { preHandler: [registrationGuard] }, async (request) => {
    const canManageAll = canManageAllBranches(request.user.role)

    const [branches, pixAddresses] = await Promise.all([
      prisma.branch.findMany({
        where: canManageAll ? {} : { id: request.user.branchId },
        select: { id: true, name: true, type: true, isActive: true },
        orderBy: [{ name: 'asc' }],
      }),
      prisma.pixAddress.findMany({
        where: {
          isActive: true,
          branch: { isActive: true },
          ...(canManageAll ? {} : { branchId: request.user.branchId }),
          OR: [{ expiresAt: null }, { expiresAt: { gte: new Date() } }],
        },
        select: {
          id: true,
          branchId: true,
          identifier: true,
          purpose: true,
          expiresAt: true,
        },
        orderBy: [{ purpose: 'asc' }],
      }),
    ])

    return {
      branches,
      pixAddresses,
      canManageAllBranches: canManageAll,
      currentBranchId: request.user.branchId,
    }
  })

  app.get('/people-search', { preHandler: [registrationGuard] }, async (request) => {
    const query = peopleSearchQuerySchema.parse(request.query)
    const canManageAll = canManageAllBranches(request.user.role)
    const branchId = canManageAll ? query.branchId : request.user.branchId

    const people = await prisma.person.findMany({
      where: {
        isActive: true,
        ...(branchId ? { branchId } : {}),
        ...(query.search
          ? {
              OR: [
                { fullName: { contains: query.search, mode: 'insensitive' } },
                { email: { contains: query.search, mode: 'insensitive' } },
                { cpf: { contains: query.search } },
                { whatsapp: { contains: query.search } },
                { phone: { contains: query.search } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        branchId: true,
        fullName: true,
        email: true,
        whatsapp: true,
        phone: true,
        cpf: true,
        category: true,
      },
      orderBy: [{ fullName: 'asc' }],
      take: 20,
    })

    return { items: people }
  })

  // ── CRUD DE EVENTOS ──────────────────────────────────────────

  app.get('/', { preHandler: [registrationGuard] }, async (request) => {
    const query = listQuerySchema.parse(request.query)
    const branchId = canManageAllBranches(request.user.role)
      ? query.branchId
      : request.user.branchId

    const events = await prisma.event.findMany({
      where: {
        AND: [
          branchId ? { branchId } : {},
          query.search
            ? {
                OR: [
                  { title: { contains: query.search, mode: 'insensitive' } },
                  { description: { contains: query.search, mode: 'insensitive' } },
                  { location: { contains: query.search, mode: 'insensitive' } },
                ],
              }
            : {},
          query.status !== 'all' ? { status: query.status } : {},
          query.visibility === 'public'
            ? { isPublic: true }
            : query.visibility === 'internal'
              ? { isPublic: false }
              : {},
          buildPeriodFilter(query.period),
        ],
      },
      select: eventSelect,
      orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
    })

    return {
      items: events.map(serializeAdminEvent),
    }
  })

  app.post('/', { preHandler: [managementGuard] }, async (request, reply) => {
    const payload = eventBodySchema.parse(request.body)
    const targetBranchId = canManageAllBranches(request.user.role)
      ? payload.branchId ?? request.user.branchId
      : request.user.branchId

    ensureCanAccessBranch(request.user.role, request.user.branchId, targetBranchId)
    await ensureBranchIsAvailable(targetBranchId)
    const validPixAddressId = await ensureValidPixAddress(payload.pixAddressId, targetBranchId)

    const created = await prisma.event.create({
      data: {
        branchId: targetBranchId,
        title: payload.title,
        description: payload.description ?? null,
        location: payload.location ?? null,
        startDate: payload.startDate,
        endDate: payload.endDate ?? null,
        coverImageUrl: payload.coverImageUrl ?? null,
        status: payload.status,
        maxCapacity: payload.maxCapacity ?? null,
        registrationFee: payload.registrationFee ?? null,
        requiresRegistration: payload.requiresRegistration,
        registrationDeadline: payload.registrationDeadline ?? null,
        pixAddressId: validPixAddressId,
        isPublic: payload.isPublic,
      },
      select: eventSelect,
    })

    return reply.status(201).send({ item: serializeAdminEvent(created) })
  })

  app.get('/:id', { preHandler: [registrationGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const event = await getEventOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, event.branchId)

    return { item: serializeAdminEvent(event) }
  })

  app.put('/:id', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = eventBodySchema.parse(request.body)
    const existing = await getEventOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const targetBranchId = canManageAllBranches(request.user.role)
      ? payload.branchId ?? existing.branchId
      : existing.branchId

    ensureCanAccessBranch(request.user.role, request.user.branchId, targetBranchId)
    await ensureBranchIsAvailable(targetBranchId)
    const validPixAddressId = await ensureValidPixAddress(payload.pixAddressId, targetBranchId)

    const updated = await prisma.event.update({
      where: { id: params.id },
      data: {
        branchId: targetBranchId,
        title: payload.title,
        description: payload.description ?? null,
        location: payload.location ?? null,
        startDate: payload.startDate,
        endDate: payload.endDate ?? null,
        coverImageUrl: payload.coverImageUrl ?? null,
        status: payload.status,
        maxCapacity: payload.maxCapacity ?? null,
        registrationFee: payload.registrationFee ?? null,
        requiresRegistration: payload.requiresRegistration,
        registrationDeadline: payload.registrationDeadline ?? null,
        pixAddressId: validPixAddressId,
        isPublic: payload.isPublic,
      },
      select: eventSelect,
    })

    if (existing.coverImageUrl && existing.coverImageUrl !== updated.coverImageUrl) {
      await deleteImageByUrl(existing.coverImageUrl)
    }

    return { item: serializeAdminEvent(updated) }
  })

  app.patch('/:id/status', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = eventStatusSchema.parse(request.body)
    const existing = await getEventOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const updated = await prisma.event.update({
      where: { id: params.id },
      data: { status: payload.status },
      select: eventSelect,
    })

    return { item: serializeAdminEvent(updated) }
  })

  app.delete('/:id', { preHandler: [managementGuard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const existing = await getEventOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    if (existing.registrations.length > 0) {
      throw new ConflictError(
        'Este evento possui inscricoes vinculadas e nao pode ser excluido. Altere o status para Cancelado.',
      )
    }

    await prisma.event.delete({ where: { id: params.id } })

    await Promise.all([
      deleteImageByUrl(existing.coverImageUrl),
      ...existing.images.map((image) => deleteImageByUrl(image.url)),
    ])

    return reply.status(204).send()
  })

  // ── GALERIA DO EVENTO ────────────────────────────────────────

  app.post('/:id/images', { preHandler: [managementGuard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = eventImageBodySchema.parse(request.body)
    const event = await getEventOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, event.branchId)

    const nextOrder = payload.order ?? event.images.length
    const image = await prisma.eventImage.create({
      data: {
        eventId: event.id,
        url: payload.url,
        caption: payload.caption ?? null,
        order: nextOrder,
      },
      select: {
        id: true,
        url: true,
        caption: true,
        order: true,
        createdAt: true,
      },
    })

    return reply.status(201).send({ item: image })
  })

  app.delete('/:id/images/:imageId', { preHandler: [managementGuard] }, async (request, reply) => {
    const params = z
      .object({ id: z.string().min(1), imageId: z.string().min(1) })
      .parse(request.params)
    const event = await getEventOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, event.branchId)

    const image = await prisma.eventImage.findFirst({
      where: { id: params.imageId, eventId: event.id },
      select: { id: true, url: true },
    })

    if (!image) {
      throw new NotFoundError('Imagem do evento')
    }

    await prisma.eventImage.delete({ where: { id: image.id } })
    await deleteImageByUrl(image.url)

    return reply.status(204).send()
  })

  // ── INSCRIÇÕES E PAGAMENTOS ──────────────────────────────────

  app.get('/:id/registrations', { preHandler: [registrationGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const query = registrationsListQuerySchema.parse(request.query)
    const event = await getEventOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, event.branchId)

    const allRegistrations = await prisma.eventRegistration.findMany({
      where: { eventId: event.id },
      select: registrationSelect,
      orderBy: [{ registeredAt: 'desc' }],
    })

    const searchTerm = query.search?.trim().toLowerCase()
    const filtered = allRegistrations.filter((reg) => {
      if (query.status !== 'all' && reg.status !== query.status) return false
      if (query.paymentStatus !== 'all' && reg.paymentStatus !== query.paymentStatus) return false
      if (!searchTerm) return true

      return [reg.person.fullName, reg.person.email, reg.person.whatsapp, reg.person.cpf]
        .filter(Boolean)
        .some((field) => field!.toLowerCase().includes(searchTerm))
    })

    const fee = event.registrationFee !== null ? Number(event.registrationFee) : null
    const summary = computeRegistrationCounts(
      allRegistrations.map((reg) => ({
        status: reg.status,
        paymentStatus: reg.paymentStatus,
        amount: reg.amount,
      })),
      fee,
    )

    return {
      items: filtered.map(serializeRegistration),
      summary: {
        total: summary.total,
        confirmed: summary.confirmed,
        pending: summary.pending,
        waitlisted: summary.waitlisted,
        cancelled: summary.cancelled,
        occupied: summary.occupied,
        maxCapacity: event.maxCapacity,
        ...summary.financialSummary,
      },
    }
  })

  app.post('/:id/registrations', { preHandler: [registrationGuard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = adminCreateRegistrationSchema.parse(request.body)
    const event = await getEventOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, event.branchId)

    let personId: string

    if (payload.mode === 'existing') {
      const person = await prisma.person.findUnique({
        where: { id: payload.personId },
        select: { id: true },
      })

      if (!person) {
        throw new NotFoundError('Pessoa')
      }

      personId = person.id
    } else {
      const createdPerson = await findOrCreateVisitorPerson({
        branchId: event.branchId,
        fullName: payload.fullName,
        whatsapp: payload.whatsapp,
        email: payload.email,
        cpf: payload.cpf,
      })
      personId = createdPerson.id
    }

    const existing = await prisma.eventRegistration.findUnique({
      where: {
        eventId_personId: {
          eventId: event.id,
          personId,
        },
      },
      select: { id: true, status: true },
    })

    if (existing && existing.status !== RegistrationStatus.CANCELLED) {
      throw new ConflictError('Esta pessoa ja possui inscricao ativa neste evento.')
    }

    const fee = event.registrationFee !== null ? Number(event.registrationFee) : 0
    const isFree = fee <= 0
    const stats = computeRegistrationCounts(event.registrations, fee)
    const isFull = event.maxCapacity !== null && stats.occupied >= event.maxCapacity

    let status = payload.status
    if (!status) {
      status = isFull
        ? RegistrationStatus.WAITLISTED
        : isFree
          ? RegistrationStatus.CONFIRMED
          : RegistrationStatus.PENDING
    } else if (
      (status === RegistrationStatus.CONFIRMED || status === RegistrationStatus.PENDING) &&
      isFull
    ) {
      throw new AppError('Limite de vagas atingido para este evento.', 400, 'CAPACITY_REACHED')
    }

    const paymentStatus =
      payload.paymentStatus ?? (isFree ? PaymentStatus.EXEMPT : PaymentStatus.PENDING)
    const paymentMethod =
      payload.paymentMethod !== undefined
        ? payload.paymentMethod
        : isFree
          ? PaymentMethod.EXEMPT
          : null
    const amount = payload.amount !== undefined && payload.amount !== null ? payload.amount : fee

    const registration = existing
      ? await prisma.eventRegistration.update({
          where: { id: existing.id },
          data: {
            status,
            paymentStatus,
            paymentMethod,
            amount,
            notes: payload.notes ?? null,
          },
          select: registrationSelect,
        })
      : await prisma.eventRegistration.create({
          data: {
            eventId: event.id,
            personId,
            status,
            paymentStatus,
            paymentMethod,
            amount,
            notes: payload.notes ?? null,
          },
          select: registrationSelect,
        })

    return reply.status(201).send({ item: serializeRegistration(registration) })
  })

  app.patch(
    '/:id/registrations/:registrationId',
    { preHandler: [registrationGuard] },
    async (request) => {
      const params = z
        .object({ id: z.string().min(1), registrationId: z.string().min(1) })
        .parse(request.params)
      const payload = updateRegistrationSchema.parse(request.body)
      const event = await getEventOrThrow(params.id)
      ensureCanAccessBranch(request.user.role, request.user.branchId, event.branchId)

      const existing = await prisma.eventRegistration.findFirst({
        where: { id: params.registrationId, eventId: event.id },
        select: registrationSelect,
      })

      if (!existing) {
        throw new NotFoundError('Inscricao')
      }

      if (
        payload.status &&
        (payload.status === RegistrationStatus.CONFIRMED ||
          payload.status === RegistrationStatus.PENDING)
      ) {
        const wasOccupying =
          existing.status === RegistrationStatus.CONFIRMED ||
          existing.status === RegistrationStatus.PENDING
        const fee = event.registrationFee !== null ? Number(event.registrationFee) : 0
        const stats = computeRegistrationCounts(event.registrations, fee)

        if (!wasOccupying && event.maxCapacity !== null && stats.occupied >= event.maxCapacity) {
          throw new AppError('Limite de vagas atingido para este evento.', 400, 'CAPACITY_REACHED')
        }
      }

      const updated = await prisma.eventRegistration.update({
        where: { id: existing.id },
        data: {
          ...(payload.status !== undefined ? { status: payload.status } : {}),
          ...(payload.paymentStatus !== undefined ? { paymentStatus: payload.paymentStatus } : {}),
          ...(payload.paymentMethod !== undefined ? { paymentMethod: payload.paymentMethod } : {}),
          ...(payload.amount !== undefined ? { amount: payload.amount } : {}),
          ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
        },
        select: registrationSelect,
      })

      return { item: serializeRegistration(updated) }
    },
  )

  app.delete(
    '/:id/registrations/:registrationId',
    { preHandler: [managementGuard] },
    async (request, reply) => {
      const params = z
        .object({ id: z.string().min(1), registrationId: z.string().min(1) })
        .parse(request.params)
      const event = await getEventOrThrow(params.id)
      ensureCanAccessBranch(request.user.role, request.user.branchId, event.branchId)

      const existing = await prisma.eventRegistration.findFirst({
        where: { id: params.registrationId, eventId: event.id },
        select: { id: true, paymentStatus: true },
      })

      if (!existing) {
        throw new NotFoundError('Inscricao')
      }

      if (existing.paymentStatus === PaymentStatus.PAID) {
        throw new ConflictError(
          'Inscricoes com pagamento confirmado nao podem ser removidas. Altere o status para Cancelado ou Estornado.',
        )
      }

      await prisma.eventRegistration.delete({ where: { id: existing.id } })

      return reply.status(204).send()
    },
  )
}
