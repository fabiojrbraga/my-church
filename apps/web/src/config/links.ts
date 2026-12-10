function normalizeBaseUrl(raw?: string | null) {
  const trimmed = raw?.trim()
  if (!trimmed) return null
  return trimmed.replace(/\/+$/, '')
}

export function getPublicSiteBaseUrl(fallbackWebsiteUrl?: string | null) {
  const candidates = [
    typeof window !== 'undefined' ? window.__APP_CONFIG__?.URL_BASE_SITE : undefined,
    import.meta.env.URL_BASE_SITE,
    import.meta.env.VITE_PUBLIC_SITE_URL,
    fallbackWebsiteUrl,
    typeof window !== 'undefined' ? window.location.origin : undefined,
  ]

  for (const candidate of candidates) {
    const normalized = normalizeBaseUrl(candidate)
    if (normalized) return normalized
  }

  return ''
}

export function buildPublicSiteUrl(route = '/', fallbackWebsiteUrl?: string | null) {
  const baseUrl = getPublicSiteBaseUrl(fallbackWebsiteUrl)
  const trimmedRoute = route.trim()

  if (!trimmedRoute || trimmedRoute === '/') {
    return baseUrl || '/'
  }

  const normalizedRoute = trimmedRoute.startsWith('/') ? trimmedRoute : `/${trimmedRoute}`
  return `${baseUrl}${normalizedRoute}`
}
