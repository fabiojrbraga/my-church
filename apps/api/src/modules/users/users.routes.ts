import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import bcrypt from 'bcryptjs'
import { BoardRole, Prisma, prisma, UserRole } from '@my-church/database'
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js'

const adminRoles = [UserRole.SUPER_ADMIN, UserRole.BRANCH_ADMIN] as const
const allUserRoles = Object.values(UserRole)
const branchAdminAssignableRoles = allUserRoles.filter((role) => role !== UserRole.SUPER_ADMIN)

const datePattern = /^\d{4}-\d{2}-\d{2}$/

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
const nullableIdSchema = z.preprocess(emptyToNull, z.string().min(1).nullable().optional())

function parseDateInput(value: string): Date {
  const trimmed = value.trim()
  if (datePattern.test(trimmed)) {
    const parsed = new Date(`${trimmed}T12:00:00.000Z`)
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === trimmed) {
      return parsed
    }
    throw new AppError('Data invalida', 400, 'INVALID_DATE')
  }

  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError('Data invalida', 400, 'INVALID_DATE')
  }
  return parsed
}

const requiredDateSchema = z
  .string()
  .trim()
  .min(1, 'Informe a data')
  .transform((value) => parseDateInput(value))

const nullableDateSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .transform((value) => parseDateInput(value))
    .nullable()
    .optional(),
)

const booleanFilterSchema = z
  .preprocess(emptyToUndefined, z.enum(['all', 'true', 'false']).optional())
  .transform((value) => {
    if (value === 'true') return true
    if (value === 'false') return false
    return undefined
  })

const lookupsQuerySchema = z.object({
  branchId: optionalStringSchema,
})

const listUsersQuerySchema = z.object({
  branchId: optionalStringSchema,
  role: z.preprocess(
    emptyToUndefined,
    z.union([z.literal('all'), z.nativeEnum(UserRole)]).optional(),
  ),
  isActive: booleanFilterSchema,
  search: optionalStringSchema,
})

const createUserBodySchema = z.object({
  email: z
    .string()
    .trim()
    .email('Informe um e-mail valido')
    .transform((value) => value.toLowerCase()),
  password: z
    .string()
    .min(8, 'A senha deve ter pelo menos 8 caracteres')
    .max(128, 'A senha deve ter no maximo 128 caracteres'),
  role: z.nativeEnum(UserRole),
  branchId: optionalStringSchema,
  personId: nullableIdSchema,
  isActive: z.boolean().optional().default(true),
})

const updateUserBodySchema = z.object({
  email: z
    .preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .email('Informe um e-mail valido')
        .transform((value) => value.toLowerCase())
        .optional(),
    )
    .optional(),
  role: z.nativeEnum(UserRole).optional(),
  branchId: optionalStringSchema,
  personId: nullableIdSchema,
  isActive: z.boolean().optional(),
})

const resetPasswordBodySchema = z
  .object({
    password: z
      .string()
      .min(8, 'A senha deve ter pelo menos 8 caracteres')
      .max(128, 'A senha deve ter no maximo 128 caracteres')
      .optional(),
    newPassword: z
      .string()
      .min(8, 'A senha deve ter pelo menos 8 caracteres')
      .max(128, 'A senha deve ter no maximo 128 caracteres')
      .optional(),
  })
  .refine((data) => Boolean(data.password || data.newPassword), {
    message: 'Informe a nova senha com pelo menos 8 caracteres',
    path: ['password'],
  })

const listBoardMembersQuerySchema = z.object({
  branchId: optionalStringSchema,
  role: z.preprocess(
    emptyToUndefined,
    z.union([z.literal('all'), z.nativeEnum(BoardRole)]).optional(),
  ),
  isActive: booleanFilterSchema,
  search: optionalStringSchema,
})

const createBoardMemberBodySchema = z.object({
  personId: z.string().trim().min(1, 'Selecione uma pessoa'),
  branchId: optionalStringSchema,
  role: z.nativeEnum(BoardRole),
  startDate: requiredDateSchema,
  endDate: nullableDateSchema,
  isActive: z.boolean().optional().default(true),
})

const updateBoardMemberBodySchema = z.object({
  personId: optionalStringSchema,
  branchId: optionalStringSchema,
  role: z.nativeEnum(BoardRole).optional(),
  startDate: z
    .preprocess(
      emptyToUndefined,
      z
        .string()
        .transform((value) => parseDateInput(value))
        .optional(),
    )
    .optional(),
  endDate: nullableDateSchema,
  isActive: z.boolean().optional(),
})

const listAuditLogsQuerySchema = z.object({
  resource: optionalStringSchema,
  action: optionalStringSchema,
  userId: optionalStringSchema,
  branchId: optionalStringSchema,
  limit: z.coerce.number().int().min(1).max(200).default(50),
})

const userSafeSelect = {
  id: true,
  email: true,
  role: true,
  branchId: true,
  personId: true,
  isActive: true,
  lastLoginAt: true,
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
  person: {
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      category: true,
    },
  },
} as const

const boardMemberSelect = {
  id: true,
  personId: true,
  branchId: true,
  role: true,
  startDate: true,
  endDate: true,
  isActive: true,
  createdAt: true,
  person: {
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      category: true,
    },
  },
  branch: {
    select: {
      id: true,
      name: true,
      type: true,
    },
  },
} as const

function isSuperAdmin(role: UserRole) {
  return role === UserRole.SUPER_ADMIN
}

function resolveBranchScope(
  actorRole: UserRole,
  actorBranchId: string,
  requestedBranchId?: string,
) {
  if (isSuperAdmin(actorRole)) {
    return requestedBranchId || actorBranchId
  }

  if (requestedBranchId && requestedBranchId !== actorBranchId) {
    throw new ForbiddenError('Voce nao tem permissao para gerenciar outra filial')
  }

  return actorBranchId
}

function ensureBranchAccess(actorRole: UserRole, actorBranchId: string, targetBranchId: string) {
  if (isSuperAdmin(actorRole) || actorBranchId === targetBranchId) return
  throw new ForbiddenError('Voce nao tem permissao para acessar registros de outra filial')
}

async function ensureBranchExists(branchId: string, requireActive = false) {
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { id: true, name: true, isActive: true },
  })
  if (!branch) {
    throw new NotFoundError('Filial')
  }
  if (requireActive && !branch.isActive) {
    throw new ConflictError('Selecione uma filial ativa')
  }
  return branch
}

async function ensurePersonForUser(
  personId: string,
  targetBranchId: string,
  ignoreUserId?: string,
) {
  const person = await prisma.person.findUnique({
    where: { id: personId },
    select: {
      id: true,
      fullName: true,
      branchId: true,
      isActive: true,
      user: { select: { id: true } },
    },
  })

  if (!person) {
    throw new NotFoundError('Pessoa')
  }

  if (person.branchId !== targetBranchId) {
    throw new AppError(
      'A pessoa selecionada pertence a outra filial',
      400,
      'PERSON_BRANCH_MISMATCH',
    )
  }

  if (person.user && person.user.id !== ignoreUserId) {
    throw new ConflictError('Esta pessoa ja possui um usuario vinculado')
  }

  return person
}

async function ensurePersonForBoard(personId: string, targetBranchId: string) {
  const person = await prisma.person.findUnique({
    where: { id: personId },
    select: { id: true, fullName: true, branchId: true, isActive: true },
  })

  if (!person) {
    throw new NotFoundError('Pessoa')
  }

  if (person.branchId !== targetBranchId) {
    throw new AppError(
      'A pessoa selecionada pertence a outra filial',
      400,
      'PERSON_BRANCH_MISMATCH',
    )
  }

  return person
}

function toAuditUserSnapshot(user: {
  id: string
  email: string
  role: UserRole
  branchId: string
  personId: string | null
  isActive: boolean
}): Prisma.InputJsonValue {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    branchId: user.branchId,
    personId: user.personId,
    isActive: user.isActive,
  }
}

function toAuditBoardSnapshot(member: {
  id: string
  personId: string
  branchId: string
  role: BoardRole
  startDate: Date
  endDate: Date | null
  isActive: boolean
}): Prisma.InputJsonValue {
  return {
    id: member.id,
    personId: member.personId,
    branchId: member.branchId,
    role: member.role,
    startDate: member.startDate.toISOString(),
    endDate: member.endDate ? member.endDate.toISOString() : null,
    isActive: member.isActive,
  }
}

export async function userRoutes(app: FastifyInstance) {
  const adminGuard = app.authorize(...adminRoles)

  // ── GET /lookups ───────────────────────────────────────────────
  app.get('/lookups', { preHandler: [adminGuard] }, async (request) => {
    const query = lookupsQuerySchema.parse(request.query)
    const canManageAllBranches = isSuperAdmin(request.user.role)
    const activeBranchId = resolveBranchScope(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const [branches, peopleRaw] = await Promise.all([
      prisma.branch.findMany({
        where: canManageAllBranches ? {} : { id: request.user.branchId },
        select: {
          id: true,
          name: true,
          type: true,
          isActive: true,
        },
        orderBy: [{ name: 'asc' }],
      }),
      prisma.person.findMany({
        where: {
          branchId: activeBranchId,
          isActive: true,
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          category: true,
          branchId: true,
          user: {
            select: { id: true },
          },
        },
        orderBy: [{ fullName: 'asc' }],
      }),
    ])

    const people = peopleRaw.map((person) => ({
      id: person.id,
      fullName: person.fullName,
      email: person.email,
      phone: person.phone,
      category: person.category,
      branchId: person.branchId,
      hasUser: Boolean(person.user),
      linkedUserId: person.user?.id ?? null,
    }))

    return {
      branches,
      activeBranchId,
      canManageAllBranches,
      assignableRoles: canManageAllBranches ? allUserRoles : branchAdminAssignableRoles,
      people,
    }
  })

  // ── BOARD MEMBERS (Diretoria) ──────────────────────────────────

  app.get('/board-members', { preHandler: [adminGuard] }, async (request) => {
    const query = listBoardMembersQuerySchema.parse(request.query)
    const canManageAllBranches = isSuperAdmin(request.user.role)

    if (!canManageAllBranches && query.branchId && query.branchId !== request.user.branchId) {
      throw new ForbiddenError('Voce nao tem permissao para visualizar a diretoria de outra filial')
    }

    const effectiveBranchId = canManageAllBranches
      ? query.branchId && query.branchId !== 'all'
        ? query.branchId
        : undefined
      : request.user.branchId

    const items = await prisma.boardMember.findMany({
      where: {
        AND: [
          effectiveBranchId ? { branchId: effectiveBranchId } : {},
          query.role && query.role !== 'all' ? { role: query.role } : {},
          query.isActive !== undefined ? { isActive: query.isActive } : {},
          query.search
            ? {
                OR: [
                  { person: { fullName: { contains: query.search, mode: 'insensitive' } } },
                  { person: { email: { contains: query.search, mode: 'insensitive' } } },
                  { branch: { name: { contains: query.search, mode: 'insensitive' } } },
                ],
              }
            : {},
        ],
      },
      select: boardMemberSelect,
      orderBy: [{ isActive: 'desc' }, { startDate: 'desc' }, { createdAt: 'desc' }],
    })

    return { items }
  })

  app.post('/board-members', { preHandler: [adminGuard] }, async (request, reply) => {
    const payload = createBoardMemberBodySchema.parse(request.body)
    const targetBranchId = resolveBranchScope(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )

    if (payload.endDate && payload.endDate < payload.startDate) {
      throw new AppError(
        'A data de termino do mandato deve ser igual ou posterior a data de inicio',
        400,
        'INVALID_MANDATE_PERIOD',
      )
    }

    await ensureBranchExists(targetBranchId, true)
    await ensurePersonForBoard(payload.personId, targetBranchId)

    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.boardMember.create({
        data: {
          personId: payload.personId,
          branchId: targetBranchId,
          role: payload.role,
          startDate: payload.startDate,
          endDate: payload.endDate ?? null,
          isActive: payload.isActive ?? true,
        },
        select: boardMemberSelect,
      })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'CREATE',
          resource: 'board_members',
          resourceId: record.id,
          newData: toAuditBoardSnapshot(record),
          ipAddress: request.ip,
        },
      })

      return record
    })

    return reply.status(201).send({ item: created })
  })

  app.patch('/board-members/:id', { preHandler: [adminGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = updateBoardMemberBodySchema.parse(request.body)

    const existing = await prisma.boardMember.findUnique({
      where: { id: params.id },
      select: boardMemberSelect,
    })

    if (!existing) {
      throw new NotFoundError('Membro da diretoria')
    }

    ensureBranchAccess(request.user.role, request.user.branchId, existing.branchId)

    const nextBranchId = resolveBranchScope(
      request.user.role,
      request.user.branchId,
      payload.branchId ?? existing.branchId,
    )
    const nextPersonId = payload.personId ?? existing.personId
    const nextStartDate = payload.startDate ?? existing.startDate
    const nextEndDate = payload.endDate === undefined ? existing.endDate : payload.endDate

    if (nextEndDate && nextEndDate < nextStartDate) {
      throw new AppError(
        'A data de termino do mandato deve ser igual ou posterior a data de inicio',
        400,
        'INVALID_MANDATE_PERIOD',
      )
    }

    if (nextBranchId !== existing.branchId) {
      await ensureBranchExists(nextBranchId, true)
    }
    if (nextPersonId !== existing.personId || nextBranchId !== existing.branchId) {
      await ensurePersonForBoard(nextPersonId, nextBranchId)
    }

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.boardMember.update({
        where: { id: existing.id },
        data: {
          personId: nextPersonId,
          branchId: nextBranchId,
          role: payload.role ?? existing.role,
          startDate: nextStartDate,
          endDate: nextEndDate,
          isActive: payload.isActive ?? existing.isActive,
        },
        select: boardMemberSelect,
      })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'UPDATE',
          resource: 'board_members',
          resourceId: record.id,
          oldData: toAuditBoardSnapshot(existing),
          newData: toAuditBoardSnapshot(record),
          ipAddress: request.ip,
        },
      })

      return record
    })

    return { item: updated }
  })

  app.delete('/board-members/:id', { preHandler: [adminGuard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)

    const existing = await prisma.boardMember.findUnique({
      where: { id: params.id },
      select: boardMemberSelect,
    })

    if (!existing) {
      throw new NotFoundError('Membro da diretoria')
    }

    ensureBranchAccess(request.user.role, request.user.branchId, existing.branchId)

    await prisma.$transaction(async (tx) => {
      await tx.boardMember.delete({ where: { id: existing.id } })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'DELETE',
          resource: 'board_members',
          resourceId: existing.id,
          oldData: toAuditBoardSnapshot(existing),
          ipAddress: request.ip,
        },
      })
    })

    return reply.status(204).send()
  })

  // ── AUDIT LOGS (Auditoria) ─────────────────────────────────────

  app.get('/audit-logs', { preHandler: [adminGuard] }, async (request) => {
    const query = listAuditLogsQuerySchema.parse(request.query)
    const canManageAllBranches = isSuperAdmin(request.user.role)

    if (!canManageAllBranches && query.branchId && query.branchId !== request.user.branchId) {
      throw new ForbiddenError('Voce nao tem permissao para visualizar auditoria de outra filial')
    }

    const effectiveBranchId = canManageAllBranches
      ? query.branchId && query.branchId !== 'all'
        ? query.branchId
        : undefined
      : request.user.branchId

    const items = await prisma.auditLog.findMany({
      where: {
        AND: [
          query.resource && query.resource !== 'all' ? { resource: query.resource } : {},
          query.action && query.action !== 'all'
            ? { action: { equals: query.action, mode: 'insensitive' } }
            : {},
          query.userId && query.userId !== 'all' ? { userId: query.userId } : {},
          effectiveBranchId ? { user: { branchId: effectiveBranchId } } : {},
        ],
      },
      select: {
        id: true,
        userId: true,
        action: true,
        resource: true,
        resourceId: true,
        oldData: true,
        newData: true,
        ipAddress: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            branchId: true,
            person: {
              select: {
                fullName: true,
              },
            },
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: query.limit,
    })

    return { items }
  })

  // ── USERS (Usuarios e Permissoes) ──────────────────────────────

  app.get('/', { preHandler: [adminGuard] }, async (request) => {
    const query = listUsersQuerySchema.parse(request.query)
    const canManageAllBranches = isSuperAdmin(request.user.role)

    if (!canManageAllBranches && query.branchId && query.branchId !== request.user.branchId) {
      throw new ForbiddenError('Voce nao tem permissao para visualizar usuarios de outra filial')
    }

    const effectiveBranchId = canManageAllBranches
      ? query.branchId && query.branchId !== 'all'
        ? query.branchId
        : undefined
      : request.user.branchId

    const items = await prisma.user.findMany({
      where: {
        AND: [
          effectiveBranchId ? { branchId: effectiveBranchId } : {},
          query.role && query.role !== 'all' ? { role: query.role } : {},
          query.isActive !== undefined ? { isActive: query.isActive } : {},
          query.search
            ? {
                OR: [
                  { email: { contains: query.search, mode: 'insensitive' } },
                  { person: { fullName: { contains: query.search, mode: 'insensitive' } } },
                  { branch: { name: { contains: query.search, mode: 'insensitive' } } },
                ],
              }
            : {},
        ],
      },
      select: userSafeSelect,
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    })

    return { items }
  })

  app.post('/', { preHandler: [adminGuard] }, async (request, reply) => {
    const payload = createUserBodySchema.parse(request.body)
    const canManageAllBranches = isSuperAdmin(request.user.role)

    if (!canManageAllBranches && payload.role === UserRole.SUPER_ADMIN) {
      throw new ForbiddenError('Administradores de filial nao podem criar Super Administradores')
    }

    const targetBranchId = resolveBranchScope(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )

    await ensureBranchExists(targetBranchId, true)

    const existingEmail = await prisma.user.findFirst({
      where: {
        email: { equals: payload.email, mode: 'insensitive' },
      },
      select: { id: true },
    })

    if (existingEmail) {
      throw new ConflictError('Ja existe um usuario cadastrado com este e-mail')
    }

    const personId = payload.personId ?? null
    if (personId) {
      await ensurePersonForUser(personId, targetBranchId)
    }

    const passwordHash = await bcrypt.hash(payload.password, 12)

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: payload.email,
          passwordHash,
          role: payload.role,
          branchId: targetBranchId,
          personId,
          isActive: payload.isActive ?? true,
        },
        select: userSafeSelect,
      })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'CREATE',
          resource: 'users',
          resourceId: user.id,
          newData: toAuditUserSnapshot(user),
          ipAddress: request.ip,
        },
      })

      return user
    })

    return reply.status(201).send({ item: created })
  })

  app.patch('/:id', { preHandler: [adminGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = updateUserBodySchema.parse(request.body)
    const canManageAllBranches = isSuperAdmin(request.user.role)

    const existing = await prisma.user.findUnique({
      where: { id: params.id },
      select: userSafeSelect,
    })

    if (!existing) {
      throw new NotFoundError('Usuario')
    }

    if (!canManageAllBranches) {
      ensureBranchAccess(request.user.role, request.user.branchId, existing.branchId)

      if (existing.role === UserRole.SUPER_ADMIN) {
        throw new ForbiddenError('Voce nao tem permissao para alterar um Super Administrador')
      }

      if (payload.role === UserRole.SUPER_ADMIN) {
        throw new ForbiddenError(
          'Administradores de filial nao podem promover usuarios a Super Administrador',
        )
      }

      if (payload.branchId && payload.branchId !== request.user.branchId) {
        throw new ForbiddenError('Voce nao tem permissao para transferir usuarios para outra filial')
      }
    }

    if (existing.id === request.user.sub && payload.isActive === false) {
      throw new ConflictError('Voce nao pode desativar o seu proprio usuario')
    }

    const nextBranchId = payload.branchId ?? existing.branchId
    const nextEmail = payload.email ?? existing.email
    const nextRole = payload.role ?? existing.role
    const nextIsActive = payload.isActive ?? existing.isActive
    const nextPersonId =
      payload.personId === undefined
        ? existing.personId
        : payload.personId

    if (nextBranchId !== existing.branchId) {
      await ensureBranchExists(nextBranchId, true)
    }

    if (nextEmail.toLowerCase() !== existing.email.toLowerCase()) {
      const emailConflict = await prisma.user.findFirst({
        where: {
          email: { equals: nextEmail, mode: 'insensitive' },
          NOT: { id: existing.id },
        },
        select: { id: true },
      })

      if (emailConflict) {
        throw new ConflictError('Ja existe um usuario cadastrado com este e-mail')
      }
    }

    if (nextPersonId) {
      await ensurePersonForUser(nextPersonId, nextBranchId, existing.id)
    }

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: existing.id },
        data: {
          email: nextEmail,
          role: nextRole,
          branchId: nextBranchId,
          personId: nextPersonId,
          isActive: nextIsActive,
        },
        select: userSafeSelect,
      })

      if (payload.isActive === false) {
        await tx.refreshToken.deleteMany({ where: { userId: existing.id } })
      }

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'UPDATE',
          resource: 'users',
          resourceId: user.id,
          oldData: toAuditUserSnapshot(existing),
          newData: toAuditUserSnapshot(user),
          ipAddress: request.ip,
        },
      })

      return user
    })

    return { item: updated }
  })

  app.post('/:id/reset-password', { preHandler: [adminGuard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = resetPasswordBodySchema.parse(request.body)
    const nextPassword = payload.password ?? payload.newPassword!
    const canManageAllBranches = isSuperAdmin(request.user.role)

    const existing = await prisma.user.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        email: true,
        role: true,
        branchId: true,
      },
    })

    if (!existing) {
      throw new NotFoundError('Usuario')
    }

    if (!canManageAllBranches) {
      ensureBranchAccess(request.user.role, request.user.branchId, existing.branchId)

      if (existing.role === UserRole.SUPER_ADMIN) {
        throw new ForbiddenError(
          'Voce nao tem permissao para redefinir a senha de um Super Administrador',
        )
      }
    }

    const passwordHash = await bcrypt.hash(nextPassword, 12)

    await prisma.$transaction([
      prisma.user.update({
        where: { id: existing.id },
        data: { passwordHash },
      }),
      prisma.refreshToken.deleteMany({
        where: { userId: existing.id },
      }),
      prisma.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'UPDATE',
          resource: 'users',
          resourceId: existing.id,
          newData: {
            email: existing.email,
            passwordReset: true,
          },
          ipAddress: request.ip,
        },
      }),
    ])

    return {
      message: 'Senha redefinida com sucesso e sessoes anteriores revogadas',
    }
  })
}
