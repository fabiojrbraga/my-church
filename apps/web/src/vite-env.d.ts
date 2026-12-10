/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly URL_BASE_SITE?: string
  readonly VITE_PUBLIC_SITE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

interface Window {
  __APP_CONFIG__?: {
    URL_BASE_SITE?: string
  }
}
