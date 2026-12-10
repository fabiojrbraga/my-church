export interface PublicEventImage {
  id: string
  url: string
  caption: string | null
  order: number
}

export interface PublicEventPix {
  id: string
  identifier: string
  purpose: string
  copyPasteCode: string
  expiresAt: string | null
}

export interface PublicEventRecord {
  id: string
  title: string
  description: string | null
  location: string | null
  startDate: string
  endDate: string | null
  coverImageUrl: string | null
  status: string
  maxCapacity: number | null
  registrationFee: number | null
  requiresRegistration: boolean
  registrationDeadline: string | null
  isRegistrationOpen: boolean
  occupiedCount: number
  waitlistedCount: number
  availableSpots: number | null
  isFull: boolean
  branch: {
    id: string
    name: string
  }
  images?: PublicEventImage[]
  pixAddress?: PublicEventPix | null
}
