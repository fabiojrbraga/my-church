import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  BoardRole,
  ExpenseReportGroup,
  Prisma,
  prisma,
  ReconciliationEntryStatus,
  RecurrencePeriod,
  TransactionType,
  UserRole,
} from '@my-church/database'
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js'

const treasuryRoles = [
  UserRole.SUPER_ADMIN,
  UserRole.BOARD_MEMBER,
  UserRole.TREASURER,
  UserRole.BRANCH_ADMIN,
] as const

const allBranchRoles = [UserRole.SUPER_ADMIN, UserRole.BOARD_MEMBER] as const
const dateRegex = /^\d{4}-\d{2}-\d{2}$/
const monthRefRegex = /^\d{4}-(0[1-9]|1[0-2])$/

const MONTH_SHORT_LABELS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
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

const optionalIsoDateSchema = z.preprocess(emptyToUndefined, isoDateSchema.optional())
const nullableIsoDateSchema = z.preprocess(emptyToNull, isoDateSchema.nullable().optional())

const monthRefSchema = z
  .string()
  .trim()
  .refine((value) => monthRefRegex.test(value), 'Mes de referencia deve estar no formato YYYY-MM')

const optionalMonthRefSchema = z.preprocess(emptyToUndefined, monthRefSchema.optional())

const parseIsoDateUtc = (isoDate: string) => new Date(`${isoDate}T12:00:00.000Z`)

function toIsoDate(date: Date) {
  return date.toISOString().slice(0, 10)
}

function getCurrentMonthRef() {
  const now = new Date()
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
}

function getCurrentIsoDate() {
  return new Date().toISOString().slice(0, 10)
}

function getMonthBounds(monthRef: string) {
  const [yearStr, monthStr] = monthRef.split('-')
  const year = Number(yearStr)
  const month = Number(monthStr)
  const start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0))
  const end = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999))
  return { start, end, year, month }
}

function shiftMonthRef(monthRef: string, offset: number) {
  const [yearStr, monthStr] = monthRef.split('-')
  const date = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1 + offset, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function formatMonthShortLabel(monthRef: string) {
  const [yearStr, monthStr] = monthRef.split('-')
  const monthIndex = Number(monthStr) - 1
  return `${MONTH_SHORT_LABELS[monthIndex] ?? monthStr}/${yearStr.slice(-2)}`
}

function roundCurrency(value: number) {
  return Number(value.toFixed(2))
}

function advanceDueDate(currentDate: Date, recurrence: RecurrencePeriod): Date {
  const year = currentDate.getUTCFullYear()
  const month = currentDate.getUTCMonth()
  const day = currentDate.getUTCDate()

  if (recurrence === RecurrencePeriod.DAILY) {
    return new Date(Date.UTC(year, month, day + 1, 12, 0, 0, 0))
  }
  if (recurrence === RecurrencePeriod.WEEKLY) {
    return new Date(Date.UTC(year, month, day + 7, 12, 0, 0, 0))
  }

  const addMonths =
    recurrence === RecurrencePeriod.MONTHLY
      ? 1
      : recurrence === RecurrencePeriod.QUARTERLY
        ? 3
        : 12

  const targetMonthDate = new Date(Date.UTC(year, month + addMonths, 1, 12, 0, 0, 0))
  const lastDayOfTargetMonth = new Date(
    Date.UTC(targetMonthDate.getUTCFullYear(), targetMonthDate.getUTCMonth() + 1, 0),
  ).getUTCDate()

  return new Date(
    Date.UTC(
      targetMonthDate.getUTCFullYear(),
      targetMonthDate.getUTCMonth(),
      Math.min(day, lastDayOfTargetMonth),
      12,
      0,
      0,
      0,
    ),
  )
}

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

// ── Schemas: Lançamentos ─────────────────────────────────────

const transactionsQuerySchema = z.object({
  branchId: optionalStringSchema,
  accountId: optionalStringSchema,
  categoryId: optionalStringSchema,
  ministryId: optionalStringSchema,
  type: z.preprocess(emptyToUndefined, z.nativeEnum(TransactionType).optional()),
  isReconciled: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  dateFrom: optionalIsoDateSchema,
  dateTo: optionalIsoDateSchema,
  search: optionalStringSchema,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
})

const createTransactionSchema = z.object({
  branchId: optionalStringSchema,
  accountId: z.string().trim().min(1, 'Selecione a conta bancaria'),
  categoryId: z.string().trim().min(1, 'Selecione a categoria'),
  type: z.nativeEnum(TransactionType).optional(),
  amount: z.coerce
    .number()
    .positive('O valor deve ser maior que zero')
    .max(99999999.99, 'Valor excede o limite'),
  date: isoDateSchema,
  description: z.string().trim().min(2, 'Informe a descricao').max(200),
  personId: nullableStringSchema(64),
  ministryId: nullableStringSchema(64),
  isReconciled: z.boolean().default(false),
  receiptUrl: nullableStringSchema(500),
  notes: nullableStringSchema(500),
})

const updateTransactionSchema = z.object({
  accountId: z.string().trim().min(1).optional(),
  categoryId: z.string().trim().min(1).optional(),
  type: z.nativeEnum(TransactionType).optional(),
  amount: z.coerce
    .number()
    .positive('O valor deve ser maior que zero')
    .max(99999999.99, 'Valor excede o limite')
    .optional(),
  date: isoDateSchema.optional(),
  description: z.string().trim().min(2, 'Informe a descricao').max(200).optional(),
  personId: nullableStringSchema(64),
  ministryId: nullableStringSchema(64),
  isReconciled: z.boolean().optional(),
  receiptUrl: nullableStringSchema(500),
  notes: nullableStringSchema(500),
})

// ── Schemas: Dízimos & Ofertas Nominais ──────────────────────

const tithesQuerySchema = z.object({
  branchId: optionalStringSchema,
  monthRef: optionalMonthRefSchema,
  personId: optionalStringSchema,
  search: optionalStringSchema,
})

const createTitheSchema = z.object({
  branchId: optionalStringSchema,
  personId: z.string().trim().min(1, 'Selecione o membro'),
  accountId: z.string().trim().min(1, 'Selecione a conta bancaria'),
  categoryId: z.string().trim().min(1, 'Selecione a categoria de entrada'),
  monthRef: monthRefSchema,
  amount: z.coerce
    .number()
    .positive('O valor deve ser maior que zero')
    .max(99999999.99, 'Valor excede o limite'),
  date: optionalIsoDateSchema,
  description: nullableStringSchema(200),
  notes: nullableStringSchema(500),
})

const namedOfferingsQuerySchema = z.object({
  branchId: optionalStringSchema,
  monthRef: optionalMonthRefSchema,
  dateFrom: optionalIsoDateSchema,
  dateTo: optionalIsoDateSchema,
  personId: optionalStringSchema,
  search: optionalStringSchema,
})

const createNamedOfferingSchema = z.object({
  branchId: optionalStringSchema,
  personId: z.string().trim().min(1, 'Selecione o membro'),
  accountId: z.string().trim().min(1, 'Selecione a conta bancaria'),
  categoryId: z.string().trim().min(1, 'Selecione a categoria de entrada'),
  offeringName: z.string().trim().min(2, 'Informe o nome da oferta/campanha').max(150),
  amount: z.coerce
    .number()
    .positive('O valor deve ser maior que zero')
    .max(99999999.99, 'Valor excede o limite'),
  date: optionalIsoDateSchema,
  description: nullableStringSchema(200),
  notes: nullableStringSchema(500),
})

// ── Schemas: Contratos Recorrentes ───────────────────────────

const contractsQuerySchema = z.object({
  branchId: optionalStringSchema,
  status: z.enum(['all', 'active', 'inactive']).default('all'),
  type: z.union([z.literal('all'), z.nativeEnum(TransactionType)]).default('all'),
  search: optionalStringSchema,
})

const createContractSchema = z.object({
  branchId: optionalStringSchema,
  description: z.string().trim().min(2, 'Informe a descricao do contrato').max(180),
  supplier: nullableStringSchema(140),
  amount: z.coerce
    .number()
    .positive('O valor deve ser maior que zero')
    .max(99999999.99, 'Valor excede o limite'),
  type: z.nativeEnum(TransactionType).default(TransactionType.EXPENSE),
  recurrence: z.nativeEnum(RecurrencePeriod).default(RecurrencePeriod.MONTHLY),
  startDate: isoDateSchema,
  endDate: nullableIsoDateSchema,
  nextDueDate: optionalIsoDateSchema,
  isActive: z.boolean().default(true),
  notes: nullableStringSchema(500),
})

const updateContractSchema = z.object({
  description: z.string().trim().min(2, 'Informe a descricao do contrato').max(180).optional(),
  supplier: nullableStringSchema(140),
  amount: z.coerce
    .number()
    .positive('O valor deve ser maior que zero')
    .max(99999999.99, 'Valor excede o limite')
    .optional(),
  type: z.nativeEnum(TransactionType).optional(),
  recurrence: z.nativeEnum(RecurrencePeriod).optional(),
  startDate: isoDateSchema.optional(),
  endDate: nullableIsoDateSchema,
  nextDueDate: isoDateSchema.optional(),
  isActive: z.boolean().optional(),
  notes: nullableStringSchema(500),
})

const launchContractSchema = z.object({
  accountId: z.string().trim().min(1, 'Selecione a conta bancaria'),
  categoryId: z.string().trim().min(1, 'Selecione a categoria'),
  ministryId: nullableStringSchema(64),
  date: optionalIsoDateSchema,
  amount: z.coerce
    .number()
    .positive('O valor deve ser maior que zero')
    .max(99999999.99, 'Valor excede o limite')
    .optional(),
  description: nullableStringSchema(200),
  notes: nullableStringSchema(500),
})

// ── Schemas: Relatórios & Fechamento Mensal ──────────────────

const reportsOverviewQuerySchema = z.object({
  branchId: optionalStringSchema,
  monthRef: optionalMonthRefSchema,
})

const optionalOpeningBalanceSchema = z.preprocess((value) => {
  if (value === '' || value === null || value === undefined) return undefined
  return Number(value)
}, z.number().finite().min(-999999999).max(999999999).optional())

const closeMonthSchema = z.object({
  branchId: optionalStringSchema,
  monthRef: monthRefSchema,
  openingBalance: optionalOpeningBalanceSchema,
  notes: nullableStringSchema(500),
})

// ── Selects & Serializers ────────────────────────────────────

const transactionSelect = {
  id: true,
  branchId: true,
  accountId: true,
  categoryId: true,
  type: true,
  amount: true,
  date: true,
  description: true,
  personId: true,
  ministryId: true,
  contractId: true,
  isReconciled: true,
  receiptUrl: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  account: { select: { id: true, name: true, bank: true, isActive: true } },
  category: { select: { id: true, name: true, type: true } },
  ministry: { select: { id: true, name: true } },
  contract: { select: { id: true, description: true } },
  tithe: {
    select: {
      id: true,
      monthRef: true,
      personId: true,
      person: { select: { id: true, fullName: true } },
    },
  },
  namedOffering: {
    select: {
      id: true,
      offeringName: true,
      personId: true,
      person: { select: { id: true, fullName: true } },
    },
  },
  reconciliationEntry: { select: { id: true, status: true } },
} satisfies Prisma.TransactionSelect

type TransactionRecord = Prisma.TransactionGetPayload<{ select: typeof transactionSelect }>

function serializeTransaction(
  tx: TransactionRecord,
  personMap: Map<string, { id: string; fullName: string }>,
) {
  const person =
    tx.tithe?.person ??
    tx.namedOffering?.person ??
    (tx.personId ? (personMap.get(tx.personId) ?? null) : null)

  const isLockedByReconciliation =
    tx.reconciliationEntry?.status === ReconciliationEntryStatus.COMMITTED

  return {
    id: tx.id,
    branchId: tx.branchId,
    accountId: tx.accountId,
    categoryId: tx.categoryId,
    type: tx.type,
    amount: Number(tx.amount),
    date: toIsoDate(tx.date),
    description: tx.description,
    personId: tx.personId,
    ministryId: tx.ministryId,
    contractId: tx.contractId,
    isReconciled: tx.isReconciled,
    receiptUrl: tx.receiptUrl,
    notes: tx.notes,
    createdAt: tx.createdAt,
    updatedAt: tx.updatedAt,
    account: tx.account,
    category: tx.category,
    ministry: tx.ministry,
    contract: tx.contract,
    person,
    tithe: tx.tithe ? { id: tx.tithe.id, monthRef: tx.tithe.monthRef } : null,
    namedOffering: tx.namedOffering
      ? { id: tx.namedOffering.id, offeringName: tx.namedOffering.offeringName }
      : null,
    isLockedByReconciliation,
  }
}

async function resolvePersonMap(personIds: Array<string | null | undefined>) {
  const uniqueIds = [...new Set(personIds.filter((id): id is string => Boolean(id)))]
  if (uniqueIds.length === 0) return new Map<string, { id: string; fullName: string }>()

  const people = await prisma.person.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, fullName: true },
  })
  return new Map(people.map((person) => [person.id, person]))
}

async function validateTransactionReferences(params: {
  branchId: string
  accountId: string
  categoryId: string
  expectedType?: TransactionType
  personId?: string | null
  ministryId?: string | null
  allowInactiveAccountId?: string
  allowInactivePersonId?: string | null
  allowInactiveMinistryId?: string | null
  db?: Prisma.TransactionClient | typeof prisma
}) {
  const db = params.db ?? prisma

  const requireActiveAccount = params.allowInactiveAccountId !== params.accountId
  const requireActivePerson =
    Boolean(params.personId) && params.allowInactivePersonId !== params.personId
  const requireActiveMinistry =
    Boolean(params.ministryId) && params.allowInactiveMinistryId !== params.ministryId

  const [account, category, person, ministry] = await Promise.all([
    db.financialAccount.findFirst({
      where: {
        id: params.accountId,
        branchId: params.branchId,
        ...(requireActiveAccount ? { isActive: true } : {}),
      },
      select: { id: true },
    }),
    db.transactionCategory.findFirst({
      where: { id: params.categoryId, branchId: params.branchId },
      select: { id: true, name: true, type: true },
    }),
    params.personId
      ? db.person.findFirst({
          where: {
            id: params.personId,
            branchId: params.branchId,
            ...(requireActivePerson ? { isActive: true } : {}),
          },
          select: { id: true, fullName: true },
        })
      : Promise.resolve(null),
    params.ministryId
      ? db.ministry.findFirst({
          where: {
            id: params.ministryId,
            branchId: params.branchId,
            ...(requireActiveMinistry ? { isActive: true } : {}),
          },
          select: { id: true, name: true },
        })
      : Promise.resolve(null),
  ])

  if (!account) {
    throw new AppError('Conta bancaria nao encontrada ou inativa nesta filial.', 400)
  }
  if (!category) {
    throw new AppError('Categoria nao encontrada nesta filial.', 400)
  }
  if (params.expectedType && category.type !== params.expectedType) {
    throw new AppError(
      'O tipo da categoria selecionada nao corresponde ao tipo da operacao.',
      400,
    )
  }
  if (params.personId && !person) {
    throw new AppError('Membro/pessoa nao encontrado(a) ou inativo(a) nesta filial.', 400)
  }
  if (params.ministryId && !ministry) {
    throw new AppError('Ministerio nao encontrado ou inativo nesta filial.', 400)
  }

  return { account, category, person, ministry }
}

type OpeningBalanceSource =
  | 'MANUAL_OVERRIDE'
  | 'CURRENT_CLOSURE'
  | 'PREVIOUS_CLOSURE'
  | 'ACCOUNTS_CALCULATION'

function serializeMonthlyReport(report: {
  id: string
  branchId: string
  monthRef: string
  openingBalance: Prisma.Decimal
  incomeTotal: Prisma.Decimal
  expenseTotal: Prisma.Decimal
  balance: Prisma.Decimal
  closingBalance: Prisma.Decimal
  closedAt: Date | null
  notes: string | null
  createdAt: Date
}) {
  return {
    id: report.id,
    branchId: report.branchId,
    monthRef: report.monthRef,
    openingBalance: Number(report.openingBalance),
    incomeTotal: Number(report.incomeTotal),
    expenseTotal: Number(report.expenseTotal),
    balance: Number(report.balance),
    closingBalance: Number(report.closingBalance),
    closedAt: report.closedAt,
    notes: report.notes,
    createdAt: report.createdAt,
  }
}

async function resolveMonthlyOpeningBalance(params: {
  branchId: string
  monthRef: string
  accountId?: string
  openingBalanceOverride?: number
}): Promise<{
  openingBalance: number
  source: OpeningBalanceSource
  sourceMonthRef: string | null
  calculatedOpeningBalance: number
  accountsInitialBalanceSum: number
}> {
  const { branchId, monthRef, accountId, openingBalanceOverride } = params
  const { start: monthStart } = getMonthBounds(monthRef)
  const previousMonthRef = shiftMonthRef(monthRef, -1)

  const [accounts, priorGrouped, currentClosure, previousClosure] = await Promise.all([
    prisma.financialAccount.findMany({
      where: {
        branchId,
        ...(accountId ? { id: accountId } : {}),
      },
      select: { initialBalance: true },
    }),
    prisma.transaction.groupBy({
      by: ['type'],
      where: {
        branchId,
        ...(accountId ? { accountId } : {}),
        date: { lt: monthStart },
        category: { showInOfficialReport: true },
      },
      _sum: { amount: true },
    }),
    !accountId
      ? prisma.monthlyReport.findUnique({
          where: { branchId_monthRef: { branchId, monthRef } },
          select: { monthRef: true, openingBalance: true },
        })
      : Promise.resolve(null),
    !accountId
      ? prisma.monthlyReport.findUnique({
          where: { branchId_monthRef: { branchId, monthRef: previousMonthRef } },
          select: { monthRef: true, closingBalance: true },
        })
      : Promise.resolve(null),
  ])

  const accountsInitialBalanceSum = roundCurrency(
    accounts.reduce((acc, account) => acc + Number(account.initialBalance), 0),
  )

  let calculated = accountsInitialBalanceSum
  for (const row of priorGrouped) {
    const value = Number(row._sum.amount ?? 0)
    if (row.type === TransactionType.INCOME) calculated += value
    else calculated -= value
  }
  const calculatedOpeningBalance = roundCurrency(calculated)

  if (openingBalanceOverride !== undefined) {
    return {
      openingBalance: roundCurrency(openingBalanceOverride),
      source: 'MANUAL_OVERRIDE',
      sourceMonthRef: null,
      calculatedOpeningBalance,
      accountsInitialBalanceSum,
    }
  }

  if (currentClosure) {
    return {
      openingBalance: roundCurrency(Number(currentClosure.openingBalance)),
      source: 'CURRENT_CLOSURE',
      sourceMonthRef: currentClosure.monthRef,
      calculatedOpeningBalance,
      accountsInitialBalanceSum,
    }
  }

  if (previousClosure) {
    return {
      openingBalance: roundCurrency(Number(previousClosure.closingBalance)),
      source: 'PREVIOUS_CLOSURE',
      sourceMonthRef: previousClosure.monthRef,
      calculatedOpeningBalance,
      accountsInitialBalanceSum,
    }
  }

  return {
    openingBalance: calculatedOpeningBalance,
    source: 'ACCOUNTS_CALCULATION',
    sourceMonthRef: null,
    calculatedOpeningBalance,
    accountsInitialBalanceSum,
  }
}

export async function treasuryOperationsRoutes(app: FastifyInstance) {
  const guard = app.authorize(...treasuryRoles)

  // ── LANÇAMENTOS (TRANSACTIONS) ───────────────────────────────

  app.get('/transactions', { preHandler: [guard] }, async (request) => {
    const query = transactionsQuerySchema.parse(request.query)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const where: Prisma.TransactionWhereInput = {
      branchId,
      ...(query.accountId ? { accountId: query.accountId } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.ministryId ? { ministryId: query.ministryId } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.isReconciled !== undefined ? { isReconciled: query.isReconciled === 'true' } : {}),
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
              { notes: { contains: query.search, mode: 'insensitive' } },
              { category: { name: { contains: query.search, mode: 'insensitive' } } },
              { ministry: { name: { contains: query.search, mode: 'insensitive' } } },
              { account: { name: { contains: query.search, mode: 'insensitive' } } },
              { tithe: { person: { fullName: { contains: query.search, mode: 'insensitive' } } } },
              {
                namedOffering: {
                  person: { fullName: { contains: query.search, mode: 'insensitive' } },
                },
              },
            ],
          }
        : {}),
    }

    const skip = (query.page - 1) * query.pageSize

    const [transactions, total, periodGrouped, accounts, accountTotals] = await Promise.all([
      prisma.transaction.findMany({
        where,
        select: transactionSelect,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: query.pageSize,
      }),
      prisma.transaction.count({ where }),
      prisma.transaction.groupBy({
        by: ['type'],
        where,
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.financialAccount.findMany({
        where: { branchId },
        select: {
          id: true,
          name: true,
          bank: true,
          agency: true,
          accountNumber: true,
          initialBalance: true,
          isActive: true,
        },
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      }),
      prisma.transaction.groupBy({
        by: ['accountId', 'type'],
        where: { branchId },
        _sum: { amount: true },
      }),
    ])

    const personMap = await resolvePersonMap(transactions.map((t) => t.personId))

    let incomeTotal = 0
    let expenseTotal = 0
    for (const row of periodGrouped) {
      const value = Number(row._sum.amount ?? 0)
      if (row.type === TransactionType.INCOME) incomeTotal += value
      else expenseTotal += value
    }

    const accountSums = new Map<string, { income: number; expense: number }>()
    for (const row of accountTotals) {
      const current = accountSums.get(row.accountId) ?? { income: 0, expense: 0 }
      const value = Number(row._sum.amount ?? 0)
      if (row.type === TransactionType.INCOME) current.income += value
      else current.expense += value
      accountSums.set(row.accountId, current)
    }

    const accountBalances = accounts.map((acc) => {
      const sums = accountSums.get(acc.id) ?? { income: 0, expense: 0 }
      const initialBalance = Number(acc.initialBalance)
      const currentBalance = roundCurrency(initialBalance + sums.income - sums.expense)
      return {
        id: acc.id,
        name: acc.name,
        bank: acc.bank,
        agency: acc.agency,
        accountNumber: acc.accountNumber,
        isActive: acc.isActive,
        initialBalance: roundCurrency(initialBalance),
        incomeTotal: roundCurrency(sums.income),
        expenseTotal: roundCurrency(sums.expense),
        currentBalance,
      }
    })

    const totalAccountsBalance = roundCurrency(
      accountBalances
        .filter((acc) => acc.isActive)
        .reduce((acc, item) => acc + item.currentBalance, 0),
    )

    return {
      items: transactions.map((tx) => serializeTransaction(tx, personMap)),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
      summary: {
        incomeTotal: roundCurrency(incomeTotal),
        expenseTotal: roundCurrency(expenseTotal),
        balance: roundCurrency(incomeTotal - expenseTotal),
        count: total,
      },
      accountBalances,
      totalAccountsBalance,
    }
  })

  app.post('/transactions', { preHandler: [guard] }, async (request, reply) => {
    const payload = createTransactionSchema.parse(request.body)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )
    await ensureBranchIsActive(branchId)

    const { category } = await validateTransactionReferences({
      branchId,
      accountId: payload.accountId,
      categoryId: payload.categoryId,
      expectedType: payload.type,
      personId: payload.personId,
      ministryId: payload.ministryId,
    })

    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.transaction.create({
        data: {
          branchId,
          accountId: payload.accountId,
          categoryId: payload.categoryId,
          type: category.type,
          amount: payload.amount,
          date: parseIsoDateUtc(payload.date),
          description: payload.description,
          personId: payload.personId ?? null,
          ministryId: payload.ministryId ?? null,
          isReconciled: payload.isReconciled,
          receiptUrl: payload.receiptUrl ?? null,
          notes: payload.notes ?? null,
        },
        select: transactionSelect,
      })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'CREATE',
          resource: 'transactions',
          resourceId: record.id,
          newData: {
            branchId,
            accountId: record.accountId,
            categoryId: record.categoryId,
            type: record.type,
            amount: Number(record.amount),
            date: payload.date,
            description: record.description,
          },
          ipAddress: request.ip,
        },
      })

      return record
    })

    const personMap = await resolvePersonMap([created.personId])
    return reply.status(201).send({ item: serializeTransaction(created, personMap) })
  })

  app.patch('/transactions/:id', { preHandler: [guard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = updateTransactionSchema.parse(request.body)

    const existing = await prisma.transaction.findUnique({
      where: { id: params.id },
      include: {
        reconciliationEntry: { select: { id: true, status: true } },
        tithe: { select: { id: true, personId: true } },
        namedOffering: { select: { id: true, personId: true } },
      },
    })

    if (!existing) throw new NotFoundError('Lancamento')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    if (existing.reconciliationEntry?.status === ReconciliationEntryStatus.COMMITTED) {
      throw new ConflictError(
        'Lancamentos efetivados pela conciliacao bancaria nao podem ser alterados.',
      )
    }

    const nextAccountId = payload.accountId ?? existing.accountId
    const nextCategoryId = payload.categoryId ?? existing.categoryId
    const nextPersonId =
      payload.personId !== undefined ? payload.personId : existing.personId
    const nextMinistryId =
      payload.ministryId !== undefined ? payload.ministryId : existing.ministryId

    const { category } = await validateTransactionReferences({
      branchId: existing.branchId,
      accountId: nextAccountId,
      categoryId: nextCategoryId,
      expectedType: payload.type,
      personId: nextPersonId,
      ministryId: nextMinistryId,
      allowInactiveAccountId: existing.accountId,
      allowInactivePersonId: existing.personId,
      allowInactiveMinistryId: existing.ministryId,
    })

    if ((existing.tithe || existing.namedOffering) && category.type !== TransactionType.INCOME) {
      throw new ConflictError(
        'Lancamentos vinculados a dizimos ou ofertas nominais devem permanecer como Entrada.',
      )
    }

    if ((existing.tithe || existing.namedOffering) && !nextPersonId) {
      throw new ConflictError(
        'Lancamentos vinculados a dizimos ou ofertas nominais exigem um membro associado.',
      )
    }

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.transaction.update({
        where: { id: existing.id },
        data: {
          accountId: nextAccountId,
          categoryId: nextCategoryId,
          type: category.type,
          ...(payload.amount !== undefined ? { amount: payload.amount } : {}),
          ...(payload.date !== undefined ? { date: parseIsoDateUtc(payload.date) } : {}),
          ...(payload.description !== undefined ? { description: payload.description } : {}),
          personId: nextPersonId ?? null,
          ministryId: nextMinistryId ?? null,
          ...(payload.isReconciled !== undefined ? { isReconciled: payload.isReconciled } : {}),
          ...(payload.receiptUrl !== undefined ? { receiptUrl: payload.receiptUrl } : {}),
          ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
        },
        select: transactionSelect,
      })

      if (existing.tithe && (payload.amount !== undefined || payload.personId !== undefined)) {
        await tx.tithe.update({
          where: { id: existing.tithe.id },
          data: {
            ...(payload.amount !== undefined ? { amount: payload.amount } : {}),
            ...(nextPersonId ? { personId: nextPersonId } : {}),
          },
        })
      }

      if (
        existing.namedOffering &&
        (payload.amount !== undefined || payload.personId !== undefined)
      ) {
        await tx.namedOffering.update({
          where: { id: existing.namedOffering.id },
          data: {
            ...(payload.amount !== undefined ? { amount: payload.amount } : {}),
            ...(nextPersonId ? { personId: nextPersonId } : {}),
          },
        })
      }

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'UPDATE',
          resource: 'transactions',
          resourceId: record.id,
          oldData: {
            amount: Number(existing.amount),
            description: existing.description,
            categoryId: existing.categoryId,
            accountId: existing.accountId,
          },
          newData: {
            amount: Number(record.amount),
            description: record.description,
            categoryId: record.categoryId,
            accountId: record.accountId,
          },
          ipAddress: request.ip,
        },
      })

      return record
    })

    const personMap = await resolvePersonMap([updated.personId])
    return { item: serializeTransaction(updated, personMap) }
  })

  app.delete('/transactions/:id', { preHandler: [guard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)

    const existing = await prisma.transaction.findUnique({
      where: { id: params.id },
      include: {
        reconciliationEntry: { select: { id: true, status: true } },
        tithe: { select: { id: true } },
        namedOffering: { select: { id: true } },
      },
    })

    if (!existing) throw new NotFoundError('Lancamento')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    if (existing.reconciliationEntry?.status === ReconciliationEntryStatus.COMMITTED) {
      throw new ConflictError(
        'Lancamentos efetivados pela conciliacao bancaria nao podem ser excluidos.',
      )
    }

    await prisma.$transaction(async (tx) => {
      if (existing.tithe) {
        await tx.tithe.delete({ where: { id: existing.tithe.id } })
      }
      if (existing.namedOffering) {
        await tx.namedOffering.delete({ where: { id: existing.namedOffering.id } })
      }
      if (existing.reconciliationEntry) {
        await tx.reconciliationEntry.update({
          where: { id: existing.reconciliationEntry.id },
          data: { committedTransactionId: null },
        })
      }

      await tx.transaction.delete({ where: { id: existing.id } })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'DELETE',
          resource: 'transactions',
          resourceId: existing.id,
          oldData: {
            branchId: existing.branchId,
            description: existing.description,
            amount: Number(existing.amount),
            type: existing.type,
            hadTithe: Boolean(existing.tithe),
            hadNamedOffering: Boolean(existing.namedOffering),
          },
          ipAddress: request.ip,
        },
      })
    })

    return reply.status(204).send()
  })

  // ── DÍZIMOS (TITHES) ─────────────────────────────────────────

  app.get('/tithes', { preHandler: [guard] }, async (request) => {
    const query = tithesQuerySchema.parse(request.query)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const tithes = await prisma.tithe.findMany({
      where: {
        branchId,
        ...(query.monthRef ? { monthRef: query.monthRef } : {}),
        ...(query.personId ? { personId: query.personId } : {}),
        ...(query.search
          ? {
              OR: [
                { person: { fullName: { contains: query.search, mode: 'insensitive' } } },
                { transaction: { description: { contains: query.search, mode: 'insensitive' } } },
                { transaction: { notes: { contains: query.search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        person: { select: { id: true, fullName: true, category: true } },
        transaction: {
          select: {
            id: true,
            date: true,
            description: true,
            notes: true,
            accountId: true,
            categoryId: true,
            isReconciled: true,
            account: { select: { id: true, name: true } },
            category: { select: { id: true, name: true } },
            reconciliationEntry: { select: { id: true, status: true } },
          },
        },
      },
      orderBy: [{ monthRef: 'desc' }, { transaction: { date: 'desc' } }],
    })

    const totalAmount = roundCurrency(
      tithes.reduce((acc, item) => acc + Number(item.amount), 0),
    )
    const distinctContributors = new Set(tithes.map((item) => item.personId)).size

    return {
      items: tithes.map((item) => ({
        id: item.id,
        branchId: item.branchId,
        personId: item.personId,
        transactionId: item.transactionId,
        monthRef: item.monthRef,
        amount: Number(item.amount),
        person: item.person,
        date: toIsoDate(item.transaction.date),
        description: item.transaction.description,
        notes: item.transaction.notes,
        isReconciled: item.transaction.isReconciled,
        account: item.transaction.account,
        category: item.transaction.category,
        isLockedByReconciliation:
          item.transaction.reconciliationEntry?.status === ReconciliationEntryStatus.COMMITTED,
      })),
      summary: {
        totalAmount,
        count: tithes.length,
        distinctContributors,
      },
    }
  })

  app.post('/tithes', { preHandler: [guard] }, async (request, reply) => {
    const payload = createTitheSchema.parse(request.body)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )
    await ensureBranchIsActive(branchId)

    const { person } = await validateTransactionReferences({
      branchId,
      accountId: payload.accountId,
      categoryId: payload.categoryId,
      expectedType: TransactionType.INCOME,
      personId: payload.personId,
    })

    const dateStr = payload.date ?? getCurrentIsoDate()
    const description =
      payload.description ?? `Dizimo - ${person!.fullName} (${payload.monthRef})`

    const created = await prisma.$transaction(async (tx) => {
      const transaction = await tx.transaction.create({
        data: {
          branchId,
          accountId: payload.accountId,
          categoryId: payload.categoryId,
          type: TransactionType.INCOME,
          amount: payload.amount,
          date: parseIsoDateUtc(dateStr),
          description,
          personId: payload.personId,
          notes: payload.notes ?? null,
        },
        select: { id: true },
      })

      const tithe = await tx.tithe.create({
        data: {
          branchId,
          personId: payload.personId,
          transactionId: transaction.id,
          monthRef: payload.monthRef,
          amount: payload.amount,
        },
        include: {
          person: { select: { id: true, fullName: true, category: true } },
          transaction: {
            select: {
              id: true,
              date: true,
              description: true,
              notes: true,
              isReconciled: true,
              account: { select: { id: true, name: true } },
              category: { select: { id: true, name: true } },
            },
          },
        },
      })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'CREATE',
          resource: 'tithes',
          resourceId: tithe.id,
          newData: {
            branchId,
            personId: tithe.personId,
            transactionId: tithe.transactionId,
            monthRef: tithe.monthRef,
            amount: Number(tithe.amount),
          },
          ipAddress: request.ip,
        },
      })

      return tithe
    })

    return reply.status(201).send({
      item: {
        id: created.id,
        branchId: created.branchId,
        personId: created.personId,
        transactionId: created.transactionId,
        monthRef: created.monthRef,
        amount: Number(created.amount),
        person: created.person,
        date: toIsoDate(created.transaction.date),
        description: created.transaction.description,
        notes: created.transaction.notes,
        isReconciled: created.transaction.isReconciled,
        account: created.transaction.account,
        category: created.transaction.category,
        isLockedByReconciliation: false,
      },
    })
  })

  app.delete('/tithes/:id', { preHandler: [guard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)

    const existing = await prisma.tithe.findUnique({
      where: { id: params.id },
      include: {
        transaction: {
          select: {
            id: true,
            reconciliationEntry: { select: { id: true, status: true } },
          },
        },
      },
    })

    if (!existing) throw new NotFoundError('Dizimo')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    if (
      existing.transaction.reconciliationEntry?.status === ReconciliationEntryStatus.COMMITTED
    ) {
      throw new ConflictError(
        'Este dizimo esta vinculado a um lancamento efetivado na conciliacao bancaria e nao pode ser excluido.',
      )
    }

    await prisma.$transaction(async (tx) => {
      await tx.tithe.delete({ where: { id: existing.id } })
      await tx.transaction.delete({ where: { id: existing.transactionId } })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'DELETE',
          resource: 'tithes',
          resourceId: existing.id,
          oldData: {
            branchId: existing.branchId,
            personId: existing.personId,
            transactionId: existing.transactionId,
            monthRef: existing.monthRef,
            amount: Number(existing.amount),
          },
          ipAddress: request.ip,
        },
      })
    })

    return reply.status(204).send()
  })

  // ── OFERTAS NOMINAIS (NAMED OFFERINGS) ───────────────────────

  app.get('/named-offerings', { preHandler: [guard] }, async (request) => {
    const query = namedOfferingsQuerySchema.parse(request.query)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    let dateFilter: Prisma.DateTimeFilter | undefined
    if (query.monthRef) {
      const { start, end } = getMonthBounds(query.monthRef)
      dateFilter = { gte: start, lte: end }
    } else if (query.dateFrom || query.dateTo) {
      dateFilter = {
        ...(query.dateFrom ? { gte: new Date(`${query.dateFrom}T00:00:00.000Z`) } : {}),
        ...(query.dateTo ? { lte: new Date(`${query.dateTo}T23:59:59.999Z`) } : {}),
      }
    }

    const offerings = await prisma.namedOffering.findMany({
      where: {
        branchId,
        ...(query.personId ? { personId: query.personId } : {}),
        ...(dateFilter ? { transaction: { date: dateFilter } } : {}),
        ...(query.search
          ? {
              OR: [
                { offeringName: { contains: query.search, mode: 'insensitive' } },
                { person: { fullName: { contains: query.search, mode: 'insensitive' } } },
                { transaction: { description: { contains: query.search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        person: { select: { id: true, fullName: true, category: true } },
        transaction: {
          select: {
            id: true,
            date: true,
            description: true,
            notes: true,
            accountId: true,
            categoryId: true,
            isReconciled: true,
            account: { select: { id: true, name: true } },
            category: { select: { id: true, name: true } },
            reconciliationEntry: { select: { id: true, status: true } },
          },
        },
      },
      orderBy: [{ transaction: { date: 'desc' } }],
    })

    const totalAmount = roundCurrency(
      offerings.reduce((acc, item) => acc + Number(item.amount), 0),
    )
    const distinctContributors = new Set(offerings.map((item) => item.personId)).size

    return {
      items: offerings.map((item) => ({
        id: item.id,
        branchId: item.branchId,
        personId: item.personId,
        transactionId: item.transactionId,
        offeringName: item.offeringName,
        amount: Number(item.amount),
        person: item.person,
        date: toIsoDate(item.transaction.date),
        description: item.transaction.description,
        notes: item.transaction.notes,
        isReconciled: item.transaction.isReconciled,
        account: item.transaction.account,
        category: item.transaction.category,
        isLockedByReconciliation:
          item.transaction.reconciliationEntry?.status === ReconciliationEntryStatus.COMMITTED,
      })),
      summary: {
        totalAmount,
        count: offerings.length,
        distinctContributors,
      },
    }
  })

  app.post('/named-offerings', { preHandler: [guard] }, async (request, reply) => {
    const payload = createNamedOfferingSchema.parse(request.body)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )
    await ensureBranchIsActive(branchId)

    const { person } = await validateTransactionReferences({
      branchId,
      accountId: payload.accountId,
      categoryId: payload.categoryId,
      expectedType: TransactionType.INCOME,
      personId: payload.personId,
    })

    const dateStr = payload.date ?? getCurrentIsoDate()
    const description =
      payload.description ?? `Oferta: ${payload.offeringName} - ${person!.fullName}`

    const created = await prisma.$transaction(async (tx) => {
      const transaction = await tx.transaction.create({
        data: {
          branchId,
          accountId: payload.accountId,
          categoryId: payload.categoryId,
          type: TransactionType.INCOME,
          amount: payload.amount,
          date: parseIsoDateUtc(dateStr),
          description,
          personId: payload.personId,
          notes: payload.notes ?? null,
        },
        select: { id: true },
      })

      const offering = await tx.namedOffering.create({
        data: {
          branchId,
          personId: payload.personId,
          transactionId: transaction.id,
          offeringName: payload.offeringName,
          amount: payload.amount,
        },
        include: {
          person: { select: { id: true, fullName: true, category: true } },
          transaction: {
            select: {
              id: true,
              date: true,
              description: true,
              notes: true,
              isReconciled: true,
              account: { select: { id: true, name: true } },
              category: { select: { id: true, name: true } },
            },
          },
        },
      })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'CREATE',
          resource: 'named_offerings',
          resourceId: offering.id,
          newData: {
            branchId,
            personId: offering.personId,
            transactionId: offering.transactionId,
            offeringName: offering.offeringName,
            amount: Number(offering.amount),
          },
          ipAddress: request.ip,
        },
      })

      return offering
    })

    return reply.status(201).send({
      item: {
        id: created.id,
        branchId: created.branchId,
        personId: created.personId,
        transactionId: created.transactionId,
        offeringName: created.offeringName,
        amount: Number(created.amount),
        person: created.person,
        date: toIsoDate(created.transaction.date),
        description: created.transaction.description,
        notes: created.transaction.notes,
        isReconciled: created.transaction.isReconciled,
        account: created.transaction.account,
        category: created.transaction.category,
        isLockedByReconciliation: false,
      },
    })
  })

  app.delete('/named-offerings/:id', { preHandler: [guard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)

    const existing = await prisma.namedOffering.findUnique({
      where: { id: params.id },
      include: {
        transaction: {
          select: {
            id: true,
            reconciliationEntry: { select: { id: true, status: true } },
          },
        },
      },
    })

    if (!existing) throw new NotFoundError('Oferta nominal')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    if (
      existing.transaction.reconciliationEntry?.status === ReconciliationEntryStatus.COMMITTED
    ) {
      throw new ConflictError(
        'Esta oferta esta vinculada a um lancamento efetivado na conciliacao bancaria e nao pode ser excluida.',
      )
    }

    await prisma.$transaction(async (tx) => {
      await tx.namedOffering.delete({ where: { id: existing.id } })
      await tx.transaction.delete({ where: { id: existing.transactionId } })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'DELETE',
          resource: 'named_offerings',
          resourceId: existing.id,
          oldData: {
            branchId: existing.branchId,
            personId: existing.personId,
            transactionId: existing.transactionId,
            offeringName: existing.offeringName,
            amount: Number(existing.amount),
          },
          ipAddress: request.ip,
        },
      })
    })

    return reply.status(204).send()
  })

  // ── CONTRATOS RECORRENTES (RECURRING CONTRACTS) ──────────────

  app.get('/contracts', { preHandler: [guard] }, async (request) => {
    const query = contractsQuerySchema.parse(request.query)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )

    const contracts = await prisma.recurringContract.findMany({
      where: {
        branchId,
        ...(query.status === 'active'
          ? { isActive: true }
          : query.status === 'inactive'
            ? { isActive: false }
            : {}),
        ...(query.type !== 'all' ? { type: query.type } : {}),
        ...(query.search
          ? {
              OR: [
                { description: { contains: query.search, mode: 'insensitive' } },
                { supplier: { contains: query.search, mode: 'insensitive' } },
                { notes: { contains: query.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        _count: { select: { transactions: true } },
        transactions: {
          take: 1,
          orderBy: { date: 'desc' },
          select: { id: true, date: true, amount: true },
        },
      },
      orderBy: [{ isActive: 'desc' }, { nextDueDate: 'asc' }],
    })

    const todayStr = getCurrentIsoDate()
    const todayStart = new Date(`${todayStr}T00:00:00.000Z`)
    const soonLimit = new Date(todayStart.getTime() + 7 * 24 * 60 * 60 * 1000)

    let activeCount = 0
    let overdueCount = 0
    let dueSoonCount = 0
    let activeExpenseTotal = 0
    let activeIncomeTotal = 0

    const items = contracts.map((contract) => {
      const amount = Number(contract.amount)
      const dueDateIso = toIsoDate(contract.nextDueDate)
      const dueDateStart = new Date(`${dueDateIso}T00:00:00.000Z`)
      const daysUntilDue = Math.round(
        (dueDateStart.getTime() - todayStart.getTime()) / (24 * 60 * 60 * 1000),
      )

      let dueStatus: 'INACTIVE' | 'OVERDUE' | 'DUE_SOON' | 'UPCOMING' = 'UPCOMING'
      if (!contract.isActive) {
        dueStatus = 'INACTIVE'
      } else {
        activeCount++
        if (contract.type === TransactionType.EXPENSE) activeExpenseTotal += amount
        else activeIncomeTotal += amount

        if (dueDateStart < todayStart) {
          dueStatus = 'OVERDUE'
          overdueCount++
        } else if (dueDateStart <= soonLimit) {
          dueStatus = 'DUE_SOON'
          dueSoonCount++
        }
      }

      const lastTx = contract.transactions[0] ?? null

      return {
        id: contract.id,
        branchId: contract.branchId,
        description: contract.description,
        supplier: contract.supplier,
        amount,
        type: contract.type,
        recurrence: contract.recurrence,
        startDate: toIsoDate(contract.startDate),
        endDate: contract.endDate ? toIsoDate(contract.endDate) : null,
        nextDueDate: dueDateIso,
        isActive: contract.isActive,
        notes: contract.notes,
        createdAt: contract.createdAt,
        launchedCount: contract._count.transactions,
        lastLaunchedAt: lastTx ? toIsoDate(lastTx.date) : null,
        daysUntilDue,
        dueStatus,
      }
    })

    return {
      items,
      summary: {
        total: items.length,
        activeCount,
        overdueCount,
        dueSoonCount,
        activeExpenseTotal: roundCurrency(activeExpenseTotal),
        activeIncomeTotal: roundCurrency(activeIncomeTotal),
      },
    }
  })

  app.post('/contracts', { preHandler: [guard] }, async (request, reply) => {
    const payload = createContractSchema.parse(request.body)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )
    await ensureBranchIsActive(branchId)

    const startDate = parseIsoDateUtc(payload.startDate)
    const endDate = payload.endDate ? parseIsoDateUtc(payload.endDate) : null
    const nextDueDate = parseIsoDateUtc(payload.nextDueDate ?? payload.startDate)

    if (endDate && endDate < startDate) {
      throw new AppError('A data de termino nao pode ser anterior a data de inicio.', 400)
    }

    const created = await prisma.$transaction(async (tx) => {
      const contract = await tx.recurringContract.create({
        data: {
          branchId,
          description: payload.description,
          supplier: payload.supplier ?? null,
          amount: payload.amount,
          type: payload.type,
          recurrence: payload.recurrence,
          startDate,
          endDate,
          nextDueDate,
          isActive: payload.isActive,
          notes: payload.notes ?? null,
        },
      })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'CREATE',
          resource: 'recurring_contracts',
          resourceId: contract.id,
          newData: {
            branchId,
            description: contract.description,
            amount: Number(contract.amount),
            recurrence: contract.recurrence,
            nextDueDate: toIsoDate(contract.nextDueDate),
          },
          ipAddress: request.ip,
        },
      })

      return contract
    })

    return reply.status(201).send({
      item: {
        ...created,
        amount: Number(created.amount),
        startDate: toIsoDate(created.startDate),
        endDate: created.endDate ? toIsoDate(created.endDate) : null,
        nextDueDate: toIsoDate(created.nextDueDate),
      },
    })
  })

  app.patch('/contracts/:id', { preHandler: [guard] }, async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = updateContractSchema.parse(request.body)

    const existing = await prisma.recurringContract.findUnique({
      where: { id: params.id },
    })
    if (!existing) throw new NotFoundError('Contrato recorrente')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    const nextStartDate = payload.startDate ? parseIsoDateUtc(payload.startDate) : existing.startDate
    const nextEndDate =
      payload.endDate !== undefined
        ? payload.endDate
          ? parseIsoDateUtc(payload.endDate)
          : null
        : existing.endDate

    if (nextEndDate && nextEndDate < nextStartDate) {
      throw new AppError('A data de termino nao pode ser anterior a data de inicio.', 400)
    }

    const updated = await prisma.$transaction(async (tx) => {
      const contract = await tx.recurringContract.update({
        where: { id: existing.id },
        data: {
          ...(payload.description !== undefined ? { description: payload.description } : {}),
          ...(payload.supplier !== undefined ? { supplier: payload.supplier } : {}),
          ...(payload.amount !== undefined ? { amount: payload.amount } : {}),
          ...(payload.type !== undefined ? { type: payload.type } : {}),
          ...(payload.recurrence !== undefined ? { recurrence: payload.recurrence } : {}),
          startDate: nextStartDate,
          endDate: nextEndDate,
          ...(payload.nextDueDate !== undefined
            ? { nextDueDate: parseIsoDateUtc(payload.nextDueDate) }
            : {}),
          ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {}),
          ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
        },
      })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'UPDATE',
          resource: 'recurring_contracts',
          resourceId: contract.id,
          oldData: {
            description: existing.description,
            amount: Number(existing.amount),
            isActive: existing.isActive,
          },
          newData: {
            description: contract.description,
            amount: Number(contract.amount),
            isActive: contract.isActive,
          },
          ipAddress: request.ip,
        },
      })

      return contract
    })

    return {
      item: {
        ...updated,
        amount: Number(updated.amount),
        startDate: toIsoDate(updated.startDate),
        endDate: updated.endDate ? toIsoDate(updated.endDate) : null,
        nextDueDate: toIsoDate(updated.nextDueDate),
      },
    }
  })

  app.delete('/contracts/:id', { preHandler: [guard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)

    const existing = await prisma.recurringContract.findUnique({
      where: { id: params.id },
    })
    if (!existing) throw new NotFoundError('Contrato recorrente')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    await prisma.$transaction(async (tx) => {
      await tx.transaction.updateMany({
        where: { contractId: existing.id },
        data: { contractId: null },
      })

      await tx.recurringContract.delete({ where: { id: existing.id } })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'DELETE',
          resource: 'recurring_contracts',
          resourceId: existing.id,
          oldData: {
            branchId: existing.branchId,
            description: existing.description,
            amount: Number(existing.amount),
          },
          ipAddress: request.ip,
        },
      })
    })

    return reply.status(204).send()
  })

  app.post('/contracts/:id/launch', { preHandler: [guard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)
    const payload = launchContractSchema.parse(request.body)

    const contract = await prisma.recurringContract.findUnique({
      where: { id: params.id },
    })
    if (!contract) throw new NotFoundError('Contrato recorrente')
    ensureCanAccessBranch(request.user.role, request.user.branchId, contract.branchId)

    if (!contract.isActive) {
      throw new ConflictError('Este contrato esta inativo e nao pode gerar novos lancamentos.')
    }

    await validateTransactionReferences({
      branchId: contract.branchId,
      accountId: payload.accountId,
      categoryId: payload.categoryId,
      expectedType: contract.type,
      ministryId: payload.ministryId,
    })

    const launchDate = payload.date ? parseIsoDateUtc(payload.date) : contract.nextDueDate
    const launchAmount = payload.amount ?? Number(contract.amount)
    const launchDescription =
      payload.description ??
      (contract.supplier ? `${contract.description} (${contract.supplier})` : contract.description)

    const nextDueDate = advanceDueDate(contract.nextDueDate, contract.recurrence)
    const passedEndDate = Boolean(
      contract.endDate && toIsoDate(nextDueDate) > toIsoDate(contract.endDate),
    )

    const result = await prisma.$transaction(async (tx) => {
      const transaction = await tx.transaction.create({
        data: {
          branchId: contract.branchId,
          accountId: payload.accountId,
          categoryId: payload.categoryId,
          ministryId: payload.ministryId ?? null,
          contractId: contract.id,
          type: contract.type,
          amount: launchAmount,
          date: launchDate,
          description: launchDescription,
          notes: payload.notes ?? contract.notes ?? null,
        },
        select: transactionSelect,
      })

      const updatedContract = await tx.recurringContract.update({
        where: { id: contract.id },
        data: {
          nextDueDate,
          ...(passedEndDate ? { isActive: false } : {}),
        },
      })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'CREATE',
          resource: 'contract_launch',
          resourceId: contract.id,
          newData: {
            transactionId: transaction.id,
            amount: launchAmount,
            date: toIsoDate(launchDate),
            nextDueDate: toIsoDate(updatedContract.nextDueDate),
            deactivatedByEndDate: passedEndDate,
          },
          ipAddress: request.ip,
        },
      })

      return { transaction, updatedContract }
    })

    const personMap = await resolvePersonMap([result.transaction.personId])

    return reply.status(201).send({
      transaction: serializeTransaction(result.transaction, personMap),
      contract: {
        ...result.updatedContract,
        amount: Number(result.updatedContract.amount),
        startDate: toIsoDate(result.updatedContract.startDate),
        endDate: result.updatedContract.endDate ? toIsoDate(result.updatedContract.endDate) : null,
        nextDueDate: toIsoDate(result.updatedContract.nextDueDate),
      },
      deactivatedByEndDate: passedEndDate,
    })
  })

  // ── RELATÓRIOS E FECHAMENTO MENSAL (MONTHLY REPORTS) ─────────

  app.get('/reports/overview', { preHandler: [guard] }, async (request) => {
    const query = reportsOverviewQuerySchema.parse(request.query)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )
    const monthRef = query.monthRef ?? getCurrentMonthRef()

    const seriesMonthRefs: string[] = []
    for (let offset = -5; offset <= 0; offset++) {
      seriesMonthRefs.push(shiftMonthRef(monthRef, offset))
    }

    const windowStart = getMonthBounds(seriesMonthRefs[0]).start
    const windowEnd = getMonthBounds(monthRef).end

    const [transactions, closedReports, opening] = await Promise.all([
      prisma.transaction.findMany({
        where: {
          branchId,
          date: { gte: windowStart, lte: windowEnd },
        },
        select: {
          id: true,
          type: true,
          amount: true,
          date: true,
          isReconciled: true,
          categoryId: true,
          ministryId: true,
          category: { select: { id: true, name: true, type: true, showInOfficialReport: true } },
          ministry: { select: { id: true, name: true } },
        },
      }),
      prisma.monthlyReport.findMany({
        where: { branchId },
        orderBy: [{ monthRef: 'desc' }],
      }),
      resolveMonthlyOpeningBalance({ branchId, monthRef }),
    ])

    const seriesMap = new Map<string, { income: number; expense: number }>()
    for (const ref of seriesMonthRefs) {
      seriesMap.set(ref, { income: 0, expense: 0 })
    }

    let selectedIncome = 0
    let selectedExpense = 0
    let officialIncome = 0
    let officialExpense = 0
    let selectedCount = 0
    let reconciledCount = 0

    const incomeCategories = new Map<
      string,
      { categoryId: string; categoryName: string; total: number; count: number }
    >()
    const expenseCategories = new Map<
      string,
      { categoryId: string; categoryName: string; total: number; count: number }
    >()
    const ministryExpenses = new Map<
      string,
      { ministryId: string | null; ministryName: string; total: number; count: number }
    >()

    for (const tx of transactions) {
      const txMonthRef = tx.date.toISOString().slice(0, 7)
      const amount = Number(tx.amount)

      const bucket = seriesMap.get(txMonthRef)
      if (bucket) {
        if (tx.type === TransactionType.INCOME) bucket.income += amount
        else bucket.expense += amount
      }

      if (txMonthRef === monthRef) {
        selectedCount++
        if (tx.isReconciled) reconciledCount++

        if (tx.type === TransactionType.INCOME) {
          selectedIncome += amount
          if (tx.category.showInOfficialReport) officialIncome += amount
          const catEntry = incomeCategories.get(tx.categoryId) ?? {
            categoryId: tx.categoryId,
            categoryName: tx.category.name,
            total: 0,
            count: 0,
          }
          catEntry.total += amount
          catEntry.count += 1
          incomeCategories.set(tx.categoryId, catEntry)
        } else {
          selectedExpense += amount
          if (tx.category.showInOfficialReport) officialExpense += amount
          const catEntry = expenseCategories.get(tx.categoryId) ?? {
            categoryId: tx.categoryId,
            categoryName: tx.category.name,
            total: 0,
            count: 0,
          }
          catEntry.total += amount
          catEntry.count += 1
          expenseCategories.set(tx.categoryId, catEntry)

          const ministryKey = tx.ministryId ?? '__none__'
          const ministryEntry = ministryExpenses.get(ministryKey) ?? {
            ministryId: tx.ministryId,
            ministryName: tx.ministry?.name ?? 'Sem ministerio vinculado',
            total: 0,
            count: 0,
          }
          ministryEntry.total += amount
          ministryEntry.count += 1
          ministryExpenses.set(ministryKey, ministryEntry)
        }
      }
    }

    const monthlySeries = seriesMonthRefs.map((ref) => {
      const bucket = seriesMap.get(ref) ?? { income: 0, expense: 0 }
      return {
        monthRef: ref,
        label: formatMonthShortLabel(ref),
        incomeTotal: roundCurrency(bucket.income),
        expenseTotal: roundCurrency(bucket.expense),
        balance: roundCurrency(bucket.income - bucket.expense),
      }
    })

    const mapCategoryList = (
      map: Map<string, { categoryId: string; categoryName: string; total: number; count: number }>,
      grandTotal: number,
    ) =>
      [...map.values()]
        .sort((a, b) => b.total - a.total)
        .map((item) => ({
          ...item,
          total: roundCurrency(item.total),
          percentage: grandTotal > 0 ? Number(((item.total / grandTotal) * 100).toFixed(1)) : 0,
        }))

    const expensesByMinistry = [...ministryExpenses.values()]
      .sort((a, b) => b.total - a.total)
      .map((item) => ({
        ...item,
        total: roundCurrency(item.total),
        percentage:
          selectedExpense > 0 ? Number(((item.total / selectedExpense) * 100).toFixed(1)) : 0,
      }))

    const serializedClosures = closedReports.map(serializeMonthlyReport)
    const currentClosure =
      serializedClosures.find((report) => report.monthRef === monthRef) ?? null
    const roundedOfficialIncome = roundCurrency(officialIncome)
    const roundedOfficialExpense = roundCurrency(officialExpense)

    return {
      monthRef,
      selectedMonth: {
        monthRef,
        incomeTotal: roundCurrency(selectedIncome),
        expenseTotal: roundCurrency(selectedExpense),
        balance: roundCurrency(selectedIncome - selectedExpense),
        openingBalance: opening.openingBalance,
        openingBalanceSource: opening.source,
        openingBalanceSourceMonthRef: opening.sourceMonthRef,
        calculatedOpeningBalance: opening.calculatedOpeningBalance,
        accountsInitialBalanceSum: opening.accountsInitialBalanceSum,
        officialIncomeTotal: roundedOfficialIncome,
        officialExpenseTotal: roundedOfficialExpense,
        closingBalance: roundCurrency(
          opening.openingBalance + roundedOfficialIncome - roundedOfficialExpense,
        ),
        transactionCount: selectedCount,
        reconciledCount,
        pendingReconciliationCount: selectedCount - reconciledCount,
        closure: currentClosure,
      },
      monthlySeries,
      byCategory: {
        income: mapCategoryList(incomeCategories, selectedIncome),
        expense: mapCategoryList(expenseCategories, selectedExpense),
      },
      expensesByMinistry,
      closedMonths: serializedClosures,
    }
  })

  app.post('/reports/close-month', { preHandler: [guard] }, async (request, reply) => {
    const payload = closeMonthSchema.parse(request.body)
    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      payload.branchId,
    )
    await ensureBranchIsActive(branchId)

    const { start, end } = getMonthBounds(payload.monthRef)

    const [grouped, opening] = await Promise.all([
      prisma.transaction.groupBy({
        by: ['type'],
        where: {
          branchId,
          date: { gte: start, lte: end },
          category: { showInOfficialReport: true },
        },
        _sum: { amount: true },
      }),
      resolveMonthlyOpeningBalance({
        branchId,
        monthRef: payload.monthRef,
        openingBalanceOverride: payload.openingBalance,
      }),
    ])

    let incomeTotal = 0
    let expenseTotal = 0
    for (const row of grouped) {
      const value = Number(row._sum.amount ?? 0)
      if (row.type === TransactionType.INCOME) incomeTotal += value
      else expenseTotal += value
    }

    const roundedOpening = opening.openingBalance
    const roundedIncome = roundCurrency(incomeTotal)
    const roundedExpense = roundCurrency(expenseTotal)
    const roundedBalance = roundCurrency(roundedIncome - roundedExpense)
    const roundedClosing = roundCurrency(roundedOpening + roundedBalance)
    const closedAt = new Date()

    const report = await prisma.$transaction(async (tx) => {
      const saved = await tx.monthlyReport.upsert({
        where: {
          branchId_monthRef: {
            branchId,
            monthRef: payload.monthRef,
          },
        },
        create: {
          branchId,
          monthRef: payload.monthRef,
          openingBalance: roundedOpening,
          incomeTotal: roundedIncome,
          expenseTotal: roundedExpense,
          balance: roundedBalance,
          closingBalance: roundedClosing,
          closedAt,
          notes: payload.notes ?? null,
        },
        update: {
          openingBalance: roundedOpening,
          incomeTotal: roundedIncome,
          expenseTotal: roundedExpense,
          balance: roundedBalance,
          closingBalance: roundedClosing,
          closedAt,
          notes: payload.notes ?? null,
        },
      })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'CREATE',
          resource: 'monthly_reports',
          resourceId: saved.id,
          newData: {
            branchId,
            monthRef: saved.monthRef,
            openingBalance: roundedOpening,
            incomeTotal: roundedIncome,
            expenseTotal: roundedExpense,
            balance: roundedBalance,
            closingBalance: roundedClosing,
          },
          ipAddress: request.ip,
        },
      })

      return saved
    })

    return reply.status(201).send({ item: serializeMonthlyReport(report) })
  })

  app.delete('/reports/:id', { preHandler: [guard] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params)

    const existing = await prisma.monthlyReport.findUnique({
      where: { id: params.id },
    })
    if (!existing) throw new NotFoundError('Fechamento mensal')
    ensureCanAccessBranch(request.user.role, request.user.branchId, existing.branchId)

    await prisma.$transaction(async (tx) => {
      await tx.monthlyReport.delete({ where: { id: existing.id } })

      await tx.auditLog.create({
        data: {
          userId: request.user.sub,
          action: 'DELETE',
          resource: 'monthly_reports',
          resourceId: existing.id,
          oldData: {
            branchId: existing.branchId,
            monthRef: existing.monthRef,
            incomeTotal: Number(existing.incomeTotal),
            expenseTotal: Number(existing.expenseTotal),
            balance: Number(existing.balance),
          },
          ipAddress: request.ip,
        },
      })
    })

    return reply.status(204).send()
  })

  app.get('/reports/official-monthly', { preHandler: [guard] }, async (request) => {
    const query = z
      .object({
        branchId: optionalStringSchema,
        monthRef: optionalMonthRefSchema,
        accountId: optionalStringSchema,
        openingBalance: optionalOpeningBalanceSchema,
      })
      .parse(request.query)

    const branchId = resolveTargetBranchId(
      request.user.role,
      request.user.branchId,
      query.branchId,
    )
    const monthRef = query.monthRef ?? getCurrentMonthRef()
    const { start: monthStart, end: monthEnd } = getMonthBounds(monthRef)

    const formatBrDate = (d: Date) =>
      `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`

    const [branch, branding, opening, transactions, boardMembers] = await Promise.all([
      prisma.branch.findUnique({
        where: { id: branchId },
        select: { id: true, name: true, logoUrl: true },
      }),
      prisma.brandingSettings.findFirst({
        select: {
          legalName: true,
          displayName: true,
          shortName: true,
          logoUrl: true,
          logoDarkUrl: true,
          iconUrl: true,
        },
      }),
      resolveMonthlyOpeningBalance({
        branchId,
        monthRef,
        accountId: query.accountId,
        openingBalanceOverride: query.openingBalance,
      }),
      prisma.transaction.findMany({
        where: {
          branchId,
          ...(query.accountId ? { accountId: query.accountId } : {}),
          date: { gte: monthStart, lte: monthEnd },
          category: { showInOfficialReport: true },
        },
        select: {
          id: true,
          type: true,
          amount: true,
          date: true,
          description: true,
          categoryId: true,
          ministryId: true,
          category: {
            select: {
              id: true,
              name: true,
              type: true,
              expenseGroup: true,
              isAnalyticalInReport: true,
            },
          },
          ministry: {
            select: {
              id: true,
              code: true,
              name: true,
            },
          },
        },
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
      }),
      prisma.boardMember.findMany({
        where: { branchId, isActive: true },
        include: { person: { select: { fullName: true } } },
        orderBy: [{ createdAt: 'asc' }],
      }),
    ])

    if (!branch) throw new NotFoundError('Filial')

    const openingBalance = opening.openingBalance

    const syntheticIncomeMap = new Map<
      string,
      { categoryId: string; categoryName: string; amount: number }
    >()
    const analyticalIncomeMap = new Map<
      string,
      { id: string; categoryName: string; description: string; amount: number }
    >()

    const eventualExpenses: Array<{
      id: string
      categoryName: string
      date: string
      description: string
      ministryCode: number | null
      ministryName: string | null
      amount: number
    }> = []

    const regularExpenses: Array<{
      id: string
      categoryName: string
      date: string
      description: string
      ministryCode: number | null
      ministryName: string | null
      amount: number
    }> = []

    const ministryTotalsMap = new Map<
      string,
      { ministryId: string | null; ministryCode: number | null; ministryName: string; total: number }
    >()

    let incomeTotal = 0
    let eventualExpensesTotal = 0
    let regularExpensesTotal = 0

    for (const tx of transactions) {
      const amount = Number(tx.amount)

      if (tx.type === TransactionType.INCOME) {
        incomeTotal += amount
        if (tx.category.isAnalyticalInReport) {
          const cleanDesc = tx.description.trim().replace(/\s+/g, ' ')
          const groupKey = `${tx.categoryId}::${cleanDesc.toUpperCase()}`
          const current = analyticalIncomeMap.get(groupKey) ?? {
            id: groupKey,
            categoryName: tx.category.name,
            description: cleanDesc,
            amount: 0,
          }
          current.amount += amount
          analyticalIncomeMap.set(groupKey, current)
        } else {
          const current = syntheticIncomeMap.get(tx.categoryId) ?? {
            categoryId: tx.categoryId,
            categoryName: tx.category.name,
            amount: 0,
          }
          current.amount += amount
          syntheticIncomeMap.set(tx.categoryId, current)
        }
      } else {
        const expenseRow = {
          id: tx.id,
          categoryName: tx.category.name,
          date: toIsoDate(tx.date),
          description: tx.description,
          ministryCode: tx.ministry?.code ?? null,
          ministryName: tx.ministry?.name ?? null,
          amount: roundCurrency(amount),
        }

        if (tx.category.expenseGroup === ExpenseReportGroup.REGULAR) {
          regularExpenses.push(expenseRow)
          regularExpensesTotal += amount
        } else {
          eventualExpenses.push(expenseRow)
          eventualExpensesTotal += amount
        }

        const ministryKey = tx.ministryId ?? '__none__'
        const ministryItem = ministryTotalsMap.get(ministryKey) ?? {
          ministryId: tx.ministryId,
          ministryCode: tx.ministry?.code ?? null,
          ministryName: tx.ministry?.name ?? 'SEM MINISTÉRIO VINCULADO',
          total: 0,
        }
        ministryItem.total += amount
        ministryTotalsMap.set(ministryKey, ministryItem)
      }
    }

    const syntheticIncomes = [...syntheticIncomeMap.values()]
      .sort((a, b) => a.categoryName.localeCompare(b.categoryName, 'pt-BR'))
      .map((item) => ({
        id: item.categoryId,
        kind: 'SYNTHETIC' as const,
        categoryName: item.categoryName,
        description: null,
        date: null,
        amount: roundCurrency(item.amount),
      }))

    const analyticalIncomes = [...analyticalIncomeMap.values()]
      .sort((a, b) => {
        const catCmp = a.categoryName.localeCompare(b.categoryName, 'pt-BR')
        if (catCmp !== 0) return catCmp
        return a.description.localeCompare(b.description, 'pt-BR')
      })
      .map((item) => ({
        id: item.id,
        kind: 'ANALYTICAL' as const,
        categoryName: item.categoryName,
        description: item.description,
        date: null,
        amount: roundCurrency(item.amount),
      }))

    const sortExpenses = (a: (typeof eventualExpenses)[number], b: (typeof eventualExpenses)[number]) => {
      const dateCmp = a.date.localeCompare(b.date)
      if (dateCmp !== 0) return dateCmp
      const catCmp = a.categoryName.localeCompare(b.categoryName, 'pt-BR')
      if (catCmp !== 0) return catCmp
      return a.description.localeCompare(b.description, 'pt-BR')
    }

    eventualExpenses.sort(sortExpenses)
    regularExpenses.sort(sortExpenses)

    const expensesByMinistry = [...ministryTotalsMap.values()]
      .sort((a, b) => a.ministryName.localeCompare(b.ministryName, 'pt-BR'))
      .map((item) => ({
        ...item,
        total: roundCurrency(item.total),
      }))

    const roundedOpening = roundCurrency(openingBalance)
    const roundedIncome = roundCurrency(incomeTotal)
    const roundedEventual = roundCurrency(eventualExpensesTotal)
    const roundedRegular = roundCurrency(regularExpensesTotal)
    const totalExpenses = roundCurrency(eventualExpensesTotal + regularExpensesTotal)
    const closingBalance = roundCurrency(roundedOpening + roundedIncome - totalExpenses)

    const byRole = (role: BoardRole) =>
      boardMembers.filter((member) => member.role === role).map((member) => member.person.fullName)

    const treasurers = byRole(BoardRole.TREASURER)
    const secondTreasurers = byRole(BoardRole.SECOND_TREASURER)
    const financialSecretaries = byRole(BoardRole.FINANCIAL_SECRETARY)
    const presidents = byRole(BoardRole.PRESIDENT)
    const fiscalCouncil = byRole(BoardRole.FISCAL_COUNCIL)

    const organizationName =
      branding?.legalName?.trim() || branding?.displayName?.trim() || branch.name || 'Igreja'

    return {
      monthRef,
      periodStart: formatBrDate(monthStart),
      periodEnd: formatBrDate(monthEnd),
      header: {
        organizationName,
        branchName: branch.name,
        iconUrl: branding?.iconUrl ?? null,
        logoUrl: branding?.logoUrl ?? null,
        logoDarkUrl: branding?.logoDarkUrl ?? null,
        branchLogoUrl: branch.logoUrl ?? null,
      },
      openingBalance: roundedOpening,
      openingBalanceSource: opening.source,
      openingBalanceSourceMonthRef: opening.sourceMonthRef,
      incomes: [...syntheticIncomes, ...analyticalIncomes],
      incomeTotal: roundedIncome,
      eventualExpenses,
      eventualExpensesTotal: roundedEventual,
      regularExpenses,
      regularExpensesTotal: roundedRegular,
      expensesByMinistry,
      totalExpenses,
      closingBalance,
      signatures: {
        row1: [
          { label: '1° TESOUREIRO', name: treasurers[0] ?? '' },
          {
            label: '2° TESOUREIRO',
            name: secondTreasurers[0] ?? financialSecretaries[0] ?? treasurers[1] ?? '',
          },
          { label: 'PRESIDENTE', name: presidents[0] ?? '' },
        ],
        row2: [
          { label: 'CONSELHO FISCAL', name: fiscalCouncil[0] ?? '' },
          { label: 'CONSELHO FISCAL', name: fiscalCouncil[1] ?? '' },
          { label: 'CONSELHO FISCAL', name: fiscalCouncil[2] ?? '' },
          { label: 'CONSELHO FISCAL - VOGAL', name: fiscalCouncil[3] ?? '' },
        ],
      },
    }
  })
}
