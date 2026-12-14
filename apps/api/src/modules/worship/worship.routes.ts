import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Prisma, prisma, ScheduleStatus, UserRole } from '@my-church/database'
import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js'

const managementRoles = [
  UserRole.SUPER_ADMIN,
  UserRole.BOARD_MEMBER,
  UserRole.BRANCH_ADMIN,
  UserRole.SECRETARY,
  UserRole.MINISTRY_LEADER,
] as const

const allBranchRoles = [UserRole.SUPER_ADMIN, UserRole.BOARD_MEMBER] as const

const DEFAULT_WORSHIP_ROLES = [
  'Vocal',
  'Violão',
  'Guitarra',
  'Baixo',
  'Bateria',
  'Teclado',
  'Som',
  'Projeção',
] as const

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

const booleanQuerySchema = z.preprocess((value) => {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === 'true' || normalized === '1') return true
    if (normalized === 'false' || normalized === '0' || normalized === '') return false
  }
  return false
}, z.boolean())

const optionalStringSchema = z.preprocess(emptyToUndefined, z.string().min(1).optional())
const nullableStringSchema = (max = 2000) =>
  z.preprocess(emptyToNull, z.string().max(max).nullable().optional())

const nullableHttpUrlSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .max(500)
    .url('Informe uma URL válida')
    .refine((value) => /^https?:\/\//i.test(value), 'A URL deve começar com http:// ou https://')
    .nullable()
    .optional(),
)

const nullableBpmSchema = z.preprocess((value) => {
  if (value === null || value === undefined || value === '') return value === null ? null : undefined
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    const parsed = Number(trimmed)
    return Number.isNaN(parsed) ? value : parsed
  }
  return value
}, z.number().int('BPM deve ser um número inteiro').min(30, 'BPM mínimo é 30').max(300, 'BPM máximo é 300').nullable().optional())

const dateInputSchema = z
  .string()
  .trim()
  .min(1, 'Informe a data e horário do culto')
  .transform((value, ctx) => {
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Data inválida',
      })
      return z.NEVER
    }
    return parsed
  })

const lookupsQuerySchema = z.object({
  branchId: optionalStringSchema,
})

const listSongsQuerySchema = z.object({
  branchId: optionalStringSchema,
  search: optionalStringSchema,
  musicalKey: optionalStringSchema,
  category: optionalStringSchema,
  includeInactive: booleanQuerySchema.default(false),
})

const createSongBodySchema = z.object({
  branchId: optionalStringSchema,
  title: z.string().trim().min(1, 'Informe o título da música').max(160),
  artist: nullableStringSchema(120),
  musicalKey: nullableStringSchema(20),
  bpm: nullableBpmSchema,
  category: nullableStringSchema(80),
  youtubeUrl: nullableHttpUrlSchema,
  chordChartUrl: nullableHttpUrlSchema,
  lyrics: nullableStringSchema(30000),
  notes: nullableStringSchema(2000),
  isActive: z.boolean().default(true),
})

const updateSongBodySchema = z.object({
  title: z.string().trim().min(1, 'Informe o título da música').max(160).optional(),
  artist: nullableStringSchema(120),
  musicalKey: nullableStringSchema(20),
  bpm: nullableBpmSchema,
  category: nullableStringSchema(80),
  youtubeUrl: nullableHttpUrlSchema,
  chordChartUrl: nullableHttpUrlSchema,
  lyrics: nullableStringSchema(30000),
  notes: nullableStringSchema(2000),
  isActive: z.boolean().optional(),
})

const listSchedulesQuerySchema = z.object({
  branchId: optionalStringSchema,
  status: z.nativeEnum(ScheduleStatus).optional(),
  search: optionalStringSchema,
  from: optionalStringSchema,
  to: optionalStringSchema,
  includeArchived: booleanQuerySchema.default(false),
})

const scheduleSlotInputSchema = z.object({
  roleId: z.string().trim().min(1, 'Selecione a função'),
  personId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  confirmed: z.boolean().optional().default(false),
  notes: nullableStringSchema(500),
})

const setlistItemInputSchema = z.object({
  songId: z.string().trim().min(1, 'Selecione a música'),
  order: z.number().int().min(0).optional(),
  keyOverride: nullableStringSchema(20),
  leaderPersonId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  notes: nullableStringSchema(500),
})

const createScheduleBodySchema = z
  .object({
    branchId: optionalStringSchema,
    serviceTypeId: optionalStringSchema,
    serviceTypeName: optionalStringSchema,
    date: dateInputSchema,
    title: nullableStringSchema(160),
    notes: nullableStringSchema(2000),
    status: z.nativeEnum(ScheduleStatus).default(ScheduleStatus.DRAFT),
    slots: z.array(scheduleSlotInputSchema).default([]),
    setlistItems: z.array(setlistItemInputSchema).default([]),
  })
  .refine((data) => Boolean(data.serviceTypeId || data.serviceTypeName), {
    message: 'Selecione um tipo de culto ou informe o nome de um novo tipo de culto',
    path: ['serviceTypeId'],
  })

const updateScheduleBodySchema = z.object({
  serviceTypeId: optionalStringSchema,
  date: dateInputSchema.optional(),
  title: nullableStringSchema(160),
  notes: nullableStringSchema(2000),
  status: z.nativeEnum(ScheduleStatus).optional(),
})

const replaceSetlistBodySchema = z.union([
  z.array(setlistItemInputSchema),
  z.object({ items: z.array(setlistItemInputSchema) }).transform((value) => value.items),
])

const replaceSlotsBodySchema = z.union([
  z.array(scheduleSlotInputSchema),
  z.object({ slots: z.array(scheduleSlotInputSchema) }).transform((value) => value.slots),
])

const confirmSlotBodySchema = z.object({
  confirmed: z.boolean(),
})

const songSelect = {
  id: true,
  branchId: true,
  title: true,
  artist: true,
  musicalKey: true,
  bpm: true,
  category: true,
  youtubeUrl: true,
  chordChartUrl: true,
  lyrics: true,
  notes: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  _count: {
    select: {
      setlistItems: true,
    },
  },
} satisfies Prisma.WorshipSongSelect

type SongWithCount = Prisma.WorshipSongGetPayload<{ select: typeof songSelect }>

const scheduleSelect = {
  id: true,
  branchId: true,
  serviceTypeId: true,
  date: true,
  title: true,
  notes: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  branch: {
    select: {
      id: true,
      name: true,
      type: true,
    },
  },
  serviceType: {
    select: {
      id: true,
      name: true,
      isActive: true,
    },
  },
  slots: {
    select: {
      id: true,
      scheduleId: true,
      roleId: true,
      personId: true,
      confirmed: true,
      notes: true,
      role: {
        select: {
          id: true,
          name: true,
        },
      },
      person: {
        select: {
          id: true,
          fullName: true,
          preferredName: true,
          whatsapp: true,
          phone: true,
        },
      },
    },
    orderBy: [{ role: { name: 'asc' } }, { id: 'asc' }],
  },
  setlistItems: {
    select: {
      id: true,
      scheduleId: true,
      songId: true,
      order: true,
      keyOverride: true,
      leaderPersonId: true,
      notes: true,
      createdAt: true,
      song: {
        select: {
          id: true,
          title: true,
          artist: true,
          musicalKey: true,
          bpm: true,
          category: true,
          youtubeUrl: true,
          chordChartUrl: true,
          lyrics: true,
          notes: true,
          isActive: true,
        },
      },
      leaderPerson: {
        select: {
          id: true,
          fullName: true,
          preferredName: true,
        },
      },
    },
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
  },
} satisfies Prisma.ScheduleSelect

function canManageAllBranches(role: UserRole) {
  return allBranchRoles.includes(role as (typeof allBranchRoles)[number])
}

function isManagementRole(role: UserRole) {
  return managementRoles.includes(role as (typeof managementRoles)[number])
}

function ensureCanAccessBranch(role: UserRole, userBranchId: string, targetBranchId: string) {
  if (canManageAllBranches(role) || userBranchId === targetBranchId) return
  throw new ForbiddenError('Você não tem acesso a esta filial')
}

function normalizeRoleKey(name: string) {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function serializeSong(song: SongWithCount) {
  const { _count, ...rest } = song
  return {
    ...rest,
    usageCount: _count.setlistItems,
    canDelete: _count.setlistItems === 0,
  }
}

async function resolveScopedBranchId(
  role: UserRole,
  userBranchId: string,
  requestedBranchId?: string,
  requireActive = false,
) {
  const targetBranchId = canManageAllBranches(role)
    ? (requestedBranchId ?? userBranchId)
    : userBranchId

  ensureCanAccessBranch(role, userBranchId, targetBranchId)

  const branch = await prisma.branch.findUnique({
    where: { id: targetBranchId },
    select: { id: true, isActive: true },
  })

  if (!branch) throw new NotFoundError('Filial')
  if (requireActive && !branch.isActive) {
    throw new ConflictError('Selecione uma filial ativa')
  }

  return branch.id
}

async function getSongOrThrow(id: string) {
  const song = await prisma.worshipSong.findUnique({
    where: { id },
    select: songSelect,
  })
  if (!song) throw new NotFoundError('Música')
  return song
}

async function getScheduleOrThrow(id: string) {
  const schedule = await prisma.schedule.findUnique({
    where: { id },
    select: scheduleSelect,
  })
  if (!schedule) throw new NotFoundError('Escala')
  return schedule
}

async function validateSlotsInput(
  branchId: string,
  slots: Array<z.infer<typeof scheduleSlotInputSchema>>,
) {
  if (slots.length === 0) return

  const uniqueRoleIds = Array.from(new Set(slots.map((slot) => slot.roleId)))
  const roles = await prisma.serviceRole.findMany({
    where: { id: { in: uniqueRoleIds } },
    select: { id: true },
  })

  if (roles.length !== uniqueRoleIds.length) {
    throw new NotFoundError('Função musical')
  }

  const uniquePersonIds = Array.from(
    new Set(slots.map((slot) => slot.personId).filter((id): id is string => Boolean(id))),
  )

  if (uniquePersonIds.length > 0) {
    const people = await prisma.person.findMany({
      where: {
        id: { in: uniquePersonIds },
        branchId,
        isActive: true,
      },
      select: { id: true },
    })

    if (people.length !== uniquePersonIds.length) {
      throw new ConflictError('Uma ou mais pessoas selecionadas não pertencem a esta filial ou estão inativas.')
    }
  }
}

async function validateSetlistInput(
  branchId: string,
  items: Array<z.infer<typeof setlistItemInputSchema>>,
) {
  if (items.length === 0) return

  const uniqueSongIds = Array.from(new Set(items.map((item) => item.songId)))
  const songs = await prisma.worshipSong.findMany({
    where: {
      id: { in: uniqueSongIds },
      branchId,
    },
    select: { id: true },
  })

  if (songs.length !== uniqueSongIds.length) {
    throw new ConflictError('Uma ou mais músicas selecionadas não pertencem a esta filial.')
  }

  const uniqueLeaderIds = Array.from(
    new Set(items.map((item) => item.leaderPersonId).filter((id): id is string => Boolean(id))),
  )

  if (uniqueLeaderIds.length > 0) {
    const leaders = await prisma.person.findMany({
      where: {
        id: { in: uniqueLeaderIds },
        branchId,
        isActive: true,
      },
      select: { id: true },
    })

    if (leaders.length !== uniqueLeaderIds.length) {
      throw new ConflictError('Um ou mais ministros selecionados não pertencem a esta filial ou estão inativos.')
    }
  }
}

export async function worshipRoutes(app: FastifyInstance) {
  const managementGuard = app.authorize(...managementRoles)

  // ── Lookups do módulo de Louvor ──────────────────────────────
  app.get('/lookups', { preHandler: [app.authenticate] }, async (request) => {
    const query = lookupsQuerySchema.parse(request.query)
    const canManageAll = canManageAllBranches(request.user.role)
    const activeBranchId = await resolveScopedBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const [branches, serviceTypes, serviceRoles, people, songs, currentUser] = await Promise.all([
      prisma.branch.findMany({
        where: canManageAll ? { isActive: true } : { id: request.user.branchId },
        select: { id: true, name: true, type: true, isActive: true },
        orderBy: [{ name: 'asc' }],
      }),
      prisma.serviceType.findMany({
        where: { branchId: activeBranchId, isActive: true },
        select: { id: true, branchId: true, name: true, isActive: true },
        orderBy: [{ name: 'asc' }],
      }),
      prisma.serviceRole.findMany({
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }],
      }),
      prisma.person.findMany({
        where: { branchId: activeBranchId, isActive: true },
        select: {
          id: true,
          fullName: true,
          preferredName: true,
          whatsapp: true,
          phone: true,
          email: true,
          category: true,
        },
        orderBy: [{ fullName: 'asc' }],
      }),
      prisma.worshipSong.findMany({
        where: { branchId: activeBranchId, isActive: true },
        select: songSelect,
        orderBy: [{ title: 'asc' }],
      }),
      prisma.user.findUnique({
        where: { id: request.user.sub },
        select: { personId: true },
      }),
    ])

    return {
      branches,
      activeBranchId,
      canManageAllBranches: canManageAll,
      canManage: isManagementRole(request.user.role),
      currentPersonId: currentUser?.personId ?? null,
      serviceTypes,
      serviceRoles,
      people,
      songs: songs.map(serializeSong),
    }
  })

  // ── Bootstrap idempotente de funções musicais padrão ─────────
  app.post('/bootstrap-roles', { preHandler: [managementGuard] }, async (_request, reply) => {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.serviceRole.findMany({
        select: { id: true, name: true },
      })

      const existingKeys = new Set(existing.map((role) => normalizeRoleKey(role.name)))
      const missingNames = DEFAULT_WORSHIP_ROLES.filter(
        (roleName) => !existingKeys.has(normalizeRoleKey(roleName)),
      )

      const created: Array<{ id: string; name: string }> = []
      for (const name of missingNames) {
        const createdRole = await tx.serviceRole.create({
          data: { name },
          select: { id: true, name: true },
        })
        created.push(createdRole)
      }

      const serviceRoles = await tx.serviceRole.findMany({
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }],
      })

      return { created, serviceRoles }
    })

    return reply.status(result.created.length > 0 ? 201 : 200).send(result)
  })

  // ── CRUD de WorshipSong (Banco de Músicas) ───────────────────
  app.get('/songs', { preHandler: [app.authenticate] }, async (request) => {
    const query = listSongsQuerySchema.parse(request.query)
    const branchId = await resolveScopedBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const songs = await prisma.worshipSong.findMany({
      where: {
        AND: [
          { branchId },
          query.includeInactive ? {} : { isActive: true },
          query.musicalKey
            ? { musicalKey: { equals: query.musicalKey, mode: 'insensitive' } }
            : {},
          query.category ? { category: { equals: query.category, mode: 'insensitive' } } : {},
          query.search
            ? {
                OR: [
                  { title: { contains: query.search, mode: 'insensitive' } },
                  { artist: { contains: query.search, mode: 'insensitive' } },
                  { musicalKey: { contains: query.search, mode: 'insensitive' } },
                  { category: { contains: query.search, mode: 'insensitive' } },
                ],
              }
            : {},
        ],
      },
      select: songSelect,
      orderBy: [{ isActive: 'desc' }, { title: 'asc' }],
    })

    return { items: songs.map(serializeSong) }
  })

  app.post('/songs', { preHandler: [managementGuard] }, async (request, reply) => {
    const payload = createSongBodySchema.parse(request.body)
    const branchId = await resolveScopedBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
      true,
    )

    const duplicate = await prisma.worshipSong.findFirst({
      where: {
        branchId,
        title: { equals: payload.title, mode: 'insensitive' },
        ...(payload.artist
          ? { artist: { equals: payload.artist, mode: 'insensitive' } }
          : { artist: null }),
      },
      select: { id: true },
    })

    if (duplicate) {
      throw new ConflictError('Já existe uma música cadastrada com este título e artista nesta filial.')
    }

    const created = await prisma.worshipSong.create({
      data: {
        branchId,
        title: payload.title,
        artist: payload.artist ?? null,
        musicalKey: payload.musicalKey ?? null,
        bpm: payload.bpm ?? null,
        category: payload.category ?? null,
        youtubeUrl: payload.youtubeUrl ?? null,
        chordChartUrl: payload.chordChartUrl ?? null,
        lyrics: payload.lyrics ?? null,
        notes: payload.notes ?? null,
        isActive: payload.isActive,
      },
      select: songSelect,
    })

    return reply.status(201).send({ item: serializeSong(created) })
  })

  app.patch('/songs/:id', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = updateSongBodySchema.parse(request.body)
    const existing = await getSongOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const nextTitle = payload.title ?? existing.title
    const nextArtist = payload.artist !== undefined ? payload.artist : existing.artist

    if (payload.title !== undefined || payload.artist !== undefined) {
      const duplicate = await prisma.worshipSong.findFirst({
        where: {
          branchId: existing.branchId,
          title: { equals: nextTitle, mode: 'insensitive' },
          ...(nextArtist
            ? { artist: { equals: nextArtist, mode: 'insensitive' } }
            : { artist: null }),
          NOT: { id: existing.id },
        },
        select: { id: true },
      })

      if (duplicate) {
        throw new ConflictError('Já existe outra música com este título e artista nesta filial.')
      }
    }

    const updated = await prisma.worshipSong.update({
      where: { id: existing.id },
      data: {
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.artist !== undefined ? { artist: payload.artist } : {}),
        ...(payload.musicalKey !== undefined ? { musicalKey: payload.musicalKey } : {}),
        ...(payload.bpm !== undefined ? { bpm: payload.bpm } : {}),
        ...(payload.category !== undefined ? { category: payload.category } : {}),
        ...(payload.youtubeUrl !== undefined ? { youtubeUrl: payload.youtubeUrl } : {}),
        ...(payload.chordChartUrl !== undefined ? { chordChartUrl: payload.chordChartUrl } : {}),
        ...(payload.lyrics !== undefined ? { lyrics: payload.lyrics } : {}),
        ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
        ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {}),
      },
      select: songSelect,
    })

    return { item: serializeSong(updated) }
  })

  app.delete('/songs/:id', { preHandler: [managementGuard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const existing = await getSongOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    if (existing._count.setlistItems > 0) {
      throw new ConflictError(
        'Esta música está vinculada a repertórios de escalas e não pode ser excluída. Desative-a em vez de excluir.',
      )
    }

    await prisma.worshipSong.delete({ where: { id: existing.id } })
    return reply.status(204).send()
  })

  // ── Escalas e Repertório de Culto ────────────────────────────
  app.get('/schedules', { preHandler: [app.authenticate] }, async (request) => {
    const query = listSchedulesQuerySchema.parse(request.query)
    const branchId = await resolveScopedBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const fromDate = query.from ? new Date(query.from) : undefined
    const toDate = query.to ? new Date(query.to) : undefined
    if (fromDate && Number.isNaN(fromDate.getTime())) {
      throw new ConflictError('Data inicial inválida')
    }
    if (toDate && Number.isNaN(toDate.getTime())) {
      throw new ConflictError('Data final inválida')
    }

    const schedules = await prisma.schedule.findMany({
      where: {
        AND: [
          { branchId },
          query.status
            ? { status: query.status }
            : query.includeArchived
              ? {}
              : { status: { not: ScheduleStatus.ARCHIVED } },
          fromDate ? { date: { gte: fromDate } } : {},
          toDate ? { date: { lte: toDate } } : {},
          query.search
            ? {
                OR: [
                  { title: { contains: query.search, mode: 'insensitive' } },
                  { notes: { contains: query.search, mode: 'insensitive' } },
                  { serviceType: { name: { contains: query.search, mode: 'insensitive' } } },
                ],
              }
            : {},
        ],
      },
      select: scheduleSelect,
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    })

    return { items: schedules }
  })

  app.post('/schedules', { preHandler: [managementGuard] }, async (request, reply) => {
    const payload = createScheduleBodySchema.parse(request.body)
    const branchId = await resolveScopedBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
      true,
    )

    await Promise.all([
      validateSlotsInput(branchId, payload.slots),
      validateSetlistInput(branchId, payload.setlistItems),
    ])

    let resolvedServiceTypeId = payload.serviceTypeId

    if (resolvedServiceTypeId) {
      const serviceType = await prisma.serviceType.findFirst({
        where: { id: resolvedServiceTypeId, branchId },
        select: { id: true, isActive: true },
      })
      if (!serviceType) {
        throw new NotFoundError('Tipo de culto')
      }
      if (!serviceType.isActive) {
        throw new ConflictError('Selecione um tipo de culto ativo')
      }
    }

    const orderedSetlist = payload.setlistItems
      .map((item, index) => ({ item, order: item.order ?? index, index }))
      .sort((a, b) => a.order - b.order || a.index - b.index)

    const created = await prisma.$transaction(async (tx) => {
      if (!resolvedServiceTypeId && payload.serviceTypeName) {
        const existingType = await tx.serviceType.findFirst({
          where: {
            branchId,
            name: { equals: payload.serviceTypeName, mode: 'insensitive' },
          },
          select: { id: true },
        })

        if (existingType) {
          resolvedServiceTypeId = existingType.id
        } else {
          const newType = await tx.serviceType.create({
            data: {
              branchId,
              name: payload.serviceTypeName,
              isActive: true,
            },
            select: { id: true },
          })
          resolvedServiceTypeId = newType.id
        }
      }

      return tx.schedule.create({
        data: {
          branchId,
          serviceTypeId: resolvedServiceTypeId!,
          date: payload.date,
          title: payload.title ?? null,
          notes: payload.notes ?? null,
          status: payload.status,
          slots:
            payload.slots.length > 0
              ? {
                  create: payload.slots.map((slot) => ({
                    roleId: slot.roleId,
                    personId: slot.personId ?? null,
                    confirmed: slot.personId ? Boolean(slot.confirmed) : false,
                    notes: slot.notes ?? null,
                  })),
                }
              : undefined,
          setlistItems:
            orderedSetlist.length > 0
              ? {
                  create: orderedSetlist.map(({ item }, index) => ({
                    songId: item.songId,
                    order: index,
                    keyOverride: item.keyOverride ?? null,
                    leaderPersonId: item.leaderPersonId ?? null,
                    notes: item.notes ?? null,
                  })),
                }
              : undefined,
        },
        select: scheduleSelect,
      })
    })

    return reply.status(201).send({ item: created })
  })

  app.patch('/schedules/:id', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = updateScheduleBodySchema.parse(request.body)
    const existing = await getScheduleOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    if (payload.serviceTypeId) {
      const serviceType = await prisma.serviceType.findFirst({
        where: { id: payload.serviceTypeId, branchId: existing.branchId, isActive: true },
        select: { id: true },
      })
      if (!serviceType) {
        throw new NotFoundError('Tipo de culto')
      }
    }

    const updated = await prisma.schedule.update({
      where: { id: existing.id },
      data: {
        ...(payload.serviceTypeId !== undefined ? { serviceTypeId: payload.serviceTypeId } : {}),
        ...(payload.date !== undefined ? { date: payload.date } : {}),
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
        ...(payload.status !== undefined ? { status: payload.status } : {}),
      },
      select: scheduleSelect,
    })

    return { item: updated }
  })

  app.put('/schedules/:id/setlist', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const items = replaceSetlistBodySchema.parse(request.body)
    const existing = await getScheduleOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    await validateSetlistInput(existing.branchId, items)

    const ordered = items
      .map((item, index) => ({ item, order: item.order ?? index, index }))
      .sort((a, b) => a.order - b.order || a.index - b.index)

    const updated = await prisma.$transaction(async (tx) => {
      await tx.worshipSetlistItem.deleteMany({
        where: { scheduleId: existing.id },
      })

      if (ordered.length > 0) {
        await tx.worshipSetlistItem.createMany({
          data: ordered.map(({ item }, index) => ({
            scheduleId: existing.id,
            songId: item.songId,
            order: index,
            keyOverride: item.keyOverride ?? null,
            leaderPersonId: item.leaderPersonId ?? null,
            notes: item.notes ?? null,
          })),
        })
      }

      return tx.schedule.findUniqueOrThrow({
        where: { id: existing.id },
        select: scheduleSelect,
      })
    })

    return { item: updated }
  })

  app.put('/schedules/:id/slots', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const slots = replaceSlotsBodySchema.parse(request.body)
    const existing = await getScheduleOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    await validateSlotsInput(existing.branchId, slots)

    const updated = await prisma.$transaction(async (tx) => {
      await tx.scheduleSlot.deleteMany({
        where: { scheduleId: existing.id },
      })

      if (slots.length > 0) {
        await tx.scheduleSlot.createMany({
          data: slots.map((slot) => ({
            scheduleId: existing.id,
            roleId: slot.roleId,
            personId: slot.personId ?? null,
            confirmed: slot.personId ? Boolean(slot.confirmed) : false,
            notes: slot.notes ?? null,
          })),
        })
      }

      return tx.schedule.findUniqueOrThrow({
        where: { id: existing.id },
        select: scheduleSelect,
      })
    })

    return { item: updated }
  })

  app.patch(
    '/schedules/:id/slots/:slotId/confirm',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = z
        .object({
          id: z.string().min(1),
          slotId: z.string().min(1),
        })
        .parse(request.params)
      const payload = confirmSlotBodySchema.parse(request.body)

      const schedule = await getScheduleOrThrow(params.id)
      ensureCanAccessBranch(request.user.role, request.user.branchId, schedule.branchId)

      const slot = await prisma.scheduleSlot.findFirst({
        where: { id: params.slotId, scheduleId: schedule.id },
        select: { id: true, personId: true },
      })

      if (!slot) {
        throw new NotFoundError('Posição na escala')
      }

      if (!slot.personId && payload.confirmed) {
        throw new ConflictError('Não é possível confirmar uma função sem músico atribuído.')
      }

      if (!isManagementRole(request.user.role)) {
        const user = await prisma.user.findUnique({
          where: { id: request.user.sub },
          select: { personId: true },
        })
        if (!user?.personId || slot.personId !== user.personId) {
          throw new ForbiddenError('Você não tem permissão para confirmar esta escala.')
        }
      }

      const updatedSlot = await prisma.scheduleSlot.update({
        where: { id: slot.id },
        data: { confirmed: payload.confirmed },
        select: {
          id: true,
          scheduleId: true,
          roleId: true,
          personId: true,
          confirmed: true,
          notes: true,
          role: { select: { id: true, name: true } },
          person: {
            select: {
              id: true,
              fullName: true,
              preferredName: true,
              whatsapp: true,
              phone: true,
            },
          },
        },
      })

      return { item: updatedSlot }
    },
  )
}
