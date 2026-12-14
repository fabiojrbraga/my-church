import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Prisma, prisma, ScheduleStatus, UserRole } from '@my-church/database'
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js'

const managementRoles = [
  UserRole.SUPER_ADMIN,
  UserRole.BOARD_MEMBER,
  UserRole.BRANCH_ADMIN,
  UserRole.SECRETARY,
  UserRole.MINISTRY_LEADER,
] as const

const allBranchRoles = [UserRole.SUPER_ADMIN, UserRole.BOARD_MEMBER] as const

const dateOnlyRegex = /^\d{4}-\d{2}-\d{2}$/
const monthRegex = /^\d{4}-(0[1-9]|1[0-2])$/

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
const nullableStringSchema = (max = 500) =>
  z.preprocess(emptyToNull, z.string().max(max).nullable().optional())

const requiredDateTimeSchema = z
  .string()
  .trim()
  .min(1, 'Informe a data e o horario da escala')
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Data invalida')
  .transform((value) => new Date(value))

const optionalFilterDateSchema = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Data invalida')
    .optional(),
)

const optionalMonthSchema = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .refine((value) => monthRegex.test(value), 'Mes deve estar no formato YYYY-MM')
    .optional(),
)

const serviceTypeCreateSchema = z.object({
  branchId: optionalStringSchema,
  name: z.string().trim().min(2, 'Informe o nome do tipo de culto').max(120),
  isActive: z.boolean().default(true),
})

const serviceTypeUpdateSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe o nome do tipo de culto').max(120).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => data.name !== undefined || data.isActive !== undefined, {
    message: 'Informe ao menos um campo para atualizar',
  })

const serviceRoleBodySchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome da funcao').max(120),
})

const scheduleSlotInputSchema = z.object({
  id: nullableStringSchema(64),
  roleId: z.string().trim().min(1, 'Selecione a funcao da vaga'),
  personId: nullableStringSchema(64),
  confirmed: z.boolean().default(false),
  notes: nullableStringSchema(300),
})

const scheduleCreateSchema = z.object({
  branchId: optionalStringSchema,
  serviceTypeId: z.string().trim().min(1, 'Selecione o tipo de culto'),
  date: requiredDateTimeSchema,
  title: nullableStringSchema(160),
  notes: nullableStringSchema(2000),
  status: z.nativeEnum(ScheduleStatus).default(ScheduleStatus.DRAFT),
  slots: z.array(scheduleSlotInputSchema).max(100).default([]),
})

const scheduleUpdateSchema = z.object({
  branchId: optionalStringSchema,
  serviceTypeId: z.string().trim().min(1, 'Selecione o tipo de culto').optional(),
  date: requiredDateTimeSchema.optional(),
  title: nullableStringSchema(160),
  notes: nullableStringSchema(2000),
  status: z.nativeEnum(ScheduleStatus).optional(),
  slots: z.array(scheduleSlotInputSchema).max(100).optional(),
})

const scheduleListQuerySchema = z.object({
  branchId: optionalStringSchema,
  status: z.union([z.literal('all'), z.nativeEnum(ScheduleStatus)]).default('all'),
  serviceTypeId: optionalStringSchema,
  month: optionalMonthSchema,
  from: optionalFilterDateSchema,
  to: optionalFilterDateSchema,
  search: optionalStringSchema,
})

const scheduleDuplicateSchema = z.object({
  date: requiredDateTimeSchema,
  title: nullableStringSchema(160),
  notes: nullableStringSchema(2000),
})

const scheduleStatusSchema = z.object({
  status: z.nativeEnum(ScheduleStatus),
})

const slotConfirmSchema = z.object({
  confirmed: z.boolean().optional(),
})

const availabilityQuerySchema = z.object({
  branchId: optionalStringSchema,
  personId: optionalStringSchema,
})

const availabilityDayInputSchema = z.object({
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  isAvailable: z.boolean(),
  notes: nullableStringSchema(240),
})

const availabilityUpdateSchema = z
  .object({
    days: z.array(availabilityDayInputSchema).min(1, 'Informe ao menos um dia da semana').max(7),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<number>()
    for (let i = 0; i < data.days.length; i++) {
      const day = data.days[i].dayOfWeek
      if (seen.has(day)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['days', i, 'dayOfWeek'],
          message: 'Dia da semana duplicado na requisicao',
        })
      }
      seen.add(day)
    }
  })

const serviceTypeSelect = {
  id: true,
  branchId: true,
  name: true,
  isActive: true,
  branch: {
    select: {
      id: true,
      name: true,
      type: true,
      isActive: true,
    },
  },
  _count: {
    select: {
      schedules: true,
    },
  },
} satisfies Prisma.ServiceTypeSelect

type ServiceTypeWithCount = Prisma.ServiceTypeGetPayload<{ select: typeof serviceTypeSelect }>

const serviceRoleSelect = {
  id: true,
  name: true,
  _count: {
    select: {
      slots: true,
    },
  },
} satisfies Prisma.ServiceRoleSelect

type ServiceRoleWithCount = Prisma.ServiceRoleGetPayload<{ select: typeof serviceRoleSelect }>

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
      isActive: true,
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
          phone: true,
          whatsapp: true,
          category: true,
          isActive: true,
        },
      },
    },
    orderBy: [{ role: { name: 'asc' } }, { id: 'asc' }],
  },
} satisfies Prisma.ScheduleSelect

type ScheduleWithRelations = Prisma.ScheduleGetPayload<{ select: typeof scheduleSelect }>

function canManageAllBranches(role: UserRole) {
  return allBranchRoles.includes(role as (typeof allBranchRoles)[number])
}

function canManageSchedules(role: UserRole) {
  return managementRoles.includes(role as (typeof managementRoles)[number])
}

function resolveTargetBranchId(role: UserRole, userBranchId: string, requestedBranchId?: string) {
  if (canManageAllBranches(role)) {
    return requestedBranchId || userBranchId
  }

  if (requestedBranchId && requestedBranchId !== userBranchId) {
    throw new ForbiddenError('Voce nao tem acesso a esta filial')
  }

  return userBranchId
}

function ensureCanAccessBranch(role: UserRole, userBranchId: string, targetBranchId: string) {
  if (canManageAllBranches(role) || userBranchId === targetBranchId) return
  throw new ForbiddenError('Voce nao tem acesso a esta filial')
}

async function ensureBranchIsActive(branchId: string) {
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { id: true, isActive: true },
  })
  if (!branch) throw new NotFoundError('Filial')
  if (!branch.isActive) throw new ConflictError('Selecione uma filial ativa')
}

async function getCurrentUserPersonId(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { personId: true },
  })
  return user?.personId ?? null
}

function serializeServiceType(item: ServiceTypeWithCount) {
  return {
    id: item.id,
    branchId: item.branchId,
    name: item.name,
    isActive: item.isActive,
    branch: item.branch,
    schedulesCount: item._count.schedules,
    canDelete: item._count.schedules === 0,
  }
}

function serializeServiceRole(item: ServiceRoleWithCount) {
  return {
    id: item.id,
    name: item.name,
    slotsCount: item._count.slots,
    canDelete: item._count.slots === 0,
  }
}

function serializeSchedule(schedule: ScheduleWithRelations) {
  const totalSlots = schedule.slots.length
  const filledSlots = schedule.slots.filter((slot) => slot.personId !== null).length
  const confirmedSlots = schedule.slots.filter(
    (slot) => slot.personId !== null && slot.confirmed,
  ).length

  return {
    id: schedule.id,
    branchId: schedule.branchId,
    serviceTypeId: schedule.serviceTypeId,
    date: schedule.date,
    title: schedule.title,
    notes: schedule.notes,
    status: schedule.status,
    createdAt: schedule.createdAt,
    updatedAt: schedule.updatedAt,
    branch: schedule.branch,
    serviceType: schedule.serviceType,
    slots: schedule.slots.map((slot) => ({
      id: slot.id,
      scheduleId: slot.scheduleId,
      roleId: slot.roleId,
      personId: slot.personId,
      confirmed: slot.confirmed,
      notes: slot.notes,
      role: slot.role,
      person: slot.person
        ? {
            id: slot.person.id,
            fullName: slot.person.fullName,
            phone: slot.person.phone,
            whatsapp: slot.person.whatsapp,
            category: slot.person.category,
          }
        : null,
    })),
    summary: {
      totalSlots,
      filledSlots,
      unfilledSlots: totalSlots - filledSlots,
      confirmedSlots,
      pendingConfirmationSlots: filledSlots - confirmedSlots,
    },
  }
}

async function getScheduleOrThrow(id: string) {
  const schedule = await prisma.schedule.findUnique({
    where: { id },
    select: scheduleSelect,
  })
  if (!schedule) throw new NotFoundError('Escala')
  return schedule
}

async function validateServiceType(
  serviceTypeId: string,
  branchId: string,
  options: { requireActive?: boolean } = {},
) {
  const serviceType = await prisma.serviceType.findUnique({
    where: { id: serviceTypeId },
    select: { id: true, branchId: true, isActive: true },
  })

  if (!serviceType) {
    throw new NotFoundError('Tipo de culto')
  }

  if (serviceType.branchId !== branchId) {
    throw new AppError(
      'O tipo de culto selecionado pertence a outra filial.',
      400,
      'INVALID_SERVICE_TYPE_BRANCH',
    )
  }

  if (options.requireActive && !serviceType.isActive) {
    throw new ConflictError('Selecione um tipo de culto ativo.')
  }

  return serviceType
}

async function validateSlotsReferences(
  branchId: string,
  slots: Array<{ roleId: string; personId?: string | null }>,
) {
  if (slots.length === 0) return

  const roleIds = [...new Set(slots.map((slot) => slot.roleId))]
  const personIds = [...new Set(slots.map((slot) => slot.personId).filter(Boolean) as string[])]

  const [roles, people] = await Promise.all([
    prisma.serviceRole.findMany({
      where: { id: { in: roleIds } },
      select: { id: true },
    }),
    personIds.length > 0
      ? prisma.person.findMany({
          where: { id: { in: personIds }, branchId, isActive: true },
          select: { id: true },
        })
      : Promise.resolve([]),
  ])

  const roleSet = new Set(roles.map((r) => r.id))
  const personSet = new Set(people.map((p) => p.id))

  for (const slot of slots) {
    if (!roleSet.has(slot.roleId)) {
      throw new AppError('Uma ou mais funcoes informadas nao foram encontradas.', 400, 'INVALID_ROLE')
    }
    if (slot.personId && !personSet.has(slot.personId)) {
      throw new AppError(
        'Uma ou mais pessoas selecionadas estao inativas ou pertencem a outra filial.',
        400,
        'INVALID_PERSON',
      )
    }
  }
}

function buildDateFilter(query: {
  month?: string
  from?: string
  to?: string
}): Prisma.DateTimeFilter | undefined {
  const filter: Prisma.DateTimeFilter = {}

  if (query.month && !query.from && !query.to) {
    const [yearStr, monthStr] = query.month.split('-')
    const year = Number(yearStr)
    const monthIndex = Number(monthStr) - 1
    filter.gte = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0, 0))
    filter.lt = new Date(Date.UTC(year, monthIndex + 1, 1, 0, 0, 0, 0))
    return filter
  }

  if (query.from) {
    filter.gte = dateOnlyRegex.test(query.from)
      ? new Date(`${query.from}T00:00:00.000Z`)
      : new Date(query.from)
  }

  if (query.to) {
    filter.lte = dateOnlyRegex.test(query.to)
      ? new Date(`${query.to}T23:59:59.999Z`)
      : new Date(query.to)
  }

  return Object.keys(filter).length > 0 ? filter : undefined
}

export async function scheduleRoutes(app: FastifyInstance) {
  const managementGuard = app.authorize(...managementRoles)

  // ── LOOKUPS UNIFICADOS ───────────────────────────────────────

  app.get('/lookups', { preHandler: [app.authenticate] }, async (request) => {
    const query = z.object({ branchId: optionalStringSchema }).parse(request.query)
    const canManageAll = canManageAllBranches(request.user.role)
    const activeBranchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const [currentPersonId, branches, serviceTypes, serviceRoles, people, availabilities] =
      await Promise.all([
        getCurrentUserPersonId(request.user.sub),
        prisma.branch.findMany({
          where: canManageAll ? {} : { id: request.user.branchId },
          select: { id: true, name: true, type: true, isActive: true },
          orderBy: [{ name: 'asc' }],
        }),
        prisma.serviceType.findMany({
          where: { branchId: activeBranchId },
          select: serviceTypeSelect,
          orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
        }),
        prisma.serviceRole.findMany({
          select: serviceRoleSelect,
          orderBy: [{ name: 'asc' }],
        }),
        prisma.person.findMany({
          where: { branchId: activeBranchId, isActive: true },
          select: {
            id: true,
            branchId: true,
            fullName: true,
            phone: true,
            whatsapp: true,
            category: true,
          },
          orderBy: [{ fullName: 'asc' }],
        }),
        prisma.memberAvailability.findMany({
          where: {
            person: {
              branchId: activeBranchId,
              isActive: true,
            },
          },
          select: {
            id: true,
            personId: true,
            dayOfWeek: true,
            isAvailable: true,
            notes: true,
          },
          orderBy: [{ personId: 'asc' }, { dayOfWeek: 'asc' }],
        }),
      ])

    return {
      branches,
      activeBranchId,
      canManageAllBranches: canManageAll,
      canManageSchedules: canManageSchedules(request.user.role),
      currentPersonId,
      serviceTypes: serviceTypes.map(serializeServiceType),
      serviceRoles: serviceRoles.map(serializeServiceRole),
      people,
      availabilities,
    }
  })

  // ── CRUD: TIPOS DE CULTO (ServiceType) ───────────────────────

  app.get('/service-types', { preHandler: [app.authenticate] }, async (request) => {
    const query = z
      .object({
        branchId: optionalStringSchema,
        activeOnly: z.enum(['true', 'false']).optional(),
      })
      .parse(request.query)

    const targetBranchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const items = await prisma.serviceType.findMany({
      where: {
        branchId: targetBranchId,
        ...(query.activeOnly === 'true' ? { isActive: true } : {}),
      },
      select: serviceTypeSelect,
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    })

    return { items: items.map(serializeServiceType) }
  })

  app.post('/service-types', { preHandler: [managementGuard] }, async (request, reply) => {
    const payload = serviceTypeCreateSchema.parse(request.body)
    const targetBranchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )
    await ensureBranchIsActive(targetBranchId)

    const duplicate = await prisma.serviceType.findFirst({
      where: {
        branchId: targetBranchId,
        name: { equals: payload.name, mode: 'insensitive' },
      },
      select: { id: true },
    })

    if (duplicate) {
      throw new ConflictError('Ja existe um tipo de culto com este nome nesta filial.')
    }

    const created = await prisma.serviceType.create({
      data: {
        branchId: targetBranchId,
        name: payload.name,
        isActive: payload.isActive,
      },
      select: serviceTypeSelect,
    })

    return reply.status(201).send({ item: serializeServiceType(created) })
  })

  app.patch('/service-types/:id', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = serviceTypeUpdateSchema.parse(request.body)

    const existing = await prisma.serviceType.findUnique({
      where: { id: params.id },
      select: { id: true, branchId: true, name: true },
    })

    if (!existing) throw new NotFoundError('Tipo de culto')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    if (payload.name) {
      const duplicate = await prisma.serviceType.findFirst({
        where: {
          branchId: existing.branchId,
          name: { equals: payload.name, mode: 'insensitive' },
          NOT: { id: existing.id },
        },
        select: { id: true },
      })

      if (duplicate) {
        throw new ConflictError('Ja existe um tipo de culto com este nome nesta filial.')
      }
    }

    const updated = await prisma.serviceType.update({
      where: { id: existing.id },
      data: {
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {}),
      },
      select: serviceTypeSelect,
    })

    return { item: serializeServiceType(updated) }
  })

  app.delete('/service-types/:id', { preHandler: [managementGuard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)

    const existing = await prisma.serviceType.findUnique({
      where: { id: params.id },
      select: serviceTypeSelect,
    })

    if (!existing) throw new NotFoundError('Tipo de culto')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    if (existing._count.schedules > 0) {
      throw new ConflictError(
        'Este tipo de culto possui escalas vinculadas e nao pode ser excluido. Desative-o em vez de excluir.',
      )
    }

    await prisma.serviceType.delete({ where: { id: existing.id } })
    return reply.status(204).send()
  })

  // ── CRUD: FUNCOES DE ESCALA (ServiceRole) ────────────────────

  app.get('/service-roles', { preHandler: [app.authenticate] }, async () => {
    const items = await prisma.serviceRole.findMany({
      select: serviceRoleSelect,
      orderBy: [{ name: 'asc' }],
    })

    return { items: items.map(serializeServiceRole) }
  })

  app.post('/service-roles', { preHandler: [managementGuard] }, async (request, reply) => {
    const payload = serviceRoleBodySchema.parse(request.body)

    const duplicate = await prisma.serviceRole.findFirst({
      where: {
        name: { equals: payload.name, mode: 'insensitive' },
      },
      select: { id: true },
    })

    if (duplicate) {
      throw new ConflictError('Ja existe uma funcao com este nome.')
    }

    const created = await prisma.serviceRole.create({
      data: { name: payload.name },
      select: serviceRoleSelect,
    })

    return reply.status(201).send({ item: serializeServiceRole(created) })
  })

  app.patch('/service-roles/:id', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = serviceRoleBodySchema.parse(request.body)

    const existing = await prisma.serviceRole.findUnique({
      where: { id: params.id },
      select: { id: true },
    })

    if (!existing) throw new NotFoundError('Funcao')

    const duplicate = await prisma.serviceRole.findFirst({
      where: {
        name: { equals: payload.name, mode: 'insensitive' },
        NOT: { id: existing.id },
      },
      select: { id: true },
    })

    if (duplicate) {
      throw new ConflictError('Ja existe uma funcao com este nome.')
    }

    const updated = await prisma.serviceRole.update({
      where: { id: existing.id },
      data: { name: payload.name },
      select: serviceRoleSelect,
    })

    return { item: serializeServiceRole(updated) }
  })

  app.delete('/service-roles/:id', { preHandler: [managementGuard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)

    const existing = await prisma.serviceRole.findUnique({
      where: { id: params.id },
      select: serviceRoleSelect,
    })

    if (!existing) throw new NotFoundError('Funcao')

    if (existing._count.slots > 0) {
      throw new ConflictError(
        'Esta funcao possui vagas vinculadas em escalas e nao pode ser excluida.',
      )
    }

    await prisma.serviceRole.delete({ where: { id: existing.id } })
    return reply.status(204).send()
  })

  // ── DISPONIBILIDADE SEMANAL (MemberAvailability) ─────────────

  app.get('/availability', { preHandler: [app.authenticate] }, async (request) => {
    const query = availabilityQuerySchema.parse(request.query)

    if (query.personId) {
      const person = await prisma.person.findUnique({
        where: { id: query.personId },
        select: { id: true, branchId: true, fullName: true, category: true },
      })

      if (!person) throw new NotFoundError('Pessoa')
      ensureCanAccessBranch(request.user.role, request.user.branchId, person.branchId)

      const items = await prisma.memberAvailability.findMany({
        where: { personId: person.id },
        select: {
          id: true,
          personId: true,
          dayOfWeek: true,
          isAvailable: true,
          notes: true,
        },
        orderBy: [{ dayOfWeek: 'asc' }],
      })

      return { person, items }
    }

    const targetBranchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const items = await prisma.memberAvailability.findMany({
      where: {
        person: {
          branchId: targetBranchId,
          isActive: true,
        },
      },
      select: {
        id: true,
        personId: true,
        dayOfWeek: true,
        isAvailable: true,
        notes: true,
        person: {
          select: {
            id: true,
            fullName: true,
            category: true,
          },
        },
      },
      orderBy: [{ person: { fullName: 'asc' } }, { dayOfWeek: 'asc' }],
    })

    return { items }
  })

  app.put('/availability/:personId', { preHandler: [app.authenticate] }, async (request) => {
    const params = z.object({ personId: z.string().min(1) }).parse(request.params)
    const payload = availabilityUpdateSchema.parse(request.body)

    const person = await prisma.person.findUnique({
      where: { id: params.personId },
      select: { id: true, branchId: true, isActive: true, fullName: true },
    })

    if (!person || !person.isActive) {
      throw new NotFoundError('Pessoa')
    }

    ensureCanAccessBranch(request.user.role, request.user.branchId, person.branchId)

    if (!canManageSchedules(request.user.role)) {
      const currentPersonId = await getCurrentUserPersonId(request.user.sub)
      if (!currentPersonId || currentPersonId !== person.id) {
        throw new ForbiddenError('Voce so pode atualizar a sua propria disponibilidade.')
      }
    }

    await prisma.$transaction(
      payload.days.map((day) =>
        prisma.memberAvailability.upsert({
          where: {
            personId_dayOfWeek: {
              personId: person.id,
              dayOfWeek: day.dayOfWeek,
            },
          },
          update: {
            isAvailable: day.isAvailable,
            notes: day.notes ?? null,
          },
          create: {
            personId: person.id,
            dayOfWeek: day.dayOfWeek,
            isAvailable: day.isAvailable,
            notes: day.notes ?? null,
          },
        }),
      ),
    )

    const items = await prisma.memberAvailability.findMany({
      where: { personId: person.id },
      select: {
        id: true,
        personId: true,
        dayOfWeek: true,
        isAvailable: true,
        notes: true,
      },
      orderBy: [{ dayOfWeek: 'asc' }],
    })

    return { personId: person.id, items }
  })

  // ── CRUD: ESCALAS (Schedule) ─────────────────────────────────

  app.get('/', { preHandler: [app.authenticate] }, async (request) => {
    const query = scheduleListQuerySchema.parse(request.query)
    const canManageAll = canManageAllBranches(request.user.role)

    if (!canManageAll && query.branchId && query.branchId !== request.user.branchId) {
      throw new ForbiddenError('Voce nao tem acesso a esta filial')
    }

    const branchFilter = canManageAll
      ? query.branchId && query.branchId !== 'all'
        ? query.branchId
        : undefined
      : request.user.branchId

    const dateFilter = buildDateFilter(query)

    const schedules = await prisma.schedule.findMany({
      where: {
        AND: [
          branchFilter ? { branchId: branchFilter } : {},
          query.status !== 'all' ? { status: query.status } : {},
          query.serviceTypeId ? { serviceTypeId: query.serviceTypeId } : {},
          dateFilter ? { date: dateFilter } : {},
          query.search
            ? {
                OR: [
                  { title: { contains: query.search, mode: 'insensitive' } },
                  { notes: { contains: query.search, mode: 'insensitive' } },
                  { serviceType: { name: { contains: query.search, mode: 'insensitive' } } },
                  {
                    slots: {
                      some: {
                        OR: [
                          { person: { fullName: { contains: query.search, mode: 'insensitive' } } },
                          { role: { name: { contains: query.search, mode: 'insensitive' } } },
                        ],
                      },
                    },
                  },
                ],
              }
            : {},
        ],
      },
      select: scheduleSelect,
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    })

    return { items: schedules.map(serializeSchedule) }
  })

  app.post('/', { preHandler: [managementGuard] }, async (request, reply) => {
    const payload = scheduleCreateSchema.parse(request.body)
    const targetBranchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )

    await ensureBranchIsActive(targetBranchId)
    await validateServiceType(payload.serviceTypeId, targetBranchId, { requireActive: true })
    await validateSlotsReferences(targetBranchId, payload.slots)

    const created = await prisma.schedule.create({
      data: {
        branchId: targetBranchId,
        serviceTypeId: payload.serviceTypeId,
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
                  confirmed: slot.personId ? slot.confirmed : false,
                  notes: slot.notes ?? null,
                })),
              }
            : undefined,
      },
      select: scheduleSelect,
    })

    return reply.status(201).send({ item: serializeSchedule(created) })
  })

  app.get('/:id', { preHandler: [app.authenticate] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const schedule = await getScheduleOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, schedule.branchId)

    return { item: serializeSchedule(schedule) }
  })

  app.patch('/:id', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = scheduleUpdateSchema.parse(request.body)

    const existing = await getScheduleOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const targetBranchId = canManageAllBranches(request.user.role)
      ? payload.branchId ?? existing.branchId
      : existing.branchId

    ensureCanAccessBranch(request.user.role, request.user.branchId, targetBranchId)

    if (targetBranchId !== existing.branchId) {
      await ensureBranchIsActive(targetBranchId)
    }

    const nextServiceTypeId = payload.serviceTypeId ?? existing.serviceTypeId
    if (payload.serviceTypeId !== undefined || targetBranchId !== existing.branchId) {
      await validateServiceType(nextServiceTypeId, targetBranchId, {
        requireActive: payload.serviceTypeId !== undefined && payload.serviceTypeId !== existing.serviceTypeId,
      })
    }

    if (payload.slots !== undefined) {
      await validateSlotsReferences(targetBranchId, payload.slots)
    } else if (targetBranchId !== existing.branchId) {
      await validateSlotsReferences(targetBranchId, existing.slots)
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (payload.slots !== undefined) {
        const existingSlotIds = new Set(existing.slots.map((slot) => slot.id))
        const keepIds = new Set<string>()

        for (const slot of payload.slots) {
          const normalizedPersonId = slot.personId ?? null
          const normalizedConfirmed = normalizedPersonId ? slot.confirmed : false

          if (slot.id && existingSlotIds.has(slot.id)) {
            keepIds.add(slot.id)
            await tx.scheduleSlot.update({
              where: { id: slot.id },
              data: {
                roleId: slot.roleId,
                personId: normalizedPersonId,
                confirmed: normalizedConfirmed,
                notes: slot.notes ?? null,
              },
            })
          } else {
            await tx.scheduleSlot.create({
              data: {
                scheduleId: existing.id,
                roleId: slot.roleId,
                personId: normalizedPersonId,
                confirmed: normalizedConfirmed,
                notes: slot.notes ?? null,
              },
            })
          }
        }

        const toDeleteIds = existing.slots
          .map((slot) => slot.id)
          .filter((slotId) => !keepIds.has(slotId))

        if (toDeleteIds.length > 0) {
          await tx.scheduleSlot.deleteMany({
            where: {
              id: { in: toDeleteIds },
              scheduleId: existing.id,
            },
          })
        }
      }

      return tx.schedule.update({
        where: { id: existing.id },
        data: {
          branchId: targetBranchId,
          serviceTypeId: nextServiceTypeId,
          ...(payload.date !== undefined ? { date: payload.date } : {}),
          ...(payload.title !== undefined ? { title: payload.title } : {}),
          ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
          ...(payload.status !== undefined ? { status: payload.status } : {}),
        },
        select: scheduleSelect,
      })
    })

    return { item: serializeSchedule(updated) }
  })

  app.delete('/:id', { preHandler: [managementGuard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const existing = await getScheduleOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    await prisma.schedule.delete({ where: { id: existing.id } })
    return reply.status(204).send()
  })

  // ── ACOES RAPIDAS: DUPLICAR, STATUS E CONFIRMACAO DE SLOT ────

  app.post('/:id/duplicate', { preHandler: [managementGuard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = scheduleDuplicateSchema.parse(request.body)

    const existing = await getScheduleOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const duplicated = await prisma.schedule.create({
      data: {
        branchId: existing.branchId,
        serviceTypeId: existing.serviceTypeId,
        date: payload.date,
        title: payload.title !== undefined ? payload.title : existing.title,
        notes: payload.notes !== undefined ? payload.notes : existing.notes,
        status: ScheduleStatus.DRAFT,
        slots:
          existing.slots.length > 0
            ? {
                create: existing.slots.map((slot) => ({
                  roleId: slot.roleId,
                  personId: slot.person && slot.person.isActive ? slot.personId : null,
                  confirmed: false,
                  notes: slot.notes ?? null,
                })),
              }
            : undefined,
      },
      select: scheduleSelect,
    })

    return reply.status(201).send({ item: serializeSchedule(duplicated) })
  })

  app.patch('/:id/status', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = scheduleStatusSchema.parse(request.body)

    const existing = await getScheduleOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const updated = await prisma.schedule.update({
      where: { id: existing.id },
      data: { status: payload.status },
      select: scheduleSelect,
    })

    return { item: serializeSchedule(updated) }
  })

  app.patch(
    '/:id/slots/:slotId/confirm',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = z
        .object({ id: z.string().min(1), slotId: z.string().min(1) })
        .parse(request.params)
      const payload = slotConfirmSchema.parse(request.body ?? {})

      const schedule = await getScheduleOrThrow(params.id)
      ensureCanAccessBranch(request.user.role, request.user.branchId, schedule.branchId)

      const slot = schedule.slots.find((item) => item.id === params.slotId)
      if (!slot) {
        throw new NotFoundError('Vaga da escala')
      }

      if (!canManageSchedules(request.user.role)) {
        const currentPersonId = await getCurrentUserPersonId(request.user.sub)
        if (!currentPersonId || slot.personId !== currentPersonId) {
          throw new ForbiddenError('Voce so pode confirmar a sua propria participacao.')
        }
      }

      const nextConfirmed = payload.confirmed !== undefined ? payload.confirmed : !slot.confirmed

      if (nextConfirmed && !slot.personId) {
        throw new AppError(
          'Atribua uma pessoa a vaga antes de confirmar a participacao.',
          400,
          'SLOT_UNASSIGNED',
        )
      }

      const updatedSlot = await prisma.scheduleSlot.update({
        where: { id: slot.id },
        data: { confirmed: nextConfirmed },
        select: {
          id: true,
          scheduleId: true,
          roleId: true,
          personId: true,
          confirmed: true,
          notes: true,
        },
      })

      const updatedSchedule = await getScheduleOrThrow(schedule.id)

      return {
        item: serializeSchedule(updatedSchedule),
        slot: updatedSlot,
      }
    },
  )
}
