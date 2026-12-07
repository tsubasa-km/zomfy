import { readStored, writeStored } from '@/shared/persistence'
import { createExternalStore } from './external-store'

// How tall the person lets a card that waits for them be (docs/specs/question-card-size.md), in px; null
// while they have not dragged one, when it is at most half the chat.

const STORAGE_KEY = 'zomfy.docked-card-height.v1'
/** Its header, a choice and its buttons. */
export const MIN_DOCKED_CARD_HEIGHT = 160

const store = createExternalStore<number | null>(readStored<number | null>(STORAGE_KEY, null), (height) => writeStored(STORAGE_KEY, height))

export function useDockedCardHeight(): number | null {
  return store.use((height) => height)
}

export function setDockedCardHeight(height: number | null): void {
  store.set(height === null ? null : Math.max(MIN_DOCKED_CARD_HEIGHT, Math.round(height)))
}
