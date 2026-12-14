#!/usr/bin/env node
/**
 * Gerador de scripts SQL (PostgreSQL / Prisma) para importação inicial
 * dos CADASTROS do backup legado MariaDB (`bd_pibsmj`).
 *
 * Uso:
 *   node packages/database/scripts/legacy-import/generate-legacy-cadastros.mjs <caminho-backup.sql|caminho-backup.sql.gz>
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
      i++ // pula '('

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
  if (cleaned === null) return 'NULL'
  return `'${cleaned.replace(/'/g, "''")}'`
}

function sqlRawStr(value) {
  if (value === null || value === undefined) return 'NULL'
  const str = String(value).trim()
  if (!str) return 'NULL'
  return `'${str.replace(/'/g, "''")}'`
}

function slugify(value) {
  return norm(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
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

function sqlTimestamp(dateStr) {
  const parsed = parseSqlDate(dateStr)
  return parsed ? `'${parsed} 00:00:00'::timestamp` : 'NULL'
}

function mapMaritalStatus(raw) {
  const key = norm(raw)
  if (!key) return null
  if (key.startsWith('CASAD')) return 'MARRIED'
  if (key.startsWith('SOLTEIR')) return 'SINGLE'
  if (key.startsWith('VIUV')) return 'WIDOWED'
  if (key.startsWith('DIVORCIAD')) return 'DIVORCED'
  if (key.includes('UNIAO')) return 'COMMON_LAW'
  return null
}

function mapMemberStatus(ativo, motina) {
  if (norm(ativo) === 'A') return 'ACTIVE'
  const reason = norm(motina)
  if (reason.includes('FALEC')) return 'DECEASED'
  if (reason.includes('TRANSFER') || reason.includes('TRANFER')) return 'TRANSFERRED'
  return 'INACTIVE'
}

function buildPersonNotes(row) {
  const [
    , , , , , , , , , , , ,
    cadNatural,
    ,
    cadProfis,
    cadNompai,
    cadNommae,
    cadPastor,
    ,
    cadMeiadm,
    cadMotina,
    ,
    legacyId,
    ,
    cadNomfam,
    cadLocfre,
  ] = row

  const parts = [`[legacy_id:cadmem:${legacyId}]`]
  const add = (label, val) => {
    const c = cleanText(val)
    if (c) parts.push(`${label}: ${c}`)
  }

  add('Naturalidade', cadNatural)
  add('Profissão', cadProfis)
  add('Pai', cadNompai)
  add('Mãe', cadNommae)
  add('Pastor', cadPastor)
  add('Meio de admissão', cadMeiadm)
  add('Família (legado)', cadNomfam)
  add('Local frequência (legado)', cadLocfre)
  add('Motivo inatividade', cadMotina)

  return parts.join(' | ')
}

function findPersonByName(rawName, membersList) {
  const targetNorm = norm(rawName)
  if (!targetNorm) return null

  const exact = membersList.find((m) => m.normName === targetNorm)
  if (exact) return exact

  const stripConnectors = (s) =>
    s
      .split(' ')
      .filter((t) => t && !['DA', 'DE', 'DO', 'DAS', 'DOS', 'E'].includes(t))

  const targetTokens = stripConnectors(targetNorm)
  if (targetTokens.length >= 2) {
    const first = targetTokens[0]
    const last = targetTokens[targetTokens.length - 1]
    const candidates = membersList.filter((m) => {
      const mTokens = stripConnectors(m.normName)
      if (mTokens.length < 2) return false
      if (mTokens[0] !== first || mTokens[mTokens.length - 1] !== last) return false
      // Verifica tokens intermediários abreviados (ex.: "M" -> "MICHAEL")
      for (let idx = 1; idx < targetTokens.length - 1; idx++) {
        const tok = targetTokens[idx]
        const hasMatch = mTokens.slice(1, -1).some((mt) => mt === tok || mt.startsWith(tok))
        if (!hasMatch) return false
      }
      return true
    })

    if (candidates.length === 1) {
      return candidates[0]
    }
  }

  return null
}

function writeSqlFile(filename, lines) {
  const fullPath = path.join(OUTPUT_DIR, filename)
  const content = lines.join('\n').replace(/\r\n/g, '\n')
  fs.writeFileSync(fullPath, content.endsWith('\n') ? content : `${content}\n`, 'utf8')
  return fullPath
}

function main() {
  const backupArg = process.argv[2]
  if (!backupArg) {
    console.error('Uso: node generate-legacy-cadastros.mjs <caminho-backup.sql|caminho-backup.sql.gz>')
    process.exit(1)
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true })
  const sql = readBackupSql(backupArg)

  const cadminRows = parseInsertRows(sql, 'cadmin')
  const cadopeRows = parseInsertRows(sql, 'cadope')
  const cadmemRows = parseInsertRows(sql, 'cadmem')
  const cadcasRows = parseInsertRows(sql, 'cadcas')
  const caddirRows = parseInsertRows(sql, 'caddir')

  // Normaliza lista de membros para lookup posterior
  const membersData = cadmemRows.map((row) => {
    const legacyId = String(row[22]).trim()
    const fullName = cleanText(row[0]) ?? `Membro Legado ${legacyId}`
    return {
      row,
      legacyId,
      personId: `leg_per_${legacyId}`,
      memberId: `leg_mem_${legacyId}`,
      fullName,
      normName: norm(fullName),
      cpf: cleanCpf(row[5]),
      locfre: norm(row[25]),
      familyName: cleanText(row[24]),
      familyNorm: norm(row[24]),
    }
  })

  // ── 01_branches.sql ─────────────────────────────────────────
  const branchesLines = [
    '-- ============================================================',
    '-- 01_branches.sql — Filiais identificadas no sistema antigo (PostgreSQL)',
    '-- ============================================================',
    '',
    'WITH hq AS (',
    '  SELECT id',
    '  FROM branches',
    '  WHERE type = \'HEADQUARTERS\'::"BranchType"',
    '  ORDER BY "createdAt" ASC',
    '  LIMIT 1',
    ')',
    'INSERT INTO branches (id, name, type, "parentId", city, state, "isActive", "createdAt", "updatedAt")',
    'SELECT',
    "  'leg_branch_caramuru',",
    "  'Congregação Caramuru',",
    '  \'CONGREGATION\'::"BranchType",',
    '  hq.id,',
    "  'Santa Maria de Jetibá',",
    "  'ES',",
    '  true,',
    '  NOW(),',
    '  NOW()',
    'FROM hq',
    'WHERE NOT EXISTS (',
    '  SELECT 1',
    '  FROM branches b',
    "  WHERE b.id = 'leg_branch_caramuru'",
    "     OR LOWER(TRIM(b.name)) LIKE '%caramuru%'",
    ');',
  ]
  writeSqlFile('01_branches.sql', branchesLines)

  // ── 02_ministries.sql ───────────────────────────────────────
  const ministriesLines = [
    '-- ============================================================',
    '-- 02_ministries.sql — Ministérios (cadmin: ' + cadminRows.length + ' registros)',
    '-- ============================================================',
    '',
  ]
  for (const [legacyIdRaw, nameRaw] of cadminRows) {
    const legacyId = String(legacyIdRaw).trim()
    const name = cleanText(nameRaw)
    if (!name) continue
    const minId = `leg_min_${legacyId}`
    const codeNum = Number(legacyId)
    const codeSql = Number.isInteger(codeNum) && codeNum > 0 ? String(codeNum) : 'NULL'
    ministriesLines.push(
      'WITH hq AS (',
      '  SELECT id FROM branches WHERE type = \'HEADQUARTERS\'::"BranchType" ORDER BY "createdAt" ASC LIMIT 1',
      ')',
      'INSERT INTO ministries (id, "branchId", code, name, "isPublic", "isActive", "createdAt", "updatedAt")',
      `SELECT ${sqlStr(minId)}, hq.id, ${codeSql}, ${sqlStr(name)}, true, true, NOW(), NOW()`,
      'FROM hq',
      'WHERE NOT EXISTS (',
      '  SELECT 1 FROM ministries m',
      `  WHERE m.id = ${sqlStr(minId)}`,
      `     OR (m."branchId" = hq.id AND LOWER(TRIM(m.name)) = LOWER(TRIM(${sqlStr(name)})))`,
      ');',
      '',
    )
  }
  writeSqlFile('02_ministries.sql', ministriesLines)

  // ── 03_transaction_categories.sql ───────────────────────────
  const categoriesLines = [
    '-- ============================================================',
    '-- 03_transaction_categories.sql — Categorias financeiras (cadope: ' + cadopeRows.length + ' registros)',
    '-- ============================================================',
    '',
  ]
  for (const [legacyIdRaw, nameRaw, credebRaw, everegRaw, exirelRaw, exianaRaw] of cadopeRows) {
    const legacyId = String(legacyIdRaw).trim()
    const name = cleanText(nameRaw)
    if (!name) continue
    const txType = norm(credebRaw) === 'C' ? 'INCOME' : 'EXPENSE'
    const expenseGroup = norm(everegRaw) === 'R' ? 'REGULAR' : 'EVENTUAL'
    const showInOfficialReport = norm(exirelRaw) !== 'N'
    const isAnalyticalInReport = norm(exianaRaw) === 'S'
    const catId = `leg_cat_${legacyId}`

    categoriesLines.push(
      'WITH hq AS (',
      '  SELECT id FROM branches WHERE type = \'HEADQUARTERS\'::"BranchType" ORDER BY "createdAt" ASC LIMIT 1',
      ')',
      'INSERT INTO transaction_categories (id, "branchId", name, type, "expenseGroup", "showInOfficialReport", "isAnalyticalInReport")',
      `SELECT ${sqlStr(catId)}, hq.id, ${sqlStr(name)}, '${txType}'::"TransactionType", '${expenseGroup}'::"ExpenseReportGroup", ${showInOfficialReport}, ${isAnalyticalInReport}`,
      'FROM hq',
      'WHERE NOT EXISTS (',
      '  SELECT 1 FROM transaction_categories tc',
      `  WHERE tc.id = ${sqlStr(catId)}`,
      `     OR (tc."branchId" = hq.id AND tc.type = '${txType}'::"TransactionType" AND LOWER(TRIM(tc.name)) = LOWER(TRIM(${sqlStr(name)})))`,
      ');',
      '',
    )
  }
  writeSqlFile('03_transaction_categories.sql', categoriesLines)

  // ── 04_persons_and_members.sql ──────────────────────────────
  const personsLines = [
    '-- ============================================================',
    '-- 04_persons_and_members.sql — Pessoas e Membros (cadmem: ' + membersData.length + ' registros)',
    '-- ATENCAO: Contem dados pessoais (LGPD). Nao versionar este arquivo.',
    '-- ============================================================',
    '',
  ]

  for (const m of membersData) {
    const r = m.row
    const isCaramuru = m.locfre === 'CARAMURU'
    const branchCte = isCaramuru
      ? `SELECT COALESCE(
    (SELECT id FROM branches WHERE id = 'leg_branch_caramuru' OR LOWER(TRIM(name)) LIKE '%caramuru%' ORDER BY "createdAt" ASC LIMIT 1),
    (SELECT id FROM branches WHERE type = 'HEADQUARTERS'::"BranchType" ORDER BY "createdAt" ASC LIMIT 1)
  ) AS id`
      : `SELECT id FROM branches WHERE type = 'HEADQUARTERS'::"BranchType" ORDER BY "createdAt" ASC LIMIT 1`

    const cpfSql = m.cpf ? `'${m.cpf}'` : 'NULL'
    const rgSql = sqlStr(r[8])
    const birthSql = sqlTimestamp(r[2])
    const genderRaw = norm(r[23])
    const genderSql = genderRaw === 'M' || genderRaw === 'F' ? `'${genderRaw}'` : 'NULL'
    const maritalEnum = mapMaritalStatus(r[13])
    const maritalSql = maritalEnum ? `'${maritalEnum}'::"MaritalStatus"` : 'NULL'
    const nationalitySql = sqlStr(cleanText(r[10]) ?? 'Brasileiro')
    const phoneSql = sqlStr(r[4])
    const addressSql = sqlStr(r[6])
    const neighborhoodSql = sqlStr(r[9])
    const citySql = sqlStr(r[7])
    const stateRaw = cleanText(r[21])
    const stateSql = stateRaw ? sqlStr(stateRaw.toUpperCase().slice(0, 2)) : 'NULL'
    const zipSql = sqlStr(r[11])
    const isActiveSql = norm(r[1]) === 'A' ? 'true' : 'false'
    const notesSql = sqlRawStr(buildPersonNotes(r))

    const membershipDateSql = sqlTimestamp(r[3]) !== 'NULL' ? sqlTimestamp(r[3]) : 'NOW()'
    const prevChurchSql = sqlStr(r[18])
    const memberStatus = mapMemberStatus(r[1], r[20])

    const duplicateGuard = m.cpf
      ? `(p.id = ${sqlStr(m.personId)} OR p.cpf = '${m.cpf}' OR (p."branchId" = b.id AND LOWER(TRIM(p."fullName")) = LOWER(TRIM(${sqlStr(m.fullName)}))))`
      : `(p.id = ${sqlStr(m.personId)} OR (p."branchId" = b.id AND LOWER(TRIM(p."fullName")) = LOWER(TRIM(${sqlStr(m.fullName)}))))`

    const personMatchOrder = m.cpf
      ? `WHERE p.id = ${sqlStr(m.personId)} OR p.cpf = '${m.cpf}' OR LOWER(TRIM(p."fullName")) = LOWER(TRIM(${sqlStr(m.fullName)}))`
      : `WHERE p.id = ${sqlStr(m.personId)} OR LOWER(TRIM(p."fullName")) = LOWER(TRIM(${sqlStr(m.fullName)}))`

    personsLines.push(
      `-- cadmem id=${m.legacyId}`,
      `WITH target_branch AS (${branchCte})`,
      'INSERT INTO persons (',
      '  id, "branchId", "fullName", cpf, rg, "birthDate", gender, "maritalStatus",',
      '  nationality, phone, whatsapp, address, neighborhood, city, state, "zipCode",',
      '  category, "isActive", notes, "createdAt", "updatedAt"',
      ')',
      'SELECT',
      `  ${sqlStr(m.personId)}, b.id, ${sqlStr(m.fullName)}, ${cpfSql}, ${rgSql}, ${birthSql}, ${genderSql}, ${maritalSql},`,
      `  ${nationalitySql}, ${phoneSql}, ${phoneSql}, ${addressSql}, ${neighborhoodSql}, ${citySql}, ${stateSql}, ${zipSql},`,
      `  'MEMBER'::"PersonCategory", ${isActiveSql}, ${notesSql}, NOW(), NOW()`,
      'FROM target_branch b',
      `WHERE NOT EXISTS (SELECT 1 FROM persons p WHERE ${duplicateGuard});`,
      '',
      'INSERT INTO members (id, "personId", "membershipDate", "previousChurch", status, "createdAt", "updatedAt")',
      `SELECT ${sqlStr(m.memberId)}, p.id, ${membershipDateSql}, ${prevChurchSql}, '${memberStatus}'::"MemberStatus", NOW(), NOW()`,
      'FROM persons p',
      personMatchOrder,
      `ORDER BY CASE WHEN p.id = ${sqlStr(m.personId)} THEN 0 ELSE 1 END`,
      'LIMIT 1',
      'ON CONFLICT ("personId") DO NOTHING;',
      '',
    )
  }
  writeSqlFile('04_persons_and_members.sql', personsLines)

  // ── 05_families_and_relationships.sql ───────────────────────
  const familyGroups = new Map()
  for (const m of membersData) {
    if (!m.familyNorm || !m.familyName) continue
    const slug = slugify(m.familyName)
    if (!slug) continue
    if (!familyGroups.has(slug)) {
      familyGroups.set(slug, {
        familyId: `leg_fam_${slug}`,
        displayName: `Família ${m.familyName}`,
        members: [],
      })
    }
    familyGroups.get(slug).members.push(m)
  }

  const spousePairs = []
  let partialMarriages = 0
  let unmatchedMarriages = 0

  for (const row of cadcasRows) {
    const [, husbandRaw, wifeRaw, dateRaw] = row
    const husband = findPersonByName(husbandRaw, membersData)
    const wife = findPersonByName(wifeRaw, membersData)
    if (husband && wife && husband.personId !== wife.personId) {
      spousePairs.push({
        husband,
        wife,
        weddingDate: parseSqlDate(dateRaw),
      })
    } else if (husband || wife) {
      partialMarriages++
    } else {
      unmatchedMarriages++
    }
  }

  const famLines = [
    '-- ============================================================',
    `-- 05_families_and_relationships.sql — Famílias (${familyGroups.size} grupos) e Casamentos (${spousePairs.length} casais completos em cadmem)`,
    `-- Observacao cadcas (84 total): ${spousePairs.length} ambos em cadmem | ${partialMarriages} apenas 1 conjuge em cadmem | ${unmatchedMarriages} nenhum encontrado`,
    '-- ATENCAO: Contem vinculos pessoais (LGPD). Nao versionar este arquivo.',
    '-- ============================================================',
    '',
  ]

  for (const [slug, group] of familyGroups.entries()) {
    famLines.push(
      `INSERT INTO families (id, name, "createdAt")`,
      `VALUES (${sqlStr(group.familyId)}, ${sqlStr(group.displayName)}, NOW())`,
      'ON CONFLICT (id) DO NOTHING;',
    )
    for (const m of group.members) {
      const fmId = `leg_fammem_${slug}_${m.legacyId}`
      famLines.push(
        'INSERT INTO family_members (id, "familyId", "personId", relationship, "isPrimary")',
        `SELECT ${sqlStr(fmId)}, ${sqlStr(group.familyId)}, p.id, 'OTHER'::"FamilyRelationship", false`,
        'FROM persons p',
        `WHERE p.id = ${sqlStr(m.personId)} OR LOWER(TRIM(p."fullName")) = LOWER(TRIM(${sqlStr(m.fullName)}))`,
        `ORDER BY CASE WHEN p.id = ${sqlStr(m.personId)} THEN 0 ELSE 1 END`,
        'LIMIT 1',
        'ON CONFLICT ("familyId", "personId") DO NOTHING;',
      )
    }
    famLines.push('')
  }

  famLines.push('-- Vínculos conjugais recíprocos (cadcas -> person_relationships SPOUSE_OF)')
  for (const pair of spousePairs) {
    const notesSql = pair.weddingDate ? `'Casamento: ${pair.weddingDate}'` : 'NULL'
    const idForward = `leg_rel_${pair.husband.legacyId}_${pair.wife.legacyId}`
    const idReverse = `leg_rel_${pair.wife.legacyId}_${pair.husband.legacyId}`

    const emitSpouseInsert = (relId, source, target) => {
      famLines.push(
        'WITH src AS (',
        `  SELECT id FROM persons WHERE id = ${sqlStr(source.personId)} OR LOWER(TRIM("fullName")) = LOWER(TRIM(${sqlStr(source.fullName)})) ORDER BY CASE WHEN id = ${sqlStr(source.personId)} THEN 0 ELSE 1 END LIMIT 1`,
        '), tgt AS (',
        `  SELECT id FROM persons WHERE id = ${sqlStr(target.personId)} OR LOWER(TRIM("fullName")) = LOWER(TRIM(${sqlStr(target.fullName)})) ORDER BY CASE WHEN id = ${sqlStr(target.personId)} THEN 0 ELSE 1 END LIMIT 1`,
        ')',
        'INSERT INTO person_relationships (id, "sourcePersonId", "targetPersonId", type, notes, "createdAt", "updatedAt")',
        `SELECT ${sqlStr(relId)}, src.id, tgt.id, 'SPOUSE_OF'::"PersonRelationshipType", ${notesSql}, NOW(), NOW()`,
        'FROM src, tgt',
        'WHERE src.id <> tgt.id',
        'ON CONFLICT ("sourcePersonId", "targetPersonId", type) DO NOTHING;',
      )
    }

    emitSpouseInsert(idForward, pair.husband, pair.wife)
    emitSpouseInsert(idReverse, pair.wife, pair.husband)
    famLines.push('')
  }

  writeSqlFile('05_families_and_relationships.sql', famLines)

  // ── 06_board_members.sql ────────────────────────────────────
  const ensureBoardRoleEnumSql = [
    'ALTER TYPE "BoardRole" ADD VALUE IF NOT EXISTS \'SECOND_VICE_PRESIDENT\';',
    'ALTER TYPE "BoardRole" ADD VALUE IF NOT EXISTS \'SECOND_SECRETARY\';',
    'ALTER TYPE "BoardRole" ADD VALUE IF NOT EXISTS \'SECOND_TREASURER\';',
  ]

  const boardLines = [
    '-- ============================================================',
    '-- 06_board_members.sql — Diretoria (caddir)',
    '-- ATENCAO: Contem vinculos pessoais (LGPD). Nao versionar este arquivo.',
    '-- ============================================================',
    '',
    ...ensureBoardRoleEnumSql,
    '',
  ]

  let matchedBoardCount = 0
  if (caddirRows.length > 0) {
    const caddir = caddirRows[0]
    const vigenciaRaw = cleanText(caddir[14]) ?? '2027'
    const vigenciaYear = /^\d{4}$/.test(vigenciaRaw) ? Number(vigenciaRaw) : 2027
    const startDate = `${vigenciaYear - 1}-01-01 00:00:00`
    const endDate = `${vigenciaYear}-12-31 23:59:59`

    const roleSlots = [
      { idx: 1, role: 'PRESIDENT', label: 'Presidente' },
      { idx: 2, role: 'VICE_PRESIDENT', label: '1o Vice-Presidente' },
      { idx: 3, role: 'SECOND_VICE_PRESIDENT', label: '2o Vice-Presidente' },
      { idx: 4, role: 'SECRETARY', label: '1o Secretario(a)' },
      { idx: 5, role: 'SECOND_SECRETARY', label: '2o Secretario(a)' },
      { idx: 6, role: 'TREASURER', label: '1o Tesoureiro' },
      { idx: 7, role: 'SECOND_TREASURER', label: '2o Tesoureiro' },
      { idx: 8, role: 'FISCAL_COUNCIL', label: 'Conselho Fiscal 1' },
      { idx: 9, role: 'FISCAL_COUNCIL', label: 'Conselho Fiscal 2' },
      { idx: 10, role: 'FISCAL_COUNCIL', label: 'Conselho Fiscal 3' },
      { idx: 11, role: 'FISCAL_COUNCIL', label: 'Conselho Fiscal Vogal' },
      { idx: 12, role: 'BOARD_MEMBER', label: 'Diretoria EBD 1' },
      { idx: 13, role: 'BOARD_MEMBER', label: 'Diretoria EBD 2' },
    ]

    for (const slot of roleSlots) {
      const rawName = cleanText(caddir[slot.idx])
      if (!rawName) continue
      const person = findPersonByName(rawName, membersData)
      if (!person) {
        throw new Error(`Não foi possível localizar membro de diretoria em cadmem: ${rawName} (${slot.label})`)
      }
      matchedBoardCount++
      const bmId = `leg_bm_${slot.idx}_${person.legacyId}`

      boardLines.push(
        `-- ${slot.label}`,
        'WITH hq AS (',
        '  SELECT id FROM branches WHERE type = \'HEADQUARTERS\'::"BranchType" ORDER BY "createdAt" ASC LIMIT 1',
        '), target_person AS (',
        `  SELECT id FROM persons WHERE id = ${sqlStr(person.personId)} OR LOWER(TRIM("fullName")) = LOWER(TRIM(${sqlStr(person.fullName)})) ORDER BY CASE WHEN id = ${sqlStr(person.personId)} THEN 0 ELSE 1 END LIMIT 1`,
        ')',
        'INSERT INTO board_members (id, "personId", "branchId", role, "startDate", "endDate", "isActive", "createdAt")',
        `SELECT ${sqlStr(bmId)}, target_person.id, hq.id, '${slot.role}'::"BoardRole", '${startDate}'::timestamp, '${endDate}'::timestamp, true, NOW()`,
        'FROM hq, target_person',
        'WHERE NOT EXISTS (',
        '  SELECT 1 FROM board_members bm',
        `  WHERE bm."personId" = target_person.id AND bm."branchId" = hq.id AND bm.role = '${slot.role}'::"BoardRole" AND bm."isActive" = true`,
        ');',
        '',
      )
    }
  }
  writeSqlFile('06_board_members.sql', boardLines)

  // ── 08_update_report_metadata.sql ───────────────────────────
  const metadataLines = [
    '-- ============================================================',
    '-- 08_update_report_metadata.sql — Atualiza códigos de ministérios e flags de relatório oficial',
    '-- Útil quando 02_ministries.sql / 03_transaction_categories.sql já foram importados anteriormente.',
    '-- ============================================================',
    '',
  ]

  for (const [legacyIdRaw, nameRaw] of cadminRows) {
    const legacyId = String(legacyIdRaw).trim()
    const name = cleanText(nameRaw)
    const codeNum = Number(legacyId)
    if (!name || !Number.isInteger(codeNum) || codeNum <= 0) continue
    const minId = `leg_min_${legacyId}`
    metadataLines.push(
      'UPDATE ministries',
      `SET code = ${codeNum}, "updatedAt" = NOW()`,
      `WHERE id = ${sqlStr(minId)} OR LOWER(TRIM(name)) = LOWER(TRIM(${sqlStr(name)}));`,
    )
  }
  metadataLines.push('')

  for (const [legacyIdRaw, nameRaw, credebRaw, everegRaw, exirelRaw, exianaRaw] of cadopeRows) {
    const legacyId = String(legacyIdRaw).trim()
    const name = cleanText(nameRaw)
    if (!name) continue
    const txType = norm(credebRaw) === 'C' ? 'INCOME' : 'EXPENSE'
    const expenseGroup = norm(everegRaw) === 'R' ? 'REGULAR' : 'EVENTUAL'
    const showInOfficialReport = norm(exirelRaw) !== 'N'
    const isAnalyticalInReport = norm(exianaRaw) === 'S'
    const catId = `leg_cat_${legacyId}`

    metadataLines.push(
      'UPDATE transaction_categories',
      `SET "expenseGroup" = '${expenseGroup}'::"ExpenseReportGroup", "showInOfficialReport" = ${showInOfficialReport}, "isAnalyticalInReport" = ${isAnalyticalInReport}`,
      `WHERE id = ${sqlStr(catId)} OR (type = '${txType}'::"TransactionType" AND LOWER(TRIM(name)) = LOWER(TRIM(${sqlStr(name)})));`,
    )
  }
  metadataLines.push(
    '',
    '-- Garante novos valores no enum BoardRole e distingue 2o Vice-Presidente, 2o Secretario(a) e 2o Tesoureiro',
    ...ensureBoardRoleEnumSql,
    'UPDATE board_members SET role = \'SECOND_VICE_PRESIDENT\'::"BoardRole" WHERE id LIKE \'leg_bm_3_%\';',
    'UPDATE board_members SET role = \'SECOND_SECRETARY\'::"BoardRole" WHERE id LIKE \'leg_bm_5_%\';',
    'UPDATE board_members SET role = \'SECOND_TREASURER\'::"BoardRole" WHERE id LIKE \'leg_bm_7_%\';',
    '',
  )
  writeSqlFile('08_update_report_metadata.sql', metadataLines)

  // ── 00_run_all_cadastros.sql ────────────────────────────────
  const orderedFiles = [
    '01_branches.sql',
    '02_ministries.sql',
    '03_transaction_categories.sql',
    '04_persons_and_members.sql',
    '05_families_and_relationships.sql',
    '06_board_members.sql',
    '08_update_report_metadata.sql',
  ]

  const combinedLines = [
    '-- ============================================================',
    '-- 00_run_all_cadastros.sql — Script único de importação de CADASTROS',
    '-- Banco destino: PostgreSQL (MyChurch)',
    '-- ============================================================',
    '',
    '-- Executa fora da transação (exigido pelo PostgreSQL antes de referenciar os novos valores)',
    ...ensureBoardRoleEnumSql,
    '',
    'BEGIN;',
    '',
  ]

  for (const f of orderedFiles) {
    const content = fs
      .readFileSync(path.join(OUTPUT_DIR, f), 'utf8')
      .split('\n')
      .filter((line) => !line.startsWith('ALTER TYPE "BoardRole" ADD VALUE'))
      .join('\n')
      .trim()
    combinedLines.push(content, '')
  }

  combinedLines.push('COMMIT;', '')
  writeSqlFile('00_run_all_cadastros.sql', combinedLines)

  console.log(
    JSON.stringify(
      {
        outputDir: OUTPUT_DIR,
        counts: {
          branchesCreated: 1,
          ministries: cadminRows.length,
          transactionCategories: cadopeRows.length,
          personsAndMembers: membersData.length,
          familyGroups: familyGroups.size,
          spousePairsMatched: spousePairs.length,
          spousePairsPartial: partialMarriages,
          spousePairsUnmatched: unmatchedMarriages,
          boardMembers: matchedBoardCount,
        },
        files: ['00_run_all_cadastros.sql', ...orderedFiles],
      },
      null,
      2,
    ),
  )
}

main()
