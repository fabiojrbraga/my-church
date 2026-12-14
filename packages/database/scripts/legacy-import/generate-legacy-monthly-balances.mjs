#!/usr/bin/env node
/**
 * Gerador de script SQL (PostgreSQL / Prisma) para configurar o saldo inicial da conta
 * e gravar/atualizar os saldos iniciais e fechamentos mensais (`monthly_reports`) a partir
 * do backup legado (`cadlan` + `cadope`).
 *
 * Uso:
 *   node packages/database/scripts/legacy-import/generate-legacy-monthly-balances.mjs <caminho-backup.sql|caminho-backup.sql.gz> [--year=2026] [--through-month=2026-11]
 */

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const OUTPUT_DIR = path.join(__dirname, 'generated')

function readBackupSql(inputPath) {
  const absPath = path.resolve(inputPath)
  if (!fs.existsSync(absPath)) {
    throw new Error(`Arquivo de backup não encontrado: ${absPath}`)
  }
  const raw = fs.readFileSync(absPath)
  const isGzip = absPath.toLowerCase().endsWith('.gz') || (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b)
  return (isGzip ? zlib.gunzipSync(raw) : raw).toString('utf8')
}

function parseInsertRows(sql, tableName) {
  const insRegex = new RegExp(`INSERT INTO\\s+\`?${tableName}\`?\\s*(?:\\([^)]*\\)\\s*)?VALUES\\s+([\\s\\S]*?);\\r?\\n`, 'gi')
  const rows = []
  let match

  while ((match = insRegex.exec(sql)) !== null) {
    const s = match[1]
    let i = 0
    const n = s.length

    while (i < n) {
      while (i < n && s[i] !== '(') i++
      if (i >= n) break
      i++

      const row = []
      while (i < n) {
        while (i < n && /\s/.test(s[i])) i++
        if (s[i] === "'") {
          i++
          let value = ''
          while (i < n) {
            if (s[i] === '\\') {
              i++
              if (i < n) {
                const esc = s[i]
                if (esc === 'n') value += '\n'
                else if (esc === 'r') value += '\r'
                else if (esc === 't') value += '\t'
                else if (esc === '0') value += ''
                else value += esc
                i++
              }
            } else if (s[i] === "'") {
              if (s[i + 1] === "'") {
                value += "'"
                i += 2
              } else {
                i++
                break
              }
            } else {
              value += s[i++]
            }
          }
          row.push(value)
        } else {
          let token = ''
          while (i < n && s[i] !== ',' && s[i] !== ')') {
            token += s[i++]
          }
          token = token.trim()
          row.push(token.toUpperCase() === 'NULL' ? null : token)
        }

        while (i < n && /\s/.test(s[i])) i++
        if (s[i] === ',') {
          i++
          continue
        }
        if (s[i] === ')') {
          i++
          break
        }
      }
      rows.push(row)
    }
  }

  return rows
}

function norm(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

function roundCurrency(value) {
  return Number(value.toFixed(2))
}

function lastDayOfMonthIso(monthRef) {
  const [yStr, mStr] = monthRef.split('-')
  const end = new Date(Date.UTC(Number(yStr), Number(mStr), 0, 23, 59, 59))
  return end.toISOString().slice(0, 19).replace('T', ' ')
}

function parseArgs(argv) {
  let backupPath = null
  let year = '2026'
  let throughMonth = null

  for (const arg of argv) {
    if (arg.startsWith('--year=')) {
      year = arg.slice('--year='.length).trim()
    } else if (arg.startsWith('--through-month=')) {
      throughMonth = arg.slice('--through-month='.length).trim()
    } else if (!arg.startsWith('-')) {
      backupPath = arg
    }
  }

  if (!backupPath || !/^\d{4}$/.test(year)) {
    console.error('Uso: node generate-legacy-monthly-balances.mjs <caminho-backup.sql|caminho-backup.sql.gz> [--year=2026] [--through-month=2026-11]')
    process.exit(1)
  }

  return { backupPath, year, throughMonth }
}

function writeSqlFile(filename, lines) {
  const fullPath = path.join(OUTPUT_DIR, filename)
  const content = lines.join('\n').replace(/\r\n/g, '\n')
  fs.writeFileSync(fullPath, content.endsWith('\n') ? content : `${content}\n`, 'utf8')
  return fullPath
}

function main() {
  const { backupPath, year, throughMonth: requestedThroughMonth } = parseArgs(process.argv.slice(2))

  fs.mkdirSync(OUTPUT_DIR, { recursive: true })
  const sql = readBackupSql(backupPath)

  const cadopeMap = new Map(
    parseInsertRows(sql, 'cadope').map((r) => [
      String(r[0]).trim(),
      {
        id: String(r[0]).trim(),
        credeb: norm(r[2]),
        showInOfficialReport: norm(r[4]) !== 'N',
      },
    ]),
  )

  const cadlanRows = parseInsertRows(sql, 'cadlan').filter((r) =>
    String(r[3] ?? '').trim().startsWith(`${year}-`),
  )

  const monthsSet = new Set(cadlanRows.map((r) => String(r[3]).trim().slice(0, 7)))
  const sortedMonths = [...monthsSet].sort()
  if (sortedMonths.length === 0) {
    throw new Error(`Nenhum lançamento encontrado em cadlan para o ano ${year}`)
  }

  const effectiveThroughMonth =
    requestedThroughMonth ||
    (sortedMonths.length > 1 ? sortedMonths[sortedMonths.length - 2] : sortedMonths[0])

  const firstMonthRows = cadlanRows.filter((r) => String(r[3]).trim().startsWith(sortedMonths[0]))
  const firstOpeningRow = firstMonthRows.find((r) => String(r[4]).trim() === '21')
  const baseInitialBalance = firstOpeningRow ? roundCurrency(Number(firstOpeningRow[2])) : 0

  let runningBalance = baseInitialBalance
  const monthlySummaries = []

  for (const monthRef of sortedMonths) {
    if (monthRef > effectiveThroughMonth) break

    const monthRows = cadlanRows.filter((r) => String(r[3]).trim().startsWith(monthRef))
    const legacyOpeningRow = monthRows.find((r) => String(r[4]).trim() === '21')
    const legacyOpening = legacyOpeningRow ? roundCurrency(Number(legacyOpeningRow[2])) : null

    if (legacyOpening !== null && Math.abs(runningBalance - legacyOpening) >= 0.01) {
      throw new Error(
        `Divergência de saldo inicial em ${monthRef}: calculado=${runningBalance.toFixed(2)}, legado=${legacyOpening.toFixed(2)}`,
      )
    }

    let incomeTotal = 0
    let expenseTotal = 0
    for (const row of monthRows) {
      const opeId = String(row[4]).trim()
      if (opeId === '21') continue
      const ope = cadopeMap.get(opeId)
      if (!ope || !ope.showInOfficialReport) continue
      const amount = Number(row[2])
      if (ope.credeb === 'C') incomeTotal += amount
      else expenseTotal += amount
    }

    const openingBalance = roundCurrency(runningBalance)
    const roundedIncome = roundCurrency(incomeTotal)
    const roundedExpense = roundCurrency(expenseTotal)
    const balance = roundCurrency(roundedIncome - roundedExpense)
    const closingBalance = roundCurrency(openingBalance + balance)

    monthlySummaries.push({
      monthRef,
      openingBalance,
      incomeTotal: roundedIncome,
      expenseTotal: roundedExpense,
      balance,
      closingBalance,
      legacyValidated: legacyOpening !== null,
    })

    runningBalance = closingBalance
  }

  const outFilename = `09_monthly_opening_balances_${year}.sql`
  const valueTuples = monthlySummaries.map(
    (m) =>
      `  ('leg_rep_${m.monthRef}', '${m.monthRef}', ${m.openingBalance.toFixed(2)}::numeric(15,2), ${m.incomeTotal.toFixed(2)}::numeric(15,2), ${m.expenseTotal.toFixed(2)}::numeric(15,2), ${m.balance.toFixed(2)}::numeric(15,2), ${m.closingBalance.toFixed(2)}::numeric(15,2), '${lastDayOfMonthIso(m.monthRef)}'::timestamp, 'Importado do sistema antigo (cadlan ${m.monthRef})')`,
  )

  const lines = [
    '-- ============================================================',
    `-- ${outFilename} — Saldo inicial da conta + fechamentos mensais (${sortedMonths[0]} a ${effectiveThroughMonth})`,
    `-- Saldo inicial base (${sortedMonths[0]}-01): R$ ${baseInitialBalance.toFixed(2)}`,
    `-- Meses consolidados em monthly_reports: ${monthlySummaries.length} (saldo final em ${effectiveThroughMonth}: R$ ${runningBalance.toFixed(2)})`,
    '-- Banco destino: PostgreSQL (MyChurch)',
    '-- ============================================================',
    '',
    'BEGIN;',
    '',
    '-- 1. Garante a conta principal na Matriz caso ainda nao exista',
    'WITH hq AS (',
    '  SELECT id FROM branches WHERE type = \'HEADQUARTERS\'::"BranchType" ORDER BY "createdAt" ASC LIMIT 1',
    ')',
    'INSERT INTO financial_accounts (id, "branchId", name, "initialBalance", "isActive", "createdAt")',
    `SELECT 'leg_acc_main', hq.id, 'Conta Principal (Matriz)', ${baseInitialBalance.toFixed(2)}::numeric(15,2), true, NOW()`,
    'FROM hq',
    'WHERE NOT EXISTS (',
    '  SELECT 1 FROM financial_accounts fa WHERE fa."branchId" = hq.id',
    ');',
    '',
    `-- 2. Define o saldo inicial (${baseInitialBalance.toFixed(2)}) na primeira conta ativa da Matriz`,
    'WITH hq AS (',
    '  SELECT id FROM branches WHERE type = \'HEADQUARTERS\'::"BranchType" ORDER BY "createdAt" ASC LIMIT 1',
    '),',
    'first_acc AS (',
    '  SELECT id FROM financial_accounts',
    '  WHERE "branchId" = (SELECT id FROM hq)',
    '  ORDER BY CASE WHEN "isActive" THEN 0 ELSE 1 END, "createdAt" ASC',
    '  LIMIT 1',
    ')',
    'UPDATE financial_accounts',
    `SET "initialBalance" = ${baseInitialBalance.toFixed(2)}::numeric(15,2)`,
    'WHERE id = (SELECT id FROM first_acc);',
    '',
    '-- 3. Grava/atualiza os fechamentos mensais em monthly_reports (com openingBalance e closingBalance)',
    'WITH hq AS (',
    '  SELECT id FROM branches WHERE type = \'HEADQUARTERS\'::"BranchType" ORDER BY "createdAt" ASC LIMIT 1',
    '),',
    'report_rows (',
    '  id, month_ref, opening_balance, income_total, expense_total, balance, closing_balance, closed_at, notes',
    ') AS (',
    '  VALUES',
    valueTuples.join(',\n'),
    ')',
    'INSERT INTO monthly_reports (',
    '  id, "branchId", "monthRef", "openingBalance", "incomeTotal", "expenseTotal",',
    '  balance, "closingBalance", "closedAt", notes, "createdAt"',
    ')',
    'SELECT',
    '  r.id,',
    '  hq.id,',
    '  r.month_ref,',
    '  r.opening_balance,',
    '  r.income_total,',
    '  r.expense_total,',
    '  r.balance,',
    '  r.closing_balance,',
    '  r.closed_at,',
    '  r.notes,',
    '  NOW()',
    'FROM report_rows r',
    'CROSS JOIN hq',
    'ON CONFLICT ("branchId", "monthRef") DO UPDATE SET',
    '  "openingBalance" = EXCLUDED."openingBalance",',
    '  "incomeTotal" = EXCLUDED."incomeTotal",',
    '  "expenseTotal" = EXCLUDED."expenseTotal",',
    '  balance = EXCLUDED.balance,',
    '  "closingBalance" = EXCLUDED."closingBalance",',
    '  "closedAt" = COALESCE(monthly_reports."closedAt", EXCLUDED."closedAt"),',
    '  notes = COALESCE(monthly_reports.notes, EXCLUDED.notes);',
    '',
    'COMMIT;',
    '',
  ]

  writeSqlFile(outFilename, lines)

  console.log(
    JSON.stringify(
      {
        file: path.join(OUTPUT_DIR, outFilename),
        year,
        baseInitialBalance,
        throughMonth: effectiveThroughMonth,
        monthsCount: monthlySummaries.length,
        months: monthlySummaries,
      },
      null,
      2,
    ),
  )
}

main()
