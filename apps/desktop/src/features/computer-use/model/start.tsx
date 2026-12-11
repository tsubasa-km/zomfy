import { registerStatusBarItem } from '@/components/status-bar/status-bar-registry'
import { t } from '@/i18n/i18n'
import { ComputerUseSegment } from '../ui/ComputerUseSegment'
import { startComputerUseFrame } from './frame-window'
import { startStopShortcut } from './stop-shortcut'

/** The main window's computer use: the status bar screen, the frame around the target and the stop key. */
export function startComputerUse(): () => void {
  const segment = registerStatusBarItem({ id: 'computer-use', label: t('Computer use'), side: 'right', order: 55, render: () => <ComputerUseSegment /> })
  const frame = startComputerUseFrame()
  const shortcut = startStopShortcut()
  return () => {
    segment()
    frame()
    shortcut()
  }
}
