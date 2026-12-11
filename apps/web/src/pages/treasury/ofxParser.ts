import type { ReconciliationEntryItem, TransactionTypeKey } from './types'

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function parseOfxAmount(value: string) {
  const raw = value.trim()
  if (!raw) return Number.NaN

  let normalized = raw.replace(/\s/g, '')
  const lastComma = normalized.lastIndexOf(',')
  const lastDot = normalized.lastIndexOf('.')

  if (lastComma >= 0 && lastDot >= 0) {
    normalized =
      lastComma > lastDot
        ? normalized.replace(/\./g, '').replace(',', '.')
        : normalized.replace(/,/g, '')
  } else if (lastComma >= 0) {
    normalized = normalized.replace(',', '.')
  }

  return Number(normalized)
}

function parseOfxDate(value: string) {
  const digits = value.replace(/\D/g, '')
  if (digits.length < 8) return ''
  const isoDate = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
  return isIsoDate(isoDate) ? isoDate : ''
}

function extractTagValue(block: string, tagName: string) {
  const closedMatch = block.match(new RegExp(`<${tagName}>([\\s\\S]*?)</${tagName}>`, 'i'))
  if (closedMatch?.[1]) return closedMatch[1].trim()

  const openMatch = block.match(new RegExp(`<${tagName}>([^\\n\\r<]+)`, 'i'))
  if (openMatch?.[1]) return openMatch[1].trim()

  return ''
}

function deriveDirection(trnType: string, amount: number): TransactionTypeKey | '' {
  if (Number.isFinite(amount)) {
    if (amount < 0) return 'EXPENSE'
    if (amount > 0) return 'INCOME'
  }

  const normalizedType = trnType.trim().toUpperCase()
  if (['DEBIT', 'PAYMENT', 'ATM', 'POS', 'FEE', 'CHECK'].includes(normalizedType)) {
    return 'EXPENSE'
  }
  if (['CREDIT', 'DEP', 'DIRECTDEP', 'INT', 'DIV'].includes(normalizedType)) {
    return 'INCOME'
  }

  return ''
}

function buildOfxDescription(block: string) {
  const name = extractTagValue(block, 'NAME')
  const memo = extractTagValue(block, 'MEMO')
  const fitId = extractTagValue(block, 'FITID')

  if (name && memo && name !== memo) return `${name} | ${memo}`.slice(0, 300)
  if (memo) return memo.slice(0, 300)
  if (name) return name.slice(0, 300)
  if (fitId) return fitId.slice(0, 300)
  return ''
}

export async function readOfxFileWithEncodingFallback(file: File) {
  const buffer = await file.arrayBuffer()
  const utf8Text = new TextDecoder('utf-8').decode(buffer)
  if (!utf8Text.includes('\ufffd')) return utf8Text

  try {
    return new TextDecoder('windows-1252').decode(buffer)
  } catch {
    return utf8Text
  }
}

export function parseOfxTransactions(input: {
  ofxText: string
  branchId: string
  accountId: string
  existingFitIds: Set<string>
  ignoredDescriptions: string[]
}) {
  const normalizedOfx = input.ofxText.replace(/\r\n/g, '\n')
  const matches = [
    ...normalizedOfx.matchAll(/<STMTTRN>([\s\S]*?)(?=<STMTTRN>|<\/BANKTRANLIST>|$)/gi),
  ]
  const ignoredSet = new Set(input.ignoredDescriptions.map((d) => d.trim()).filter(Boolean))
  const seenFitIds = new Set(input.existingFitIds)

  const rows: ReconciliationEntryItem[] = []
  let skippedImportedCount = 0
  let skippedIgnoredCount = 0

  for (const match of matches) {
    const block = match[1]
    const amount = parseOfxAmount(extractTagValue(block, 'TRNAMT'))
    if (!Number.isFinite(amount) || amount === 0) continue

    const trnType = extractTagValue(block, 'TRNTYPE')
    const date = parseOfxDate(
      extractTagValue(block, 'DTPOSTED') || extractTagValue(block, 'DTUSER'),
    )
    const name = extractTagValue(block, 'NAME')
    const memo = extractTagValue(block, 'MEMO')
    const statementDescription = buildOfxDescription(block)
    const fitId = extractTagValue(block, 'FITID').trim()

    if (
      [statementDescription, name, memo]
        .map((d) => d.trim())
        .filter(Boolean)
        .some((d) => ignoredSet.has(d))
    ) {
      skippedIgnoredCount++
      continue
    }

    if (fitId) {
      if (seenFitIds.has(fitId)) {
        skippedImportedCount++
        continue
      }
      seenFitIds.add(fitId)
    }

    const absAmount = Number(Math.abs(amount).toFixed(2))
    rows.push({
      clientRowId: `ofx-${crypto.randomUUID()}`,
      id: null,
      branchId: input.branchId,
      accountId: input.accountId,
      date: date || new Date().toISOString().slice(0, 10),
      description: '',
      amount: absAmount,
      categoryId: '',
      personId: '',
      ministryId: '',
      notes: '',
      statementDescription,
      statementDirection: deriveDirection(trnType, amount),
      statementFitId: fitId,
      splitGroupId: null,
      originalFitId: fitId || null,
      originalAmount: absAmount,
      splitVersion: 0,
      status: 'DRAFT',
      isSaved: false,
      isDirty: true,
      committedAt: null,
      committedTransactionId: null,
    })
  }

  return {
    rows,
    skippedImportedCount,
    skippedIgnoredCount,
  }
}
