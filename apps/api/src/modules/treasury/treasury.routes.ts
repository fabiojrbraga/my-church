import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  ExpenseReportGroup,
  Prisma,
  prisma,
  ReconciliationEntryStatus,
  TransactionType,
  UserRole,
} from '@my-church/database'
import { env, parseOfxIgnoredDescriptions } from '../../config/env.js'
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js'
import {
  getReconciliationAiStatus,
  suggestReconciliationRows,
} from './reconciliation-ai.service.js'
import { treasuryOperationsRoutes } from './treasury-operations.routes.js'

const treasuryRoles = [
  UserRole.SUPER_ADMIN,
  UserRole.BOARD_MEMBER,
  UserRole.TREASURER,
  UserRole.BRANCH_ADMIN,
] as const

const allBranchRoles = [UserRole.SUPER_ADMIN, UserRole.BOARD_MEMBER] as const
const dateRegex = /^\d{4}-\d{2}-\d{2}$/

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

const isoDateSchema = z
  .string()
  .trim()
  .refine((value) => {
    if (!dateRegex.test(value)) return false
    const parsed = new Date(`${value}T12:00:00.000Z`)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  }, 'Data deve estar no formato YYYY-MM-DD')

const parseIsoDateUtc = (isoDate: string) => new Date(`${isoDate}T12:00:00.000Z`)

function canManageAllBranches(role: UserRole) {
  return allBranchRoles.includes(role as (typeof allBranchRoles)[number])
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

// ── Schemas: Contas & Categorias ─────────────────────────────

const accountBodySchema = z.object({
  branchId: optionalStringSchema,
  name: z.string().trim().min(2, 'Informe o nome da conta').max(120),
  bank: nullableStringSchema(80),
  agency: nullableStringSchema(30),
  accountNumber: nullableStringSchema(40),
  initialBalance: z.coerce.number().min(-999999999).max(999999999).default(0),
  isActive: z.boolean().default(true),
})

const accountStatusSchema = z.object({
  isActive: z.boolean(),
})

const categoryBodySchema = z.object({
  branchId: optionalStringSchema,
  name: z.string().trim().min(2, 'Informe o nome da categoria').max(120),
  type: z.nativeEnum(TransactionType),
  expenseGroup: z.nativeEnum(ExpenseReportGroup).default(ExpenseReportGroup.EVENTUAL),
  showInOfficialReport: z.boolean().default(true),
  isAnalyticalInReport: z.boolean().default(false),
  parentId: nullableStringSchema(64),
})

// ── Schemas: Conciliação ─────────────────────────────────────

const entriesQuerySchema = z.object({
  branchId: optionalStringSchema,
  accountId: z.string().trim().min(1, 'Selecione a conta bancaria'),
  dateFrom: isoDateSchema.optional(),
  dateTo: isoDateSchema.optional(),
  includeCommitted: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  search: optionalStringSchema,
})

const entryRowInputSchema = z.object({
  id: nullableStringSchema(64),
  branchId: optionalStringSchema,
  accountId: z.string().trim().min(1, 'Selecione a conta bancaria'),
  date: isoDateSchema,
  description: z.string().trim().min(1, 'Informe a descricao').max(150),
  amount: z.coerce
    .number()
    .positive('O valor deve ser maior que zero')
    .max(99999999.99, 'Valor excede o limite'),
  categoryId: z.string().trim().min(1, 'Selecione a categoria/operacao'),
  personId: nullableStringSchema(64),
  ministryId: nullableStringSchema(64),
  notes: nullableStringSchema(500),
  statementDescription: nullableStringSchema(300),
  statementDirection: z.preprocess(
    emptyToNull,
    z.nativeEnum(TransactionType).nullable().optional(),
  ),
  statementFitId: nullableStringSchema(140),
  splitGroupId: nullableStringSchema(64),
  originalFitId: nullableStringSchema(120),
  originalAmount: z.preprocess((v) => {
    if (v === '' || v === null || v === undefined) return null
    return Number(v)
  }, z.number().positive().max(99999999.99).nullable().optional()),
  splitVersion: z.coerce.number().int().min(0).default(0),
})

const saveRowPayloadSchema = z.object({
  row: entryRowInputSchema,
})

const saveSplitPayloadSchema = z.object({
  branchId: optionalStringSchema,
  accountId: z.string().trim().min(1, 'Selecione a conta bancaria'),
  rows: z
    .array(entryRowInputSchema)
    .min(2, 'O rateio deve conter entre 2 e 100 parcelas')
    .max(100, 'O rateio deve conter entre 2 e 100 parcelas'),
})

const deleteSplitPayloadSchema = z.object({
  branchId: optionalStringSchema,
  accountId: z.string().trim().min(1),
  splitGroupId: z.string().trim().min(1).max(64),
  ids: z.array(z.string().trim().min(1)).min(2),
  splitVersion: z.coerce.number().int().min(1),
})

const deleteEntriesPayloadSchema = z.object({
  branchId: optionalStringSchema,
  accountId: z.string().trim().min(1),
  selectedIds: z.array(z.string().trim().min(1)).min(1, 'Selecione ao menos uma linha'),
})

const commitEntriesPayloadSchema = z.object({
  branchId: optionalStringSchema,
  accountId: z.string().trim().min(1, 'Selecione a conta bancaria'),
  selectedIds: z.array(z.string().trim().min(1)).min(1, 'Selecione ao menos um registro'),
})

const entrySelect = {
  id: true,
  branchId: true,
  accountId: true,
  importFileId: true,
  personId: true,
  categoryId: true,
  ministryId: true,
  description: true,
  amount: true,
  date: true,
  notes: true,
  statementDescription: true,
  statementDirection: true,
  statementFitId: true,
  splitGroupId: true,
  originalFitId: true,
  originalAmount: true,
  splitVersion: true,
  status: true,
  committedAt: true,
  committedById: true,
  committedTransactionId: true,
  createdAt: true,
  updatedAt: true,
  person: { select: { id: true, fullName: true } },
  category: { select: { id: true, name: true, type: true } },
  ministry: { select: { id: true, name: true } },
} satisfies Prisma.ReconciliationEntrySelect

type EntryRecord = Prisma.ReconciliationEntryGetPayload<{ select: typeof entrySelect }>

function serializeEntry(entry: EntryRecord) {
  return {
    id: entry.id,
    branchId: entry.branchId,
    accountId: entry.accountId,
    importFileId: entry.importFileId,
    personId: entry.personId,
    categoryId: entry.categoryId,
    ministryId: entry.ministryId,
    description: entry.description,
    amount: Number(entry.amount),
    date: entry.date.toISOString().slice(0, 10),
    notes: entry.notes,
    statementDescription: entry.statementDescription,
    statementDirection: entry.statementDirection,
    statementFitId: entry.statementFitId,
    splitGroupId: entry.splitGroupId,
    originalFitId: entry.originalFitId,
    originalAmount: entry.originalAmount !== null ? Number(entry.originalAmount) : null,
    splitVersion: entry.splitVersion,
    status: entry.status,
    committedAt: entry.committedAt,
    committedById: entry.committedById,
    committedTransactionId: entry.committedTransactionId,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    person: entry.person,
    category: entry.category,
    ministry: entry.ministry,
  }
}

async function validateEntryReferences(
  branchId: string,
  accountId: string,
  rows: Array<z.infer<typeof entryRowInputSchema>>,
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  const account = await db.financialAccount.findFirst({
    where: { id: accountId, branchId, isActive: true },
    select: { id: true },
  })
  if (!account) {
    throw new AppError('Conta bancaria nao encontrada ou inativa nesta filial.', 400)
  }

  const categoryIds = [...new Set(rows.map((r) => r.categoryId))]
  const personIds = [...new Set(rows.map((r) => r.personId).filter(Boolean) as string[])]
  const ministryIds = [...new Set(rows.map((r) => r.ministryId).filter(Boolean) as string[])]

  const [categories, people, ministries] = await Promise.all([
    db.transactionCategory.findMany({
      where: { id: { in: categoryIds }, branchId },
      select: { id: true, type: true, name: true },
    }),
    personIds.length > 0
      ? db.person.findMany({
          where: { id: { in: personIds }, branchId, isActive: true },
          select: { id: true },
        })
      : Promise.resolve([]),
    ministryIds.length > 0
      ? db.ministry.findMany({
          where: { id: { in: ministryIds }, branchId, isActive: true },
          select: { id: true },
        })
      : Promise.resolve([]),
  ])

  const categoryMap = new Map(categories.map((c) => [c.id, c]))
  const personSet = new Set(people.map((p) => p.id))
  const ministrySet = new Set(ministries.map((m) => m.id))

  rows.forEach((row, index) => {
    const lineLabel = rows.length > 1 ? `Parcela ${index + 1}: ` : ''
    const category = categoryMap.get(row.categoryId)
    if (!category) {
      throw new AppError(`${lineLabel}Categoria invalida para esta filial.`, 400)
    }

    if (row.personId && !personSet.has(row.personId)) {
      throw new AppError(`${lineLabel}Membro/pessoa invalido(a) para esta filial.`, 400)
    }

    if (row.ministryId && !ministrySet.has(row.ministryId)) {
      throw new AppError(`${lineLabel}Ministerio invalido ou inativo nesta filial.`, 400)
    }

    const direction = row.statementDirection ?? category.type
    if (direction === TransactionType.EXPENSE && !row.ministryId) {
      throw new AppError(
        `${lineLabel}Ministerio obrigatorio para lancamentos de debito/saida.`,
        400,
        'MINISTRY_REQUIRED_FOR_EXPENSE',
      )
    }
  })

  return categoryMap
}

export async function treasuryRoutes(app: FastifyInstance) {
  const guard = app.authorize(...treasuryRoles)

  // ── LOOKUPS UNIFICADOS ───────────────────────────────────────

  app.get('/lookups', { preHandler: [guard] }, async (request) => {
    const query = z.object({ branchId: optionalStringSchema }).parse(request.query)
    const canManageAll = canManageAllBranches(request.user.role)
    const targetBranchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const [branches, accounts, categories, members, ministries] = await Promise.all([
      prisma.branch.findMany({
        where: canManageAll ? {} : { id: request.user.branchId },
        select: { id: true, name: true, type: true, isActive: true },
        orderBy: [{ name: 'asc' }],
      }),
      prisma.financialAccount.findMany({
        where: { branchId: targetBranchId, isActive: true },
        select: { id: true, branchId: true, name: true, bank: true, agency: true, accountNumber: true },
        orderBy: [{ name: 'asc' }],
      }),
      prisma.transactionCategory.findMany({
        where: { branchId: targetBranchId },
        select: {
          id: true,
          branchId: true,
          name: true,
          type: true,
          expenseGroup: true,
          showInOfficialReport: true,
          isAnalyticalInReport: true,
          parentId: true,
        },
        orderBy: [{ type: 'asc' }, { name: 'asc' }],
      }),
      prisma.person.findMany({
        where: { branchId: targetBranchId, isActive: true },
        select: { id: true, fullName: true, category: true },
        orderBy: [{ fullName: 'asc' }],
      }),
      prisma.ministry.findMany({
        where: { branchId: targetBranchId, isActive: true },
        select: { id: true, code: true, name: true },
        orderBy: [{ name: 'asc' }],
      }),
    ])

    return {
      branches,
      accounts,
      categories,
      members,
      ministries,
      config: {
        ofxDescriptionsToIgnore: parseOfxIgnoredDescriptions(env.DESC_TO_IGNORE_IN_OFX),
        ai: getReconciliationAiStatus(),
      },
      canManageAllBranches: canManageAll,
      currentBranchId: request.user.branchId,
      activeBranchId: targetBranchId,
    }
  })

  // ── CONTAS BANCÁRIAS ─────────────────────────────────────────

  app.get('/accounts', { preHandler: [guard] }, async (request) => {
    const query = z
      .object({
        branchId: optionalStringSchema,
        status: z.enum(['all', 'active', 'inactive']).default('all'),
      })
      .parse(request.query)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const accounts = await prisma.financialAccount.findMany({
      where: {
        branchId,
        ...(query.status === 'active'
          ? { isActive: true }
          : query.status === 'inactive'
            ? { isActive: false }
            : {}),
      },
      include: {
        branch: { select: { id: true, name: true } },
        _count: {
          select: {
            transactions: true,
            reconciliations: true,
            reconciliationEntries: true,
            reconciliationFiles: true,
          },
        },
      },
      orderBy: [{ name: 'asc' }],
    })

    return {
      items: accounts.map((acc) => {
        const totalLinks =
          acc._count.transactions +
          acc._count.reconciliations +
          acc._count.reconciliationEntries +
          acc._count.reconciliationFiles

        return {
          ...acc,
          initialBalance: Number(acc.initialBalance),
          counts: { ...acc._count, total: totalLinks },
          canDelete: totalLinks === 0,
        }
      }),
    }
  })

  app.post('/accounts', { preHandler: [guard] }, async (request, reply) => {
    const payload = accountBodySchema.parse(request.body)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )
    await ensureBranchIsActive(branchId)

    const created = await prisma.financialAccount.create({
      data: {
        branchId,
        name: payload.name,
        bank: payload.bank ?? null,
        agency: payload.agency ?? null,
        accountNumber: payload.accountNumber ?? null,
        initialBalance: payload.initialBalance,
        isActive: payload.isActive,
      },
    })

    return reply.status(201).send({
      item: { ...created, initialBalance: Number(created.initialBalance) },
    })
  })

  app.put('/accounts/:id', { preHandler: [guard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = accountBodySchema.parse(request.body)

    const existing = await prisma.financialAccount.findUnique({
      where: { id: params.id },
      select: { id: true, branchId: true },
    })
    if (!existing) throw new NotFoundError('Conta bancaria')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const updated = await prisma.financialAccount.update({
      where: { id: params.id },
      data: {
        name: payload.name,
        bank: payload.bank ?? null,
        agency: payload.agency ?? null,
        accountNumber: payload.accountNumber ?? null,
        initialBalance: payload.initialBalance,
        isActive: payload.isActive,
      },
    })

    return { item: { ...updated, initialBalance: Number(updated.initialBalance) } }
  })

  app.patch('/accounts/:id/status', { preHandler: [guard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = accountStatusSchema.parse(request.body)

    const existing = await prisma.financialAccount.findUnique({
      where: { id: params.id },
      select: { id: true, branchId: true },
    })
    if (!existing) throw new NotFoundError('Conta bancaria')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const updated = await prisma.financialAccount.update({
      where: { id: params.id },
      data: { isActive: payload.isActive },
    })

    return { item: { ...updated, initialBalance: Number(updated.initialBalance) } }
  })

  app.delete('/accounts/:id', { preHandler: [guard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const existing = await prisma.financialAccount.findUnique({
      where: { id: params.id },
      include: {
        _count: {
          select: {
            transactions: true,
            reconciliations: true,
            reconciliationEntries: true,
            reconciliationFiles: true,
          },
        },
      },
    })
    if (!existing) throw new NotFoundError('Conta bancaria')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const totalLinks =
      existing._count.transactions +
      existing._count.reconciliations +
      existing._count.reconciliationEntries +
      existing._count.reconciliationFiles

    if (totalLinks > 0) {
      throw new ConflictError('A conta possui lancamentos vinculados e nao pode ser excluida.')
    }

    await prisma.financialAccount.delete({ where: { id: params.id } })
    return reply.status(204).send()
  })

  // ── CATEGORIAS / PLANO DE CONTAS ─────────────────────────────

  app.get('/categories', { preHandler: [guard] }, async (request) => {
    const query = z
      .object({
        branchId: optionalStringSchema,
        type: z.union([z.literal('all'), z.nativeEnum(TransactionType)]).default('all'),
      })
      .parse(request.query)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const categories = await prisma.transactionCategory.findMany({
      where: {
        branchId,
        ...(query.type !== 'all' ? { type: query.type } : {}),
      },
      include: {
        _count: {
          select: {
            transactions: true,
            reconciliationEntries: true,
            children: true,
          },
        },
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    })

    return {
      items: categories.map((cat) => {
        const totalLinks =
          cat._count.transactions + cat._count.reconciliationEntries + cat._count.children
        return {
          ...cat,
          counts: { ...cat._count, total: totalLinks },
          canDelete: totalLinks === 0,
        }
      }),
    }
  })

  app.post('/categories', { preHandler: [guard] }, async (request, reply) => {
    const payload = categoryBodySchema.parse(request.body)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )
    await ensureBranchIsActive(branchId)

    const duplicate = await prisma.transactionCategory.findFirst({
      where: {
        branchId,
        type: payload.type,
        name: { equals: payload.name, mode: 'insensitive' },
      },
      select: { id: true },
    })
    if (duplicate) {
      throw new ConflictError('Ja existe uma categoria com este nome para este tipo.')
    }

    const created = await prisma.transactionCategory.create({
      data: {
        branchId,
        name: payload.name,
        type: payload.type,
        expenseGroup:
          payload.type === TransactionType.EXPENSE
            ? payload.expenseGroup
            : ExpenseReportGroup.EVENTUAL,
        showInOfficialReport: payload.showInOfficialReport,
        isAnalyticalInReport:
          payload.type === TransactionType.INCOME ? payload.isAnalyticalInReport : false,
        parentId: payload.parentId ?? null,
      },
    })

    return reply.status(201).send({ item: created })
  })

  app.put('/categories/:id', { preHandler: [guard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = categoryBodySchema.parse(request.body)

    const existing = await prisma.transactionCategory.findUnique({
      where: { id: params.id },
      select: { id: true, branchId: true },
    })
    if (!existing) throw new NotFoundError('Categoria')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const duplicate = await prisma.transactionCategory.findFirst({
      where: {
        branchId: existing.branchId,
        type: payload.type,
        name: { equals: payload.name, mode: 'insensitive' },
        NOT: { id: params.id },
      },
      select: { id: true },
    })
    if (duplicate) {
      throw new ConflictError('Ja existe uma categoria com este nome para este tipo.')
    }

    const updated = await prisma.transactionCategory.update({
      where: { id: params.id },
      data: {
        name: payload.name,
        type: payload.type,
        expenseGroup:
          payload.type === TransactionType.EXPENSE
            ? payload.expenseGroup
            : ExpenseReportGroup.EVENTUAL,
        showInOfficialReport: payload.showInOfficialReport,
        isAnalyticalInReport:
          payload.type === TransactionType.INCOME ? payload.isAnalyticalInReport : false,
        parentId: payload.parentId ?? null,
      },
    })

    return { item: updated }
  })

  app.delete('/categories/:id', { preHandler: [guard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const existing = await prisma.transactionCategory.findUnique({
      where: { id: params.id },
      include: {
        _count: {
          select: {
            transactions: true,
            reconciliationEntries: true,
            children: true,
          },
        },
      },
    })
    if (!existing) throw new NotFoundError('Categoria')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const totalLinks =
      existing._count.transactions +
      existing._count.reconciliationEntries +
      existing._count.children

    if (totalLinks > 0) {
      throw new ConflictError('Esta categoria possui lancamentos vinculados e nao pode ser excluida.')
    }

    await prisma.transactionCategory.delete({ where: { id: params.id } })
    return reply.status(204).send()
  })

  // ── CONCILIAÇÃO BANCÁRIA ─────────────────────────────────────

  app.get('/reconciliation/entries', { preHandler: [guard] }, async (request) => {
    const query = entriesQuerySchema.parse(request.query)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const account = await prisma.financialAccount.findFirst({
      where: { id: query.accountId, branchId },
      select: { id: true },
    })
    if (!account) throw new NotFoundError('Conta bancaria')

    const entries = await prisma.reconciliationEntry.findMany({
      where: {
        branchId,
        accountId: query.accountId,
        ...(query.includeCommitted
          ? {}
          : { status: { not: ReconciliationEntryStatus.COMMITTED } }),
        ...(query.dateFrom || query.dateTo
          ? {
              date: {
                ...(query.dateFrom ? { gte: new Date(`${query.dateFrom}T00:00:00.000Z`) } : {}),
                ...(query.dateTo ? { lte: new Date(`${query.dateTo}T23:59:59.999Z`) } : {}),
              },
            }
          : {}),
        ...(query.search
          ? {
              OR: [
                { description: { contains: query.search, mode: 'insensitive' } },
                { statementDescription: { contains: query.search, mode: 'insensitive' } },
                { statementFitId: { contains: query.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: entrySelect,
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    })

    let incomeTotal = 0
    let expenseTotal = 0
    let draftCount = 0
    let readyCount = 0
    let committedCount = 0

    for (const entry of entries) {
      if (entry.status === ReconciliationEntryStatus.DRAFT) draftCount++
      else if (entry.status === ReconciliationEntryStatus.READY) readyCount++
      else if (entry.status === ReconciliationEntryStatus.COMMITTED) committedCount++

      const direction = entry.statementDirection ?? entry.category?.type
      const amount = Number(entry.amount)
      if (direction === TransactionType.EXPENSE) expenseTotal += amount
      else incomeTotal += amount
    }

    return {
      items: entries.map(serializeEntry),
      summary: {
        total: entries.length,
        draftCount,
        readyCount,
        committedCount,
        incomeTotal: Number(incomeTotal.toFixed(2)),
        expenseTotal: Number(expenseTotal.toFixed(2)),
        netTotal: Number((incomeTotal - expenseTotal).toFixed(2)),
      },
    }
  })

  app.put('/reconciliation/entries/row', { preHandler: [guard] }, async (request) => {
    const { row } = saveRowPayloadSchema.parse(request.body)
    const branchId = resolveTargetBranchId(request.user.role, request.user.branchId, row.branchId)

    if (row.splitGroupId) {
      throw new AppError('Salve todas as parcelas do rateio em conjunto.', 400, 'SPLIT_ROW_LOCKED')
    }

    if (row.id) {
      const existing = await prisma.reconciliationEntry.findFirst({
        where: { id: row.id, branchId },
        select: { id: true, status: true, splitGroupId: true },
      })

      if (!existing) throw new NotFoundError('Lancamento da conciliacao')
      if (existing.status === ReconciliationEntryStatus.COMMITTED) {
        throw new ConflictError('Lancamentos ja efetivados nao podem ser alterados.')
      }
      if (existing.splitGroupId) {
        throw new AppError('Salve todas as parcelas do rateio em conjunto.', 400, 'SPLIT_ROW_LOCKED')
      }
    }

    if (row.statementFitId) {
      const duplicateFitId = await prisma.reconciliationEntry.findFirst({
        where: {
          branchId,
          accountId: row.accountId,
          OR: [{ statementFitId: row.statementFitId }, { originalFitId: row.statementFitId }],
          ...(row.id ? { NOT: { id: row.id } } : {}),
        },
        select: { id: true, statementFitId: true },
      })

      if (duplicateFitId) {
        throw new ConflictError(
          `Ja existe uma transacao OFX importada com o FITID ${row.statementFitId} nesta conta.`,
        )
      }
    }

    await validateEntryReferences(branchId, row.accountId, [row])

    const data = {
      branchId,
      accountId: row.accountId,
      personId: row.personId ?? null,
      categoryId: row.categoryId,
      ministryId: row.ministryId ?? null,
      description: row.description,
      amount: row.amount,
      date: parseIsoDateUtc(row.date),
      notes: row.notes ?? null,
      statementDescription: row.statementDescription ?? null,
      statementDirection: row.statementDirection ?? null,
      statementFitId: row.statementFitId ?? null,
      splitGroupId: null,
      originalFitId: row.originalFitId ?? row.statementFitId ?? null,
      originalAmount: row.originalAmount ?? null,
      splitVersion: row.splitVersion ?? 0,
      status: ReconciliationEntryStatus.READY,
      createdById: request.user.sub,
    }

    const saved = row.id
      ? await prisma.reconciliationEntry.update({
          where: { id: row.id },
          data,
          select: entrySelect,
        })
      : await prisma.reconciliationEntry.create({
          data,
          select: entrySelect,
        })

    return { item: serializeEntry(saved), created: !row.id }
  })

  app.put('/reconciliation/entries/split', { preHandler: [guard] }, async (request) => {
    const payload = saveSplitPayloadSchema.parse(request.body)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )

    const { rows } = payload
    const splitGroupId = rows[0].splitGroupId?.trim() || ''
    const originalFitId = rows[0].originalFitId ?? null
    const expectedTotalCents = Math.round(Number(rows[0].originalAmount ?? 0) * 100)
    const expectedVersion = rows[0].splitVersion ?? 0

    if (!splitGroupId || !Number.isSafeInteger(expectedTotalCents) || expectedTotalCents <= 0) {
      throw new AppError('Dados de origem do rateio inconsistentes.', 400, 'INVALID_SPLIT')
    }

    const hasInconsistentMeta = rows.some(
      (r) =>
        r.splitGroupId !== splitGroupId ||
        (r.originalFitId ?? null) !== originalFitId ||
        (r.splitVersion ?? 0) !== expectedVersion ||
        Math.round(Number(r.originalAmount ?? 0) * 100) !== expectedTotalCents,
    )

    if (hasInconsistentMeta) {
      throw new AppError('Dados de origem do rateio inconsistentes.', 400, 'INVALID_SPLIT')
    }

    const parcelIds = rows.map((r) => r.id).filter(Boolean) as string[]
    if (new Set(parcelIds).size !== parcelIds.length) {
      throw new AppError('Parcelas com IDs repetidos.', 400, 'INVALID_SPLIT')
    }

    const invalidFitIdParcel = rows.some(
      (r, idx) => r.statementFitId !== `${originalFitId || splitGroupId}_${idx + 1}`,
    )
    if (invalidFitIdParcel) {
      throw new AppError('Identificadores das parcelas invalidos.', 400, 'INVALID_SPLIT')
    }

    const parcelSumCents = rows.reduce((acc, r) => acc + Math.round(r.amount * 100), 0)
    if (parcelSumCents !== expectedTotalCents) {
      throw new AppError(
        `A soma das parcelas (${(parcelSumCents / 100).toFixed(2)}) deve ser igual ao valor original (${(expectedTotalCents / 100).toFixed(2)}).`,
        400,
        'SPLIT_SUM_MISMATCH',
      )
    }

    const savedRows = await prisma.$transaction(async (tx) => {
      await validateEntryReferences(branchId, payload.accountId, rows, tx)

      const existing = await tx.reconciliationEntry.findMany({
        where: {
          branchId,
          accountId: payload.accountId,
          OR: [
            { splitGroupId },
            ...(parcelIds.length > 0 ? [{ id: { in: parcelIds } }] : []),
          ],
        },
        select: {
          id: true,
          status: true,
          splitGroupId: true,
          originalFitId: true,
          statementFitId: true,
          originalAmount: true,
          amount: true,
          splitVersion: true,
        },
      })

      if (existing.some((e) => e.status === ReconciliationEntryStatus.COMMITTED)) {
        throw new ConflictError('O rateio possui parcela ja efetivada e nao pode ser alterado.')
      }

      if (
        existing.some((e) => !parcelIds.includes(e.id)) ||
        parcelIds.some((id) => !existing.some((e) => e.id === id))
      ) {
        throw new ConflictError('O rateio foi alterado por outra operacao. Recarregue a grade.')
      }

      for (const existingRow of existing) {
        const existingOriginal = existingRow.splitGroupId
          ? existingRow.originalFitId
          : existingRow.originalFitId || existingRow.statementFitId || null
        const existingAmountCents = Math.round(
          Number(existingRow.originalAmount ?? existingRow.amount) * 100,
        )

        if (
          (existingRow.splitGroupId && existingRow.splitGroupId !== splitGroupId) ||
          existingRow.splitVersion !== expectedVersion ||
          existingOriginal !== originalFitId ||
          existingAmountCents !== expectedTotalCents
        ) {
          throw new ConflictError('Os dados originais do movimento foram alterados. Recarregue a grade.')
        }
      }

      if (originalFitId) {
        const duplicates = await tx.reconciliationEntry.findFirst({
          where: {
            branchId,
            accountId: payload.accountId,
            OR: [{ originalFitId }, { statementFitId: originalFitId }],
            ...(parcelIds.length > 0 ? { NOT: { id: { in: parcelIds } } } : {}),
          },
          select: { id: true },
        })
        if (duplicates) {
          throw new ConflictError('Este movimento OFX ja foi importado nesta conta.')
        }
      }

      const results: EntryRecord[] = []
      for (const row of rows) {
        const data = {
          branchId,
          accountId: payload.accountId,
          personId: row.personId ?? null,
          categoryId: row.categoryId,
          ministryId: row.ministryId ?? null,
          description: row.description,
          amount: row.amount,
          date: parseIsoDateUtc(row.date),
          notes: row.notes ?? null,
          statementDescription: row.statementDescription ?? null,
          statementDirection: row.statementDirection ?? null,
          statementFitId: row.statementFitId ?? null,
          splitGroupId,
          originalFitId,
          originalAmount: expectedTotalCents / 100,
          splitVersion: expectedVersion + 1,
          status: ReconciliationEntryStatus.READY,
          createdById: request.user.sub,
        }

        const saved = row.id
          ? await tx.reconciliationEntry.update({
              where: { id: row.id },
              data,
              select: entrySelect,
            })
          : await tx.reconciliationEntry.create({
              data,
              select: entrySelect,
            })

        results.push(saved)
      }

      return results
    })

    return { items: savedRows.map(serializeEntry) }
  })

  app.delete('/reconciliation/entries/split', { preHandler: [guard] }, async (request) => {
    const payload = deleteSplitPayloadSchema.parse(request.body)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )

    const deletedCount = await prisma.$transaction(async (tx) => {
      const rows = await tx.reconciliationEntry.findMany({
        where: { branchId, accountId: payload.accountId, splitGroupId: payload.splitGroupId },
        select: { id: true, splitVersion: true, status: true },
      })

      if (rows.some((r) => r.status === ReconciliationEntryStatus.COMMITTED)) {
        throw new ConflictError('Nao e possivel excluir um rateio com parcelas ja efetivadas.')
      }

      if (
        rows.length !== payload.ids.length ||
        rows.some(
          (r) => !payload.ids.includes(r.id) || r.splitVersion !== payload.splitVersion,
        )
      ) {
        throw new ConflictError('O rateio foi alterado. Recarregue a grade antes de excluir.')
      }

      const deleted = await tx.reconciliationEntry.deleteMany({
        where: { branchId, accountId: payload.accountId, splitGroupId: payload.splitGroupId },
      })

      return deleted.count
    })

    return { total: deletedCount }
  })

  app.delete('/reconciliation/entries', { preHandler: [guard] }, async (request) => {
    const payload = deleteEntriesPayloadSchema.parse(request.body)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )
    const uniqueIds = [...new Set(payload.selectedIds)]

    const rows = await prisma.reconciliationEntry.findMany({
      where: { id: { in: uniqueIds }, branchId, accountId: payload.accountId },
      select: { id: true, status: true, splitGroupId: true },
    })

    if (rows.some((r) => r.status === ReconciliationEntryStatus.COMMITTED)) {
      throw new ConflictError('Lancamentos ja efetivados nao podem ser excluidos.')
    }

    if (rows.some((r) => r.splitGroupId)) {
      throw new AppError(
        'Parcelas de rateio devem ser excluidas pelo grupo completo do rateio.',
        400,
      )
    }

    const result = await prisma.reconciliationEntry.deleteMany({
      where: {
        id: { in: uniqueIds },
        branchId,
        accountId: payload.accountId,
        status: { not: ReconciliationEntryStatus.COMMITTED },
      },
    })

    return { total: result.count }
  })

  app.post('/reconciliation/commit', { preHandler: [guard] }, async (request) => {
    const payload = commitEntriesPayloadSchema.parse(request.body)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )
    const uniqueIds = [...new Set(payload.selectedIds)]

    const result = await prisma.$transaction(async (tx) => {
      const selectedRows = await tx.reconciliationEntry.findMany({
        where: {
          id: { in: uniqueIds },
          branchId,
          accountId: payload.accountId,
        },
        include: {
          category: { select: { id: true, type: true } },
        },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      })

      if (selectedRows.length !== uniqueIds.length) {
        throw new ConflictError(
          'Alguns registros selecionados nao existem mais na conciliacao. Recarregue a grade.',
        )
      }

      if (selectedRows.some((r) => r.status === ReconciliationEntryStatus.COMMITTED)) {
        throw new ConflictError('Existem registros ja efetivados na selecao.')
      }

      const splitGroupIds = [
        ...new Set(selectedRows.map((r) => r.splitGroupId).filter(Boolean) as string[]),
      ]
      if (splitGroupIds.length > 0) {
        const groupRows = await tx.reconciliationEntry.findMany({
          where: { branchId, accountId: payload.accountId, splitGroupId: { in: splitGroupIds } },
          select: { id: true, splitGroupId: true, amount: true, originalAmount: true },
        })

        const selectedSet = new Set(uniqueIds)
        const groupTotals = new Map<string, { sum: number; expected: number }>()

        for (const groupRow of groupRows) {
          if (!selectedSet.has(groupRow.id)) {
            throw new AppError(
              'Selecione todas as parcelas do rateio para efetivar os lancamentos.',
              400,
              'INCOMPLETE_SPLIT_COMMIT',
            )
          }
          const groupKey = groupRow.splitGroupId!
          const expectedCents = Math.round(Number(groupRow.originalAmount ?? 0) * 100)
          const current = groupTotals.get(groupKey) ?? { sum: 0, expected: expectedCents }
          if (current.expected !== expectedCents) {
            throw new AppError('Valores originais do rateio inconsistentes.', 400)
          }
          current.sum += Math.round(Number(groupRow.amount) * 100)
          groupTotals.set(groupKey, current)
        }

        for (const totals of groupTotals.values()) {
          if (totals.sum !== totals.expected) {
            throw new AppError('A soma das parcelas do rateio difere do valor original.', 400)
          }
        }
      }

      for (const entry of selectedRows) {
        if (!entry.categoryId || !entry.category) {
          throw new AppError(
            `O lancamento "${entry.description}" precisa de uma categoria antes de efetivar.`,
            400,
          )
        }
        const effectiveType = entry.statementDirection ?? entry.category.type
        if (effectiveType === TransactionType.EXPENSE && !entry.ministryId) {
          throw new AppError(
            `O lancamento de debito "${entry.description}" precisa de um ministerio vinculado.`,
            400,
          )
        }
      }

      const now = new Date()
      const transactionIds: string[] = []

      for (const entry of selectedRows) {
        const createdTx = await tx.transaction.create({
          data: {
            branchId: entry.branchId,
            accountId: entry.accountId,
            categoryId: entry.categoryId!,
            ministryId: entry.ministryId,
            type: entry.category!.type,
            amount: entry.amount,
            date: entry.date,
            description: entry.description,
            personId: entry.personId,
            isReconciled: true,
            notes: entry.notes ?? entry.statementDescription ?? null,
          },
          select: { id: true },
        })

        await tx.reconciliationEntry.update({
          where: { id: entry.id },
          data: {
            status: ReconciliationEntryStatus.COMMITTED,
            committedAt: now,
            committedById: request.user.sub,
            committedTransactionId: createdTx.id,
          },
        })

        transactionIds.push(createdTx.id)
      }

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'CREATE',
          resource: 'reconciliation_commit',
          resourceId: payload.accountId,
          newData: {
            branchId,
            accountId: payload.accountId,
            entryIds: uniqueIds,
            transactionIds,
          },
          ipAddress: request.ip,
        },
      })

      return { committedCount: transactionIds.length, transactionIds }
    })

    return result
  })

  // ── IA OPCIONAL ──────────────────────────────────────────────

  app.get('/reconciliation/ai/status', { preHandler: [guard] }, async () => {
    return getReconciliationAiStatus()
  })

  app.post('/reconciliation/ai/suggest', { preHandler: [guard] }, async (request) => {
    const rawBody = (request.body ?? {}) as { branchId?: string }
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      rawBody.branchId,
    )

    return suggestReconciliationRows({
      branchId,
      payload: request.body,
    })
  })

  await app.register(treasuryOperationsRoutes)
}
