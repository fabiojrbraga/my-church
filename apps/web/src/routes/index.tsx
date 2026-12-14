import { createBrowserRouter, Navigate } from 'react-router-dom'
import { AuthLayout } from '@/layouts/AuthLayout'
import { AppLayout } from '@/layouts/AppLayout'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import { LoginPage } from '@/pages/auth/LoginPage'
import { BranchesPage } from '@/pages/branches/BranchesPage'
import { DashboardPage } from '@/pages/dashboard/DashboardPage'
import { EventsPage } from '@/pages/events/EventsPage'
import { MembersPage } from '@/pages/members/MembersPage'
import { MinistriesPage } from '@/pages/ministries/MinistriesPage'
import { PixAddressesPage } from '@/pages/pix/PixAddressesPage'
import { SchedulesPage } from '@/pages/schedules/SchedulesPage'
import { AccountSettingsPage } from '@/pages/settings/AccountSettingsPage'
import { BrandingSettingsPage } from '@/pages/settings/BrandingSettingsPage'
import { TreasuryPage } from '@/pages/treasury/TreasuryPage'
import { UsersPage } from '@/pages/users/UsersPage'
import { WorshipPage } from '@/pages/worship/WorshipPage'

export const router = createBrowserRouter([
  {
    path: '/entrar',
    element: <AuthLayout />,
    children: [{ index: true, element: <LoginPage /> }],
  },
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      { path: 'dashboard', element: <DashboardPage /> },
      { path: 'eventos', element: <EventsPage /> },
      { path: 'membros', element: <MembersPage /> },
      { path: 'ministerios', element: <MinistriesPage /> },
      { path: 'escalas', element: <SchedulesPage /> },
      { path: 'escalas-musica', element: <WorshipPage /> },
      { path: 'tesouraria', element: <TreasuryPage /> },
      { path: 'filiais', element: <BranchesPage /> },
      { path: 'usuarios', element: <UsersPage /> },
      { path: 'enderecos-pix', element: <PixAddressesPage /> },
      { path: 'minha-conta', element: <AccountSettingsPage /> },
      { path: 'configuracoes', element: <BrandingSettingsPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])
