#!/usr/bin/env node
/**
 * Gerador de script SQL (PostgreSQL / Prisma) para importação dos lançamentos
 * financeiros da tabela `cadlan` do backup legado MariaDB (`bd_pibsmj`),
 * filtrado por ano (padrão: 2026).
 *
 * Uso:
 *   node packages/database/scripts/legacy-import/generate-legacy-cadlan.mjs <caminho-backup.sql|caminho-backup.sql.gz> [--year=2026] [--include-opening-balances]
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

function cleanText(value) {
  if (value === null || value === undefined) return null
  const trimmed = String(value).replace(/\s+/g, ' ').trim()
  return trimmed.length > 0 ? trimmed : null
}

function sqlStr(value) {
  const cleaned = cleanText(value)
  if (cleaned === null) return 'NULL::text'
  return `'${cleaned.replace(/'/g, "''")}'`
}

function cleanCpf(value) {
  const digits = String(value ?? '').replace(/\D/g, '')
  return digits.length === 11 ? digits : null
}

function parseSqlDate(value) {
  const raw = cleanText(value)
  if (!raw || raw.startsWith('0000-00-00')) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null
  return raw
}

function writeSqlFile(filename, lines) {
  const fullPath = path.join(OUTPUT_DIR, filename)
  const content = lines.join('\n').replace(/\r\n/g, '\n')
  fs.writeFileSync(fullPath, content.endsWith('\n') ? content : `${content}\n`, 'utf8')
  return fullPath
}

function parseArgs(argv) {
  let backupPath = null
  let year = '2026'
  let includeOpeningBalances = false

  for (const arg of argv) {
    if (arg === '--include-opening-balances') {
      includeOpeningBalances = true
    } else if (arg.startsWith('--year=')) {
      year = arg.slice('--year='.length).trim()
    } else if (!arg.startsWith('-')) {
      backupPath = arg
    }
  }

  if (!backupPath || !/^\d{4}$/.test(year)) {
    console.error('Uso: node generate-legacy-cadlan.mjs <caminho-backup.sql|caminho-backup.sql.gz> [--year=2026] [--include-opening-balances]')
    process.exit(1)
  }

  return { backupPath, year, includeOpeningBalances }
}

function main() {
  const { backupPath, year, includeOpeningBalances } = parseArgs(process.argv.slice(2))

  fs.mkdirSync(OUTPUT_DIR, { recursive: true })
  const sql = readBackupSql(backupPath)

  const cadopeMap = new Map(
    parseInsertRows(sql, 'cadope').map((r) => [
      String(r[0]).trim(),
      {
        id: String(r[0]).trim(),
        name: cleanText(r[1]) ?? `Categoria ${r[0]}`,
        txType: norm(r[2]) === 'C' ? 'INCOME' : 'EXPENSE',
      },
    ]),
  )

  const cadminMap = new Map(
    parseInsertRows(sql, 'cadmin').map((r) => [
      String(r[0]).trim(),
      {
        id: String(r[0]).trim(),
        name: cleanText(r[1]) ?? `Ministério ${r[0]}`,
      },
    ]),
  )

  const cadmemMap = new Map(
    parseInsertRows(sql, 'cadmem').map((r) => [
      String(r[22]).trim(),
      {
        id: String(r[22]).trim(),
        fullName: cleanText(r[0]) ?? `Membro ${r[22]}`,
        cpf: cleanCpf(r[5]),
      },
    ]),
  )

  const cadlanRows = parseInsertRows(sql, 'cadlan')
  const yearRows = cadlanRows.filter((r) => {
    const date = parseSqlDate(r[3])
    return Boolean(date && date.startsWith(`${year}-`))
  })

  // Identifica linhas de SALDO INICIAL (cadope id=21)
  const openingRows = yearRows
    .filter((r) => String(r[4]).trim() === '21')
    .sort((a, b) => String(a[3]).localeCompare(String(b[3])))

  const januaryOpeningBalance = openingRows.length > 0 ? Number(openingRows[0][2]).toFixed(2) : '0.00'
  const rowsToImport = includeOpeningBalances
    ? yearRows
    : yearRows.filter((r) => String(r[4]).trim() !== '21')

  let incomeCount = 0
  let expenseCount = 0
  let incomeSum = 0
  let expenseSum = 0

  const txTuples = []
  const titheTuples = []
  const namedOfferingTuples = []

  for (const row of rowsToImport) {
    const [memIdRaw, descRaw, amountRaw, dateRaw, opeIdRaw, legacyIdRaw, minIdRaw] = row
    const legacyId = String(legacyIdRaw).trim()
    const opeId = String(opeIdRaw).trim()
    const memId = String(memIdRaw).trim()
    const minId = String(minIdRaw).trim()

    const ope = cadopeMap.get(opeId)
    if (!ope) {
      throw new Error(`Operação cadope id=${opeId} referenciada em cadlan id=${legacyId} não encontrada`)
    }

    const amountNum = Number(amountRaw)
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      throw new Error(`Valor inválido em cadlan id=${legacyId}: ${amountRaw}`)
    }

    const dateStr = parseSqlDate(dateRaw)
    if (!dateStr) {
      throw new Error(`Data inválida em cadlan id=${legacyId}: ${dateRaw}`)
    }

    const member = memId !== '0' ? cadmemMap.get(memId) : null
    if (memId !== '0' && !member) {
      throw new Error(`Membro cadmem id=${memId} referenciado em cadlan id=${legacyId} não encontrado`)
    }

    const ministry = minId !== '0' ? cadminMap.get(minId) : null
    if (minId !== '0' && !ministry) {
      throw new Error(`Ministério cadmin id=${minId} referenciado em cadlan id=${legacyId} não encontrado`)
    }

    if (ope.txType === 'INCOME') {
      incomeCount++
      incomeSum += amountNum
    } else {
      expenseCount++
      expenseSum += amountNum
    }

    const txId = `leg_tx_cadlan_${legacyId}`
    const description = cleanText(descRaw) ?? ope.name
    const notes = `[legacy_id:cadlan:${legacyId}]`

    txTuples.push(
      `  (${sqlStr(txId)}, ${sqlStr(ope.id)}, ${sqlStr(ope.name)}, ${sqlStr(ope.txType)}, ${amountNum.toFixed(2)}::numeric(15,2), '${dateStr} 00:00:00'::timestamp, ${sqlStr(description)}, ${member ? sqlStr(member.id) : 'NULL::text'}, ${member && member.cpf ? sqlStr(member.cpf) : 'NULL::text'}, ${member ? sqlStr(member.fullName) : 'NULL::text'}, ${ministry ? sqlStr(ministry.id) : 'NULL::text'}, ${ministry ? sqlStr(ministry.name) : 'NULL::text'}, ${sqlStr(notes)})`,
    )

    if (member && ope.id === '1') {
      titheTuples.push(`  ('leg_tithe_${legacyId}', ${sqlStr(txId)})`)
    } else if (member && ope.txType === 'INCOME') {
      namedOfferingTuples.push(`  ('leg_noff_${legacyId}', ${sqlStr(txId)}, ${sqlStr(ope.name)})`)
    }
  }

  const outFilename = `07_transactions_cadlan_${year}.sql`
  const lines = [
    '-- ============================================================',
    `-- ${outFilename} — Lançamentos financeiros de cadlan (${year})`,
    `-- Total em cadlan (${year}): ${yearRows.length} | Omitidos SALDO INICIAL (ope=21): ${includeOpeningBalances ? 0 : openingRows.length} | Importados: ${rowsToImport.length}`,
    `-- Resumo importado: ${incomeCount} INCOME (R$ ${incomeSum.toFixed(2)}) | ${expenseCount} EXPENSE (R$ ${expenseSum.toFixed(2)})`,
    `-- Dízimos vinculados (tithes): ${titheTuples.length} | Ofertas nominais (named_offerings): ${namedOfferingTuples.length}`,
    `-- Saldo inicial encontrado em ${year}-01-01: R$ ${januaryOpeningBalance} (usado apenas se criar Conta Principal padrão)`,
    '-- Pré-requisito: executar antes 00_run_all_cadastros.sql (branches, ministries, transaction_categories, persons).',
    '-- ATENCAO: Contem nomes/dízimos individuais (LGPD). Nao versionar este arquivo.',
    '-- ============================================================',
    '',
    'BEGIN;',
    '',
    '-- 1. Garante ao menos uma conta financeira na Matriz caso ainda não exista nenhuma',
    'WITH hq AS (',
    '  SELECT id FROM branches WHERE type = \'HEADQUARTERS\'::"BranchType" ORDER BY "createdAt" ASC LIMIT 1',
    ')',
    'INSERT INTO financial_accounts (id, "branchId", name, "initialBalance", "isActive", "createdAt")',
    `SELECT 'leg_acc_main', hq.id, 'Conta Principal (Matriz)', ${januaryOpeningBalance}::numeric(15,2), true, NOW()`,
    'FROM hq',
    'WHERE NOT EXISTS (',
    '  SELECT 1 FROM financial_accounts fa WHERE fa."branchId" = hq.id',
    ');',
    '',
    `-- 2. Importação dos lançamentos em transactions (${txTuples.length} registros)`,
    'WITH hq AS (',
    '  SELECT id FROM branches WHERE type = \'HEADQUARTERS\'::"BranchType" ORDER BY "createdAt" ASC LIMIT 1',
    '),',
    'target_acc AS (',
    '  SELECT id FROM financial_accounts',
    '  WHERE "branchId" = (SELECT id FROM hq)',
    '  ORDER BY CASE WHEN "isActive" THEN 0 ELSE 1 END, "createdAt" ASC',
    '  LIMIT 1',
    '),',
    'raw_rows (',
    '  tx_id, ope_id, ope_name, tx_type, amount_val, tx_date, description,',
    '  mem_id, mem_cpf, mem_name, min_id, min_name, notes',
    ') AS (',
    '  VALUES',
    txTuples.join(',\n'),
    ')',
    'INSERT INTO transactions (',
    '  id, "branchId", "accountId", "categoryId", type, amount, date, description,',
    '  "personId", "ministryId", "isReconciled", notes, "createdAt", "updatedAt"',
    ')',
    'SELECT',
    '  r.tx_id,',
    '  hq.id,',
    '  target_acc.id,',
    '  (',
    '    SELECT tc.id',
    '    FROM transaction_categories tc',
    "    WHERE tc.id = 'leg_cat_' || r.ope_id",
    '       OR (tc."branchId" = hq.id AND tc.type = r.tx_type::"TransactionType" AND LOWER(TRIM(tc.name)) = LOWER(TRIM(r.ope_name)))',
    "    ORDER BY CASE WHEN tc.id = 'leg_cat_' || r.ope_id THEN 0 ELSE 1 END",
    '    LIMIT 1',
    '  ),',
    '  r.tx_type::"TransactionType",',
    '  r.amount_val,',
    '  r.tx_date,',
    '  r.description,',
    '  CASE',
    '    WHEN r.mem_id IS NULL THEN NULL',
    '    ELSE (',
    '      SELECT p.id',
    '      FROM persons p',
    "      WHERE p.id = 'leg_per_' || r.mem_id",
    '         OR (r.mem_cpf IS NOT NULL AND p.cpf = r.mem_cpf)',
    '         OR LOWER(TRIM(p."fullName")) = LOWER(TRIM(r.mem_name))',
    "      ORDER BY CASE WHEN p.id = 'leg_per_' || r.mem_id THEN 0 ELSE 1 END",
    '      LIMIT 1',
    '    )',
    '  END,',
    '  CASE',
    '    WHEN r.min_id IS NULL THEN NULL',
    '    ELSE (',
    '      SELECT m.id',
    '      FROM ministries m',
    "      WHERE m.id = 'leg_min_' || r.min_id",
    '         OR (m."branchId" = hq.id AND LOWER(TRIM(m.name)) = LOWER(TRIM(r.min_name)))',
    "      ORDER BY CASE WHEN m.id = 'leg_min_' || r.min_id THEN 0 ELSE 1 END",
    '      LIMIT 1',
    '    )',
    '  END,',
    '  false,',
    '  r.notes,',
    '  NOW(),',
    '  NOW()',
    'FROM raw_rows r',
    'CROSS JOIN hq',
    'CROSS JOIN target_acc',
    'ON CONFLICT (id) DO NOTHING;',
    '',
  ]

  if (titheTuples.length > 0) {
    lines.push(
      `-- 3. Vincula dízimos em tithes (${titheTuples.length} registros)`,
      'WITH tithe_rows (tithe_id, tx_id) AS (',
      '  VALUES',
      titheTuples.join(',\n'),
      ')',
      'INSERT INTO tithes (id, "personId", "transactionId", "monthRef", amount, "branchId")',
      'SELECT',
      '  tr.tithe_id,',
      '  t."personId",',
      '  t.id,',
      "  TO_CHAR(t.date, 'YYYY-MM'),",
      '  t.amount,',
      '  t."branchId"',
      'FROM tithe_rows tr',
      'JOIN transactions t ON t.id = tr.tx_id',
      'WHERE t."personId" IS NOT NULL',
      'ON CONFLICT ("transactionId") DO NOTHING;',
      '',
    )
  }

  if (namedOfferingTuples.length > 0) {
    lines.push(
      `-- 4. Vincula ofertas nominais em named_offerings (${namedOfferingTuples.length} registros)`,
      'WITH noff_rows (noff_id, tx_id, offering_name) AS (',
      '  VALUES',
      namedOfferingTuples.join(',\n'),
      ')',
      'INSERT INTO named_offerings (id, "personId", "transactionId", "offeringName", amount, "branchId")',
      'SELECT',
      '  nr.noff_id,',
      '  t."personId",',
      '  t.id,',
      '  nr.offering_name,',
      '  t.amount,',
      '  t."branchId"',
      'FROM noff_rows nr',
      'JOIN transactions t ON t.id = nr.tx_id',
      'WHERE t."personId" IS NOT NULL',
      'ON CONFLICT ("transactionId") DO NOTHING;',
      '',
    )
  }

  lines.push('COMMIT;', '')
  writeSqlFile(outFilename, lines)

  console.log(
    JSON.stringify(
      {
        file: path.join(OUTPUT_DIR, outFilename),
        year,
        totalRowsInYear: yearRows.length,
        omittedOpeningBalances: includeOpeningBalances ? 0 : openingRows.length,
        januaryOpeningBalance: Number(januaryOpeningBalance),
        importedTransactions: rowsToImport.length,
        incomeCount,
        incomeSum: Number(incomeSum.toFixed(2)),
        expenseCount,
        expenseSum: Number(expenseSum.toFixed(2)),
        tithesCount: titheTuples.length,
        namedOfferingsCount: namedOfferingTuples.length,
      },
      null,
      2,
    ),
  )
}

main()
