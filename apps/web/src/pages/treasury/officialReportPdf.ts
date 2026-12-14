import { api } from '@/lib/api'
import type { OfficialMonthlyReportResponse } from './operationsTypes'

function formatNumberBr(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

function formatBrDateFromIso(isoDate: string) {
  const parts = isoDate.slice(0, 10).split('-')
  if (parts.length !== 3) return isoDate
  return `${parts[2]}/${parts[1]}/${parts[0]}`
}

interface LoadedLogoImage {
  dataUrl: string
  width: number
  height: number
}

function getBrandingProxyUrl(rawUrl: string): string | null {
  if (!/^https?:\/\//i.test(rawUrl)) return null
  const apiBase = (api.defaults.baseURL ?? '/api/v1').replace(/\/$/, '')
  return `${apiBase}/branding/asset?url=${encodeURIComponent(rawUrl)}`
}

async function tryLoadSingleLogo(sourceUrl: string): Promise<LoadedLogoImage | null> {
  try {
    const resolvedUrl = /^https?:\/\//i.test(sourceUrl)
      ? sourceUrl
      : new URL(
          sourceUrl.startsWith('/') ? sourceUrl : `/${sourceUrl}`,
          window.location.origin,
        ).toString()

    const response = await fetch(resolvedUrl, { credentials: 'same-origin' })
    if (!response.ok) return null

    const blob = await response.blob()
    const objectUrl = URL.createObjectURL(blob)

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image()
        element.crossOrigin = 'anonymous'
        element.onload = () => resolve(element)
        element.onerror = () => reject(new Error('Falha ao carregar logo'))
        element.src = objectUrl
      })

      const naturalWidth = img.naturalWidth || img.width || 128
      const naturalHeight = img.naturalHeight || img.height || 128
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(naturalWidth, 256)
      canvas.height = Math.max(Math.round((naturalHeight / naturalWidth) * canvas.width), 64)

      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

      return {
        dataUrl: canvas.toDataURL('image/png'),
        width: naturalWidth,
        height: naturalHeight,
      }
    } finally {
      URL.revokeObjectURL(objectUrl)
    }
  } catch {
    return null
  }
}

async function loadFirstAvailableLogo(header: OfficialMonthlyReportResponse['header']): Promise<LoadedLogoImage | null> {
  const candidates: Array<{ url: string | null | undefined; useProxy: boolean }> = [
    { url: header.iconUrl, useProxy: true },
    { url: header.logoUrl, useProxy: true },
    { url: header.logoDarkUrl, useProxy: true },
    { url: header.branchLogoUrl, useProxy: false },
    { url: '/favicon.svg', useProxy: false },
  ]

  const tried = new Set<string>()
  for (const candidate of candidates) {
    const raw = candidate.url?.trim()
    if (!raw) continue

    const urlsToTry: string[] = []
    if (candidate.useProxy) {
      const proxyUrl = getBrandingProxyUrl(raw)
      if (proxyUrl) urlsToTry.push(proxyUrl)
    }
    urlsToTry.push(raw)

    for (const url of urlsToTry) {
      if (tried.has(url)) continue
      tried.add(url)
      const loaded = await tryLoadSingleLogo(url)
      if (loaded) return loaded
    }
  }

  return null
}

export interface OfficialPdfExportOptions {
  targetWindow?: Window | null
}

export async function generateOfficialFinancialReportPdf(
  report: OfficialMonthlyReportResponse,
  options?: OfficialPdfExportOptions,
) {
  const [{ jsPDF }, logo] = await Promise.all([
    import('jspdf'),
    loadFirstAvailableLogo(report.header),
  ])

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  })
  doc.setProperties({
    title: `Relatorio Financeiro ${report.monthRef}`,
  })

  const marginLeft = 10
  const marginRight = 200
  const contentWidth = marginRight - marginLeft // 190mm
  const pageLimitY = 276
  const orgUpper = report.header.organizationName.toUpperCase()
  const periodLine = `PERÍODO ${report.periodStart} A ${report.periodEnd}`

  const setBlackText = () => doc.setTextColor(17, 24, 39)

  const drawPageHeader = () => {
    if (logo) {
      const maxW = 18
      const maxH = 14
      const ratio = Math.min(maxW / logo.width, maxH / logo.height)
      const drawW = logo.width * ratio
      const drawH = logo.height * ratio
      try {
        doc.addImage(logo.dataUrl, 'PNG', 12, 9.5 + (maxH - drawH) / 2, drawW, drawH)
      } catch {
        // Ignora caso a imagem não possa ser incorporada
      }
    }

    setBlackText()
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10.5)
    doc.text('RELATÓRIO FINANCEIRO', 105, 13, { align: 'center' })
    doc.text(orgUpper, 105, 18, { align: 'center', maxWidth: 140 })
    doc.setFontSize(10)
    doc.text(periodLine, 105, 23, { align: 'center' })

    return 28
  }

  let y = drawPageHeader()

  const ensureSpace = (neededHeight: number, onNewPage?: () => void) => {
    if (y + neededHeight <= pageLimitY) return false
    doc.addPage()
    y = drawPageHeader()
    onNewPage?.()
    return true
  }

  // ── SALDO INICIAL ──────────────────────────────────────────
  doc.setFillColor(226, 228, 231)
  doc.rect(marginLeft, y, contentWidth, 6.5, 'F')
  setBlackText()
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.text('SALDO INICIAL', marginLeft + 1.5, y + 4.4)
  doc.text(formatNumberBr(report.openingBalance), marginRight - 1.5, y + 4.4, { align: 'right' })
  y += 9

  // ── ENTRADAS ───────────────────────────────────────────────
  const drawIncomesHeader = () => {
    setBlackText()
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('ENTRADAS', marginLeft, y + 3.5)
    doc.setDrawColor(17, 24, 39)
    doc.setLineWidth(0.5)
    doc.line(marginLeft, y + 4.8, marginRight, y + 4.8)
    y += 5.2
  }

  drawIncomesHeader()

  if (report.incomes.length === 0) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8.5)
    doc.text('Nenhuma entrada registrada no período.', marginLeft + 1.5, y + 3.8)
    doc.text(formatNumberBr(0), marginRight - 1.5, y + 3.8, { align: 'right' })
    y += 5.5
  } else {
    report.incomes.forEach((item, index) => {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.5)
      const lineHeight = 3.8

      if (item.kind === 'SYNTHETIC') {
        const catLines = doc.splitTextToSize(item.categoryName.toUpperCase(), 150) as string[]
        const rowHeight = Math.max(1, catLines.length) * lineHeight + 1.4
        ensureSpace(rowHeight, drawIncomesHeader)

        if (index % 2 === 1) {
          doc.setFillColor(229, 231, 235)
          doc.rect(marginLeft, y, contentWidth, rowHeight, 'F')
        }

        setBlackText()
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8.5)
        catLines.forEach((line, lineIdx) => {
          doc.text(line, marginLeft + 1.5, y + 3.7 + lineIdx * lineHeight)
        })
        doc.text(formatNumberBr(item.amount), marginRight - 1.5, y + 3.7, { align: 'right' })
        y += rowHeight
      } else {
        const catLines = doc.splitTextToSize(item.categoryName.toUpperCase(), 37) as string[]
        const descText = (item.description ?? '').toUpperCase()
        const descLines = doc.splitTextToSize(descText, 120) as string[]
        const maxLines = Math.max(1, catLines.length, descLines.length)
        const rowHeight = maxLines * lineHeight + 1.4
        ensureSpace(rowHeight, drawIncomesHeader)

        if (index % 2 === 1) {
          doc.setFillColor(229, 231, 235)
          doc.rect(marginLeft, y, contentWidth, rowHeight, 'F')
        }

        setBlackText()
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8.5)
        catLines.forEach((line, lineIdx) => {
          doc.text(line, marginLeft + 1.5, y + 3.7 + lineIdx * lineHeight)
        })
        descLines.forEach((line, lineIdx) => {
          doc.text(line, 50, y + 3.7 + lineIdx * lineHeight)
        })
        doc.text(formatNumberBr(item.amount), marginRight - 1.5, y + 3.7, { align: 'right' })
        y += rowHeight
      }
    })
  }

  ensureSpace(6)
  doc.setDrawColor(17, 24, 39)
  doc.setLineWidth(0.4)
  doc.line(marginLeft, y + 0.5, marginRight, y + 0.5)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.text(formatNumberBr(report.incomeTotal), marginRight - 1.5, y + 4.5, { align: 'right' })
  y += 8

  // ── SAÍDAS (EVENTUAIS E REGULARES) ─────────────────────────
  const drawExpenseSection = (
    titleBold: string,
    titleItalic: string,
    items: OfficialMonthlyReportResponse['eventualExpenses'],
    subtotal: number,
  ) => {
    const drawSectionHeader = () => {
      setBlackText()
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9)
      doc.text(titleBold, marginLeft, y + 3.5)
      const boldWidth = doc.getTextWidth(titleBold)
      doc.setFont('helvetica', 'italic')
      doc.text(titleItalic, marginLeft + boldWidth + 2, y + 3.5)
      doc.setDrawColor(17, 24, 39)
      doc.setLineWidth(0.5)
      doc.line(marginLeft, y + 4.8, marginRight, y + 4.8)
      y += 5.2
    }

    ensureSpace(12)
    drawSectionHeader()

    if (items.length === 0) {
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(8)
      doc.text('Nenhum lançamento registrado neste grupo.', marginLeft + 1.5, y + 3.7)
      doc.text(formatNumberBr(0), marginRight - 1.5, y + 3.7, { align: 'right' })
      y += 5.2
    } else {
      const lineHeight = 3.6
      items.forEach((item, index) => {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8)
        const catLines = doc.splitTextToSize(item.categoryName.toUpperCase(), 37) as string[]
        const descLines = doc.splitTextToSize(item.description.toUpperCase(), 95) as string[]
        const maxLines = Math.max(1, catLines.length, descLines.length)
        const rowHeight = maxLines * lineHeight + 1.6

        ensureSpace(rowHeight, drawSectionHeader)

        if (index % 2 === 1) {
          doc.setFillColor(229, 231, 235)
          doc.rect(marginLeft, y, contentWidth, rowHeight, 'F')
        }

        setBlackText()
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8)
        catLines.forEach((line, lineIdx) => {
          doc.text(line, 11, y + 3.6 + lineIdx * lineHeight)
        })
        doc.text(formatBrDateFromIso(item.date), 49.5, y + 3.6)
        descLines.forEach((line, lineIdx) => {
          doc.text(line, 68.5, y + 3.6 + lineIdx * lineHeight)
        })
        doc.text(item.ministryCode !== null ? String(item.ministryCode) : '-', 174, y + 3.6, {
          align: 'right',
        })
        doc.text(formatNumberBr(item.amount), marginRight - 1.5, y + 3.6, { align: 'right' })
        y += rowHeight
      })
    }

    ensureSpace(6)
    doc.setDrawColor(17, 24, 39)
    doc.setLineWidth(0.4)
    doc.line(marginLeft, y + 0.5, marginRight, y + 0.5)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text(formatNumberBr(subtotal), marginRight - 1.5, y + 4.5, { align: 'right' })
    y += 8
  }

  drawExpenseSection(
    'SAÍDAS - EVENTUAIS',
    '(ANALÍTICO)',
    report.eventualExpenses,
    report.eventualExpensesTotal,
  )

  drawExpenseSection(
    'SAÍDAS - REGULARES',
    '(ANALÍTICO)',
    report.regularExpenses,
    report.regularExpensesTotal,
  )

  // ── SALDO FINAL ────────────────────────────────────────────
  ensureSpace(10)
  doc.setFillColor(226, 228, 231)
  doc.rect(marginLeft, y, contentWidth, 6.5, 'F')
  setBlackText()
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.text('SALDO FINAL', marginLeft + 1.5, y + 4.4)
  doc.text(formatNumberBr(report.closingBalance), marginRight - 1.5, y + 4.4, { align: 'right' })
  y += 14

  // ── SAÍDAS - RESUMO POR MINISTÉRIOS ────────────────────────
  const drawMinistryHeader = () => {
    setBlackText()
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('SAÍDAS - RESUMO POR MINISTÉRIOS', marginLeft, y + 3.5)
    doc.setDrawColor(17, 24, 39)
    doc.setLineWidth(0.5)
    doc.line(marginLeft, y + 4.8, marginRight, y + 4.8)
    y += 5.2
  }

  ensureSpace(16)
  drawMinistryHeader()

  if (report.expensesByMinistry.length === 0) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8.5)
    doc.text('Nenhuma saída registrada no período.', marginLeft + 1.5, y + 3.7)
    doc.text(formatNumberBr(0), marginRight - 1.5, y + 3.7, { align: 'right' })
    y += 5.5
  } else {
    report.expensesByMinistry.forEach((item, index) => {
      const rowHeight = 5.2
      ensureSpace(rowHeight, drawMinistryHeader)

      if (index % 2 === 1) {
        doc.setFillColor(229, 231, 235)
        doc.rect(marginLeft, y, contentWidth, rowHeight, 'F')
      }

      setBlackText()
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.5)
      doc.text(item.ministryName.toUpperCase(), marginLeft + 1.5, y + 3.7, { maxWidth: 145 })
      doc.text(item.ministryCode !== null ? String(item.ministryCode) : '-', 174, y + 3.7, {
        align: 'right',
      })
      doc.text(formatNumberBr(item.total), marginRight - 1.5, y + 3.7, { align: 'right' })
      y += rowHeight
    })
  }

  ensureSpace(7)
  doc.setDrawColor(17, 24, 39)
  doc.setLineWidth(0.4)
  doc.line(marginLeft, y + 0.5, marginRight, y + 0.5)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.text('TOTAL SAÍDAS', marginLeft, y + 4.5)
  doc.text(formatNumberBr(report.totalExpenses), marginRight - 1.5, y + 4.5, { align: 'right' })

  // ── PÁGINA FINAL DE ASSINATURAS ────────────────────────────
  doc.addPage()
  drawPageHeader()

  doc.setDrawColor(17, 24, 39)
  doc.setLineWidth(0.35)
  setBlackText()

  const row1Centers = [42, 105, 168]
  report.signatures.row1.slice(0, 3).forEach((sig, idx) => {
    const cx = row1Centers[idx]
    doc.line(cx - 24, 46, cx + 24, 46)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.text(sig.label.toUpperCase(), cx, 50.5, { align: 'center' })
    if (sig.name.trim()) {
      const nameLines = doc.splitTextToSize(sig.name.trim().toUpperCase(), 48) as string[]
      nameLines.forEach((line, lineIdx) => {
        doc.text(line, cx, 54.5 + lineIdx * 3.8, { align: 'center' })
      })
    }
  })

  const row2Centers = [34, 81.5, 129, 176.5]
  report.signatures.row2.slice(0, 4).forEach((sig, idx) => {
    const cx = row2Centers[idx]
    doc.line(cx - 21, 68, cx + 21, 68)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.text(sig.label.toUpperCase(), cx, 72.5, { align: 'center' })
    if (sig.name.trim()) {
      const nameLines = doc.splitTextToSize(sig.name.trim().toUpperCase(), 42) as string[]
      nameLines.forEach((line, lineIdx) => {
        doc.text(line, cx, 76.5 + lineIdx * 3.6, { align: 'center' })
      })
    }
  })

  // ── NUMERAÇÃO DE PÁGINAS EM TODAS AS PÁGINAS ──────────────
  const totalPages = doc.getNumberOfPages()
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page)
    setBlackText()
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8.5)
    doc.text(`${page}  /  ${totalPages}`, 194, 287, { align: 'right' })
  }

  const pdfBlob = doc.output('blob')
  const blobUrl = URL.createObjectURL(pdfBlob)

  if (options?.targetWindow && !options.targetWindow.closed) {
    options.targetWindow.location.replace(blobUrl)
  } else {
    const opened = window.open(blobUrl, '_blank', 'noopener,noreferrer')
    if (!opened) {
      doc.save(`relatorio-financeiro-${report.monthRef}.pdf`)
    }
  }

  window.setTimeout(() => {
    URL.revokeObjectURL(blobUrl)
  }, 5 * 60 * 1000)
}
