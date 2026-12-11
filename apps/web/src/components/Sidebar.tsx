import { useEffect } from 'react'
import { NavLink } from 'react-router-dom'
import { Church, LogOut, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { useAuthStore } from '@/stores/auth.store'
import { useBranding } from '@/components/BrandingProvider'
import { navigationSections, utilityNavigationItems } from '@/config/navigation'
import { Button } from '@/components/ui/button'
import { getReadableTextColor } from '@/lib/branding'
import { cn } from '@/lib/utils'
import { labels } from '@my-church/shared'

interface SidebarProps {
  open: boolean
  onClose: () => void
  collapsed: boolean
  onToggleCollapse: () => void
}

export function Sidebar({ open, onClose, collapsed, onToggleCollapse }: SidebarProps) {
  const isCompact = collapsed && !open
  const logout = useAuthStore((s) => s.logout)
  const user = useAuthStore((s) => s.user)
  const branding = useBranding()
  const sidebarLogo = branding.logoDarkUrl ?? branding.logoUrl
  const sidebarLogoForeground = getReadableTextColor(branding.logoDarkBackgroundColor)
  const userRole = user?.role
  const visibleSections = navigationSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => !item.allowedRoles || (userRole && item.allowedRoles.includes(userRole))),
    }))
    .filter((section) => section.items.length > 0)
  const visibleUtilityItems = utilityNavigationItems.filter(
    (item) => !item.allowedRoles || (userRole && item.allowedRoles.includes(userRole)),
  )

  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden'
      return () => {
        document.body.style.overflow = ''
      }
    }

    document.body.style.overflow = ''
  }, [open])

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-sm transition-opacity duration-200 lg:hidden',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={onClose}
      />

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-sidebar-border/80 bg-sidebar/95 text-sidebar-foreground backdrop-blur-xl transition-all duration-300 lg:translate-x-0',
          isCompact ? 'w-[18rem] lg:w-[5.25rem]' : 'w-[18rem]',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div
          className={cn(
            'flex border-b border-sidebar-border/80',
            isCompact ? 'flex-col items-center gap-3 px-3 py-4' : 'items-center justify-between px-5 py-5',
          )}
        >
          <div className={cn('flex items-center', isCompact ? 'justify-center' : 'min-w-0 gap-3')}>
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-lg shadow-black/10"
              style={{ backgroundColor: branding.logoDarkBackgroundColor, color: sidebarLogoForeground }}
              title={isCompact ? branding.shortName : undefined}
            >
              {sidebarLogo ? (
                <img src={sidebarLogo} alt="" className="h-8 w-8 object-contain" />
              ) : (
                <Church className="h-5 w-5" />
              )}
            </div>
            {!isCompact && (
              <div className="min-w-0">
                <p className="truncate font-display text-lg font-semibold tracking-tight text-white">
                  {branding.shortName}
                </p>
                <p className="truncate text-xs text-sidebar-foreground">
                  {branding.slogan ?? 'ERP para gestao e operacao'}
                </p>
              </div>
            )}
          </div>

          <Button
            variant="ghost"
            size="icon"
            className="hidden shrink-0 text-sidebar-foreground hover:bg-white/10 hover:text-white lg:inline-flex"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expandir menu lateral' : 'Contrair menu lateral'}
            title={collapsed ? 'Expandir menu lateral' : 'Contrair menu lateral'}
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="text-sidebar-foreground hover:bg-white/10 hover:text-white lg:hidden"
            onClick={onClose}
            aria-label="Fechar navegacao"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className={cn('pt-4', isCompact ? 'px-2.5' : 'px-4')}>
          <div
            className={cn(
              'rounded-[1.25rem] border border-white/10 bg-white/5',
              isCompact ? 'flex justify-center p-2.5' : 'p-4',
            )}
            title={isCompact ? (user?.name ?? user?.email ?? 'Usuario') : undefined}
          >
            <div className={cn('flex items-center', isCompact ? 'justify-center' : 'gap-3')}>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-sm font-bold text-white">
                {(user?.name?.[0] ?? user?.email?.[0] ?? 'U').toUpperCase()}
              </div>
              {!isCompact && (
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{user?.name ?? user?.email}</p>
                  <p className="truncate text-xs text-sidebar-foreground">
                    {user?.role ? labels.papelUsuario[user.role as keyof typeof labels.papelUsuario] : 'Equipe'}
                  </p>
                </div>
              )}
            </div>

            {!isCompact && (
              <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3">
                <p className="text-xs leading-5 text-sidebar-foreground/80">
                  Use o menu lateral para acessar os modulos disponiveis e acompanhar a operacao.
                </p>
              </div>
            )}
          </div>
        </div>

        <nav className={cn('flex-1 overflow-y-auto px-3 py-5', isCompact ? 'space-y-3' : 'space-y-6')}>
          {visibleSections.map((section) => (
            <div key={section.title}>
              {!isCompact && (
                <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-sidebar-foreground/70">
                  {section.title}
                </p>
              )}

              <div className="space-y-1.5">
                {section.items.map(({ to, label, icon: Icon, description, status }) => (
                  <NavLink
                    key={to}
                    to={to}
                    onClick={onClose}
                    title={isCompact ? label : undefined}
                    aria-label={isCompact ? label : undefined}
                    className={({ isActive }) =>
                      cn(
                        'group flex rounded-[1.25rem] border transition-all duration-200',
                        isCompact ? 'justify-center px-2.5 py-2.5' : 'px-3.5 py-3',
                        isActive
                          ? 'border-white/10 bg-sidebar-item-active text-white shadow-lg shadow-black/10'
                          : 'border-transparent text-sidebar-foreground hover:border-white/5 hover:bg-sidebar-item-hover hover:text-white',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <div
                          className={cn(
                            'flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border transition-colors',
                            !isCompact && 'mt-0.5',
                            isActive
                              ? 'border-white/10 bg-white/10 text-white'
                              : 'border-white/5 bg-white/5 text-sidebar-foreground group-hover:text-white',
                          )}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        {!isCompact && (
                          <div className="ml-3 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold">{label}</span>
                              {status === 'planned' && (
                                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-sidebar-foreground">
                                  Preview
                                </span>
                              )}
                            </div>
                            <p className="mt-1 line-clamp-2 text-xs leading-5 text-sidebar-foreground/80">
                              {description}
                            </p>
                          </div>
                        )}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-sidebar-border/80 px-3 py-4">
          <div className="space-y-1.5">
            {visibleUtilityItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                onClick={onClose}
                title={isCompact ? label : undefined}
                aria-label={isCompact ? label : undefined}
                className={({ isActive }) =>
                  cn(
                    'flex items-center rounded-[1.1rem] text-sm font-medium transition-all duration-200',
                    isCompact ? 'justify-center px-2.5 py-3' : 'gap-3 px-3.5 py-3',
                    isActive
                      ? 'bg-sidebar-item-active text-white'
                      : 'text-sidebar-foreground hover:bg-sidebar-item-hover hover:text-white',
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!isCompact && label}
              </NavLink>
            ))}

            <button
              onClick={logout}
              title={isCompact ? 'Sair' : undefined}
              aria-label={isCompact ? 'Sair' : undefined}
              className={cn(
                'flex w-full items-center rounded-[1.1rem] text-sm font-medium text-sidebar-foreground transition-all duration-200 hover:bg-red-500/10 hover:text-red-200',
                isCompact ? 'justify-center px-2.5 py-3' : 'gap-3 px-3.5 py-3 text-left',
              )}
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {!isCompact && 'Sair'}
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}
