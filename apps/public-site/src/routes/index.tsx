import { createBrowserRouter, Navigate } from 'react-router-dom'
import { PublicEventDetailPage } from '@/pages/events/PublicEventDetailPage'
import { PublicEventsPage } from '@/pages/events/PublicEventsPage'
import { PublicHomePage } from '@/pages/home/PublicHomePage'
import { PublicPixPage } from '@/pages/pix/PublicPixPage'

export const router = createBrowserRouter([
  { path: '/', element: <PublicHomePage /> },
  { path: '/eventos', element: <PublicEventsPage /> },
  { path: '/eventos/:id', element: <PublicEventDetailPage /> },
  { path: '/pix', element: <PublicPixPage /> },
  { path: '*', element: <Navigate to="/" replace /> },
])
