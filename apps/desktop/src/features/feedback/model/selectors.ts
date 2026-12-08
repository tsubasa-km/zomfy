import { useSetting } from '@/stores/settings-store'

/** Whether the feedback tool is there: always in the dev server, else when Settings › General › Developer tools is on. */
export function useFeedbackToolOn(): boolean {
  const on = useSetting('developerTools')
  return import.meta.env.DEV || on
}
