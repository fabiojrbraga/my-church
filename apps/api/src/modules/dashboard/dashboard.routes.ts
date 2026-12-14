import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  EventStatus,
  MemberStatus,
  PersonCategory,
  prisma,
  RegistrationStatus,
  ScheduleStatus,
  TransactionType,
  UserRole,
} from '@my-church/database'
import { NotFoundError } from '../../shared/errors.js'

const branchSwitchRoles = [UserRole.SUPER_ADMIN, UserRole.BOARD_MEMBER] as const
const financeRoles = [
  UserRole.SUPER_ADMIN,
  UserRole.BOARD_MEMBER,
  UserRole.BRANCH_ADMIN,
  UserRole.TREASURER,
] as const
const userCountAdminRoles = [
  UserRole.SUPER_ADMIN,
  UserRole.BOARD_MEMBER,
  UserRole.BRANCH_ADMIN,
] as const

const emptyToUndefined = (value: unknown) => {
  if (typeof value !== 'string') return value
  const normalized = value.trim()
  return normalized.length > 0 ? normalized : undefined
}

const summaryQuerySchema = z.object({
  branchId: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
})

function canSwitchBranch(role: UserRole) {
  return branchSwitchRoles.includes(role as (typeof branchSwitchRoles)[number])
}

function canViewFinance(role: UserRole) {
  return financeRoles.includes(role as (typeof financeRoles)[number])
}

function canViewUserCount(role: UserRole) {
  return userCountAdminRoles.includes(role as (typeof userCountAdminRoles)[number])
}

function roundCurrency(value: number) {
  return Math.round(value * 100) / 100
}

function formatMonthKey(year: number, monthIndex: number) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`
}

function formatMonthLabel(year: number, monthIndex: number) {
  const formatted = new Intl.DateTimeFormat('pt-BR', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, monthIndex, 15)))

  return formatted.replace(/\./g, '').replace(' de ', '/')
}

export async function dashboardRoutes(app: FastifyInstance) {
  app.get('/summary', { preHandler: [app.authenticate] }, async (request) => {
    const query = summaryQuerySchema.parse(request.query)
    const allowBranchSwitch = canSwitchBranch(request.user.role)
    const targetBranchId = allowBranchSwitch
      ? query.branchId || request.user.branchId
      : request.user.branchId

    const branch = await prisma.branch.findUnique({
      where: { id: targetBranchId },
      select: {
        id: true,
        name: true,
        type: true,
        city: true,
        state: true,
        isActive: true,
      },
    })

    if (!branch) {
      throw new NotFoundError('Filial')
    }

    const now = new Date()
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)
    const currentMonthIndex = now.getMonth()
    const currentYear = now.getFullYear()

    const showFinance = canViewFinance(request.user.role)
    const showTotalUsers = canViewUserCount(request.user.role)

    const sixMonthsStart = new Date(Date.UTC(currentYear, currentMonthIndex - 5, 1, 0, 0, 0, 0))
    const nextMonthStart = new Date(Date.UTC(currentYear, currentMonthIndex + 1, 1, 0, 0, 0, 0))

    const [
      branches,
      activeMembers,
      visitorsCount,
      kidsCount,
      activeMinistries,
      activeBranches,
      upcomingEventsCount,
      upcomingSchedulesCount,
      totalUsers,
      upcomingEventsRaw,
      upcomingSchedulesRaw,
      personsWithBirthDate,
      transactions,
    ] = await Promise.all([
      allowBranchSwitch
        ? prisma.branch.findMany({
            where: { isActive: true },
            select: {
              id: true,
              name: true,
              type: true,
              isActive: true,
            },
            orderBy: [{ name: 'asc' }],
          })
        : Promise.resolve([]),

      prisma.person.count({
        where: {
          branchId: targetBranchId,
          isActive: true,
          category: PersonCategory.MEMBER,
          OR: [{ member: null }, { member: { status: MemberStatus.ACTIVE } }],
        },
      }),

      prisma.person.count({
        where: {
          branchId: targetBranchId,
          isActive: true,
          category: {
            in: [
              PersonCategory.VISITOR_OCCASIONAL,
              PersonCategory.VISITOR_FREQUENT,
              PersonCategory.PROSPECTIVE_MEMBER,
            ],
          },
        },
      }),

      prisma.person.count({
        where: {
          branchId: targetBranchId,
          isActive: true,
          category: PersonCategory.KIDS_MEMBER,
          OR: [{ member: null }, { member: { status: MemberStatus.ACTIVE } }],
        },
      }),

      prisma.ministry.count({
        where: {
          branchId: targetBranchId,
          isActive: true,
        },
      }),

      prisma.branch.count({
        where: { isActive: true },
      }),

      prisma.event.count({
        where: {
          branchId: targetBranchId,
          status: EventStatus.PUBLISHED,
          startDate: { gte: startOfToday },
        },
      }),

      prisma.schedule.count({
        where: {
          branchId: targetBranchId,
          status: { not: ScheduleStatus.ARCHIVED },
          date: { gte: startOfToday },
        },
      }),

      showTotalUsers
        ? prisma.user.count({
            where: { branchId: targetBranchId },
          })
        : Promise.resolve(null),

      prisma.event.findMany({
        where: {
          branchId: targetBranchId,
          status: EventStatus.PUBLISHED,
          startDate: { gte: startOfToday },
        },
        select: {
          id: true,
          title: true,
          startDate: true,
          location: true,
          maxCapacity: true,
          registrations: {
            where: { status: RegistrationStatus.CONFIRMED },
            select: { id: true },
          },
        },
        orderBy: [{ startDate: 'asc' }],
        take: 5,
      }),

      prisma.schedule.findMany({
        where: {
          branchId: targetBranchId,
          status: { not: ScheduleStatus.ARCHIVED },
          date: { gte: startOfToday },
        },
        select: {
          id: true,
          title: true,
          date: true,
          status: true,
          serviceType: {
            select: { name: true },
          },
          slots: {
            select: {
              personId: true,
              confirmed: true,
            },
          },
        },
        orderBy: [{ date: 'asc' }],
        take: 5,
      }),

      prisma.person.findMany({
        where: {
          branchId: targetBranchId,
          isActive: true,
          birthDate: { not: null },
        },
        select: {
          id: true,
          fullName: true,
          birthDate: true,
          category: true,
        },
      }),

      showFinance
        ? prisma.transaction.findMany({
            where: {
              branchId: targetBranchId,
              date: {
                gte: sixMonthsStart,
                lt: nextMonthStart,
              },
            },
            select: {
              type: true,
              amount: true,
              date: true,
            },
          })
        : Promise.resolve([]),
    ])

    const upcomingEvents = upcomingEventsRaw.map((event) => ({
      id: event.id,
      title: event.title,
      startDate: event.startDate,
      location: event.location,
      confirmedRegistrationsCount: event.registrations.length,
      capacity: event.maxCapacity,
    }))

    const upcomingSchedules = upcomingSchedulesRaw.map((schedule) => {
      const totalSlots = schedule.slots.length
      const filledSlots = schedule.slots.filter((slot) => slot.personId !== null).length
      const confirmedSlots = schedule.slots.filter((slot) => slot.confirmed).length

      return {
        id: schedule.id,
        title: schedule.title || schedule.serviceType.name,
        date: schedule.date,
        status: schedule.status,
        serviceTypeName: schedule.serviceType.name,
        filledSlots,
        totalSlots,
        confirmedSlots,
      }
    })

    const birthdaysThisMonth = personsWithBirthDate
      .filter((person) => person.birthDate && person.birthDate.getUTCMonth() === currentMonthIndex)
      .map((person) => ({
        id: person.id,
        fullName: person.fullName,
        day: person.birthDate!.getUTCDate(),
        category: person.category,
      }))
      .sort((a, b) => a.day - b.day || a.fullName.localeCompare(b.fullName, 'pt-BR'))

    let finance: {
      currentMonth: {
        income: number
        expense: number
        balance: number
      }
      monthlySeries: Array<{
        month: string
        label: string
        income: number
        expense: number
        balance: number
      }>
    } | null = null

    if (showFinance) {
      const seriesMap = new Map<
        string,
        { month: string; label: string; income: number; expense: number; balance: number }
      >()

      for (let offset = 5; offset >= 0; offset -= 1) {
        const refDate = new Date(Date.UTC(currentYear, currentMonthIndex - offset, 1))
        const year = refDate.getUTCFullYear()
        const monthIndex = refDate.getUTCMonth()
        const key = formatMonthKey(year, monthIndex)

        seriesMap.set(key, {
          month: key,
          label: formatMonthLabel(year, monthIndex),
          income: 0,
          expense: 0,
          balance: 0,
        })
      }

      for (const tx of transactions) {
        const key = formatMonthKey(tx.date.getUTCFullYear(), tx.date.getUTCMonth())
        const entry = seriesMap.get(key)
        if (!entry) continue

        const amount = Number(tx.amount)
        if (tx.type === TransactionType.INCOME) {
          entry.income = roundCurrency(entry.income + amount)
        } else {
          entry.expense = roundCurrency(entry.expense + amount)
        }
        entry.balance = roundCurrency(entry.income - entry.expense)
      }

      const monthlySeries = Array.from(seriesMap.values())
      const currentMonthEntry = monthlySeries[monthlySeries.length - 1] ?? {
        income: 0,
        expense: 0,
        balance: 0,
      }

      finance = {
        currentMonth: {
          income: currentMonthEntry.income,
          expense: currentMonthEntry.expense,
          balance: currentMonthEntry.balance,
        },
        monthlySeries,
      }
    }

    return {
      branch,
      canSwitchBranch: allowBranchSwitch,
      branches,
      kpis: {
        activeMembers,
        visitorsCount,
        kidsCount,
        activeMinistries,
        activeBranches,
        upcomingEventsCount,
        upcomingSchedulesCount,
        totalUsers,
      },
      upcomingEvents,
      upcomingSchedules,
      birthdaysThisMonth,
      finance,
    }
  })
}
