import { labels } from '@my-church/shared'
import type { ReconciliationEntryItem, TreasuryLookupsResponse } from './types'

function escapeCsvCell(value: string | number | null | undefined) {
  const str = value === null || value === undefined ? '' : String(value)
  return `"${str.replace(/"/g, '""')}"`
}

export function exportReconciliationCsv(
  rows: ReconciliationEntryItem[],
  lookups: TreasuryLookupsResponse | undefined,
  accountName: string,
) {
  const categoryMap = new Map((lookups?.categories ?? []).map((c) => [c.id, c]))
  const memberMap = new Map((lookups?.members ?? []).map((m) => [m.id, m.fullName]))
  const ministryMap = new Map((lookups?.ministries ?? []).map((m) => [m.id, m.name]))

  const header = [
    'Data',
    'Descricao Extrato',
    'Tipo (E/S)',
    'Descricao Lancamento',
    'Valor (R$)',
    'Categoria',
    'Membro',
    'Ministerio',
    'Status',
    'FITID',
  ]

  const csvRows = rows.map((row) => {
    const category = row.categoryId ? categoryMap.get(row.categoryId) : undefined
    const direction = row.statementDirection || category?.type || ''

    return [
      row.date,
      row.statementDescription,
      direction === 'INCOME' ? 'Entrada' : direction === 'EXPENSE' ? 'Saida' : '',
      row.description,
      row.amount === '' ? '' : Number(row.amount).toFixed(2),
      category?.name ?? '',
      row.personId ? (memberMap.get(row.personId) ?? '') : '',
      row.ministryId ? (ministryMap.get(row.ministryId) ?? '') : '',
      row.status === 'COMMITTED'
        ? labels.statusLancamentoConciliacao.COMMITTED
        : row.isSaved
          ? labels.statusLancamentoConciliacao.READY
          : 'Nao salvo',
      row.statementFitId,
    ]
  })

  const csvContent =
    '\uFEFF' + [header, ...csvRows].map((r) => r.map(escapeCsvCell).join(';')).join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const slug = accountName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')

  const link = document.createElement('a')
  link.href = url
  link.download = `conciliacao-${slug || 'conta'}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
