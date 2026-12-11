import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Sidebar } from '@/components/Sidebar'
import { Header } from '@/components/Header'
import { cn } from '@/lib/utils'

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'my_church_sidebar_collapsed_v1'

export function AppLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true'
    } catch {
      return false
    }
  })

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(sidebarCollapsed))
    } catch {
      // Ignora erro de armazenamento local (ex.: modo privado)
    }
  }, [sidebarCollapsed])

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-app-radial opacity-80" />

      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
      />

      <div
        className={cn(
          'min-h-screen transition-[padding] duration-300',
          sidebarCollapsed ? 'lg:pl-[5.25rem]' : 'lg:pl-[18rem]',
        )}
      >
        <Header onOpenSidebar={() => setSidebarOpen(true)} />

        <main className="px-4 pb-6 pt-4 sm:px-6 sm:pb-8 sm:pt-5 lg:px-8">
          <div
            className={cn(
              'mx-auto flex w-full flex-col gap-6 animate-fade-in',
              sidebarCollapsed ? 'max-w-[96rem]' : 'max-w-7xl',
            )}
          >
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
