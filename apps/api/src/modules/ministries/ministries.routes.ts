import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Prisma, prisma, UserRole } from '@my-church/database'
import { deleteImageByUrl, normalizeStoredImageUrl } from '../../services/storage.service.js'
import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js'

const managementRoles = [
  UserRole.SUPER_ADMIN,
  UserRole.BOARD_MEMBER,
  UserRole.BRANCH_ADMIN,
  UserRole.SECRETARY,
  UserRole.MINISTRY_LEADER,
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
const nullableIntSchema = z.preprocess((value) => {
  if (value === '' || value === null) return null
  if (value === undefined) return undefined
  return value
}, z.coerce.number().int().positive('Informe um codigo inteiro positivo').max(999999).nullable().optional())
const nullableStringSchema = (max = 2000) =>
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

const listQuerySchema = z.object({
  search: optionalStringSchema,
  status: z.enum(['all', 'active', 'inactive']).default('all'),
  visibility: z.enum(['all', 'public', 'internal']).default('all'),
  branchId: optionalStringSchema,
})

const ministryBodySchema = z.object({
  branchId: optionalStringSchema,
  code: nullableIntSchema,
  name: z.string().trim().min(2, 'Informe o nome do ministerio').max(120),
  description: nullableStringSchema(2000),
  coverImageUrl: nullableAssetUrlSchema,
  isPublic: z.boolean().default(true),
  isActive: z.boolean().default(true),
})

const ministryStatusSchema = z.object({
  isActive: z.boolean(),
})

const ministryMemberBodySchema = z.object({
  personId: z.string().trim().min(1, 'Selecione a pessoa'),
  isLeader: z.boolean().default(false),
})

const ministryMemberLeaderSchema = z.object({
  isLeader: z.boolean(),
})

const ministrySelect = {
  id: true,
  branchId: true,
  code: true,
  name: true,
  description: true,
  coverImageUrl: true,
  isPublic: true,
  isActive: true,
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
  members: {
    select: {
      id: true,
      ministryId: true,
      personId: true,
      isLeader: true,
      startDate: true,
      endDate: true,
      person: {
        select: {
          id: true,
          fullName: true,
          email: true,
          whatsapp: true,
          phone: true,
          category: true,
        },
      },
    },
    orderBy: [{ isLeader: 'desc' }, { person: { fullName: 'asc' } }],
  },
  _count: {
    select: {
      members: true,
      eventLinks: true,
      transactions: true,
      reconciliationEntries: true,
    },
  },
} satisfies Prisma.MinistrySelect

type MinistryWithRelations = Prisma.MinistryGetPayload<{ select: typeof ministrySelect }>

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

  if (!branch) throw new NotFoundError('Filial')
  if (!branch.isActive) throw new ConflictError('Selecione uma filial ativa')
}

async function getMinistryOrThrow(id: string) {
  const ministry = await prisma.ministry.findUnique({
    where: { id },
    select: ministrySelect,
  })

  if (!ministry) throw new NotFoundError('Ministerio')
  return ministry
}

function serializeMinistry(ministry: MinistryWithRelations) {
  const totalLinks =
    ministry._count.members +
    ministry._count.eventLinks +
    ministry._count.transactions +
    ministry._count.reconciliationEntries

  return {
    id: ministry.id,
    branchId: ministry.branchId,
    code: ministry.code,
    name: ministry.name,
    description: ministry.description,
    coverImageUrl: normalizeStoredImageUrl(ministry.coverImageUrl),
    isPublic: ministry.isPublic,
    isActive: ministry.isActive,
    createdAt: ministry.createdAt,
    updatedAt: ministry.updatedAt,
    branch: ministry.branch,
    members: ministry.members,
    leaders: ministry.members.filter((m) => m.isLeader),
    counts: {
      ...ministry._count,
      total: totalLinks,
    },
    canDelete: totalLinks === 0,
  }
}

export async function ministryRoutes(app: FastifyInstance) {
  const managementGuard = app.authorize(...managementRoles)

  app.get('/options', { preHandler: [managementGuard] }, async (request) => {
    const canManageAll = canManageAllBranches(request.user.role)

    const [branches, people] = await Promise.all([
      prisma.branch.findMany({
        where: canManageAll ? {} : { id: request.user.branchId },
        select: { id: true, name: true, type: true, isActive: true },
        orderBy: [{ name: 'asc' }],
      }),
      prisma.person.findMany({
        where: {
          isActive: true,
          ...(canManageAll ? {} : { branchId: request.user.branchId }),
        },
        select: {
          id: true,
          branchId: true,
          fullName: true,
          email: true,
          whatsapp: true,
          category: true,
        },
        orderBy: [{ fullName: 'asc' }],
      }),
    ])

    return {
      branches,
      people,
      canManageAllBranches: canManageAll,
      currentBranchId: request.user.branchId,
    }
  })

  app.get('/', { preHandler: [managementGuard] }, async (request) => {
    const query = listQuerySchema.parse(request.query)
    const branchId = canManageAllBranches(request.user.role)
      ? query.branchId
      : request.user.branchId

    const ministries = await prisma.ministry.findMany({
      where: {
        AND: [
          branchId ? { branchId } : {},
          query.search
            ? {
                OR: [
                  { name: { contains: query.search, mode: 'insensitive' } },
                  { description: { contains: query.search, mode: 'insensitive' } },
                ],
              }
            : {},
          query.status === 'active'
            ? { isActive: true }
            : query.status === 'inactive'
              ? { isActive: false }
              : {},
          query.visibility === 'public'
            ? { isPublic: true }
            : query.visibility === 'internal'
              ? { isPublic: false }
              : {},
        ],
      },
      select: ministrySelect,
      orderBy: [{ name: 'asc' }],
    })

    return { items: ministries.map(serializeMinistry) }
  })

  app.post('/', { preHandler: [managementGuard] }, async (request, reply) => {
    const payload = ministryBodySchema.parse(request.body)
    const targetBranchId = canManageAllBranches(request.user.role)
      ? payload.branchId ?? request.user.branchId
      : request.user.branchId

    ensureCanAccessBranch(request.user.role, request.user.branchId, targetBranchId)
    await ensureBranchIsAvailable(targetBranchId)

    const duplicate = await prisma.ministry.findFirst({
      where: {
        branchId: targetBranchId,
        name: { equals: payload.name, mode: 'insensitive' },
      },
      select: { id: true },
    })

    if (duplicate) {
      throw new ConflictError('Ja existe um ministerio com este nome nesta filial.')
    }

    const created = await prisma.ministry.create({
      data: {
        branchId: targetBranchId,
        ...(payload.code !== undefined ? { code: payload.code } : {}),
        name: payload.name,
        description: payload.description ?? null,
        coverImageUrl: payload.coverImageUrl ?? null,
        isPublic: payload.isPublic,
        isActive: payload.isActive,
      },
      select: ministrySelect,
    })

    return reply.status(201).send({ item: serializeMinistry(created) })
  })

  app.get('/:id', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const ministry = await getMinistryOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, ministry.branchId)

    return { item: serializeMinistry(ministry) }
  })

  app.put('/:id', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = ministryBodySchema.parse(request.body)
    const existing = await getMinistryOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const targetBranchId = canManageAllBranches(request.user.role)
      ? payload.branchId ?? existing.branchId
      : existing.branchId

    ensureCanAccessBranch(request.user.role, request.user.branchId, targetBranchId)
    await ensureBranchIsAvailable(targetBranchId)

    const duplicate = await prisma.ministry.findFirst({
      where: {
        branchId: targetBranchId,
        name: { equals: payload.name, mode: 'insensitive' },
        NOT: { id: params.id },
      },
      select: { id: true },
    })

    if (duplicate) {
      throw new ConflictError('Ja existe um ministerio com este nome nesta filial.')
    }

    const updated = await prisma.ministry.update({
      where: { id: params.id },
      data: {
        branchId: targetBranchId,
        ...(payload.code !== undefined ? { code: payload.code } : {}),
        name: payload.name,
        description: payload.description ?? null,
        coverImageUrl: payload.coverImageUrl ?? null,
        isPublic: payload.isPublic,
        isActive: payload.isActive,
      },
      select: ministrySelect,
    })

    if (existing.coverImageUrl && existing.coverImageUrl !== updated.coverImageUrl) {
      await deleteImageByUrl(existing.coverImageUrl)
    }

    return { item: serializeMinistry(updated) }
  })

  app.patch('/:id/status', { preHandler: [managementGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = ministryStatusSchema.parse(request.body)
    const existing = await getMinistryOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const updated = await prisma.ministry.update({
      where: { id: params.id },
      data: { isActive: payload.isActive },
      select: ministrySelect,
    })

    return { item: serializeMinistry(updated) }
  })

  app.delete('/:id', { preHandler: [managementGuard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const existing = await getMinistryOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const serialized = serializeMinistry(existing)
    if (!serialized.canDelete) {
      throw new ConflictError(
        'Este ministerio possui vinculos (membros, eventos ou lancamentos) e nao pode ser excluido. Desative-o em vez de excluir.',
      )
    }

    await prisma.ministry.delete({ where: { id: params.id } })
    await deleteImageByUrl(existing.coverImageUrl)

    return reply.status(204).send()
  })

  app.post('/:id/members', { preHandler: [managementGuard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = ministryMemberBodySchema.parse(request.body)
    const ministry = await getMinistryOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, ministry.branchId)

    const person = await prisma.person.findUnique({
      where: { id: payload.personId },
      select: { id: true, branchId: true, isActive: true },
    })

    if (!person || !person.isActive) {
      throw new NotFoundError('Pessoa')
    }

    if (person.branchId !== ministry.branchId) {
      throw new ConflictError('A pessoa selecionada pertence a outra filial.')
    }

    const existing = await prisma.ministryMember.findUnique({
      where: {
        ministryId_personId: {
          ministryId: ministry.id,
          personId: person.id,
        },
      },
      select: { id: true },
    })

    if (existing) {
      throw new ConflictError('Esta pessoa ja esta vinculada a este ministerio.')
    }

    const member = await prisma.ministryMember.create({
      data: {
        ministryId: ministry.id,
        personId: person.id,
        isLeader: payload.isLeader,
      },
      select: {
        id: true,
        ministryId: true,
        personId: true,
        isLeader: true,
        startDate: true,
        endDate: true,
        person: {
          select: {
            id: true,
            fullName: true,
            email: true,
            whatsapp: true,
            phone: true,
            category: true,
          },
        },
      },
    })

    return reply.status(201).send({ item: member })
  })

  app.patch('/:id/members/:memberId', { preHandler: [managementGuard] }, async (request) => {
    const params = z
      .object({ id: z.string().min(1), memberId: z.string().min(1) })
      .parse(request.params)
    const payload = ministryMemberLeaderSchema.parse(request.body)
    const ministry = await getMinistryOrThrow(params.id)
    ensureCanAccessBranch(request.user.role, request.user.branchId, ministry.branchId)

    const existing = await prisma.ministryMember.findFirst({
      where: { id: params.memberId, ministryId: ministry.id },
      select: { id: true },
    })

    if (!existing) throw new NotFoundError('Vinculo de ministerio')

    const updated = await prisma.ministryMember.update({
      where: { id: existing.id },
      data: { isLeader: payload.isLeader },
      select: {
        id: true,
        ministryId: true,
        personId: true,
        isLeader: true,
        startDate: true,
        endDate: true,
        person: {
          select: {
            id: true,
            fullName: true,
            email: true,
            whatsapp: true,
            phone: true,
            category: true,
          },
        },
      },
    })

    return { item: updated }
  })

  app.delete(
    '/:id/members/:memberId',
    { preHandler: [managementGuard] },
    async (request, reply) => {
      const params = z
        .object({ id: z.string().min(1), memberId: z.string().min(1) })
        .parse(request.params)
      const ministry = await getMinistryOrThrow(params.id)
      ensureCanAccessBranch(request.user.role, request.user.branchId, ministry.branchId)

      const existing = await prisma.ministryMember.findFirst({
        where: { id: params.memberId, ministryId: ministry.id },
        select: { id: true },
      })

      if (!existing) throw new NotFoundError('Vinculo de ministerio')

      await prisma.ministryMember.delete({ where: { id: existing.id } })
      return reply.status(204).send()
    },
  )
}
