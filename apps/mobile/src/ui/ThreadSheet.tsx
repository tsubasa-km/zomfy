// A thread's actions, from a long press on its row (docs/specs/mobile/catch-up-2026-12.md, change 5,
// decision 7): Pin or Unpin, Archive or Unarchive, and Rename. A failure stays in the sheet.

import { useEffect, useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { SessionInfo } from '@zomfy/protocol'
import { app } from './app-model'
import { Button, styles as shared } from './components'
import { t } from './i18n'
import { colors, space } from './theme'

export interface SheetTarget {
  hostId: string
  chat: SessionInfo
}

export function ThreadSheet({ target, onClose }: { target: SheetTarget | null; onClose: () => void }) {
  const [renaming, setRenaming] = useState(false)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setRenaming(false)
    setTitle(target?.chat.title ?? '')
    setError(null)
  }, [target])
  if (!target) return null
  const { hostId, chat } = target

  const run = async (change: Parameters<typeof app.changeThread>[2]) => {
    setBusy(true)
    setError(null)
    try {
      await app.changeThread(hostId, chat.id, change)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={local.backdrop} onPress={onClose} accessibilityLabel={t('Close')} testID="thread-sheet-backdrop" />
      <View style={local.sheet} testID="thread-sheet">
        <Text style={[shared.text, { fontWeight: '600' }]} numberOfLines={2}>
          {chat.title || t('Untitled chat')}
        </Text>
        {renaming ? (
          <>
            <TextInput style={shared.input} value={title} onChangeText={setTitle} autoFocus selectTextOnFocus testID="thread-sheet-title" />
            <View style={local.buttons}>
              <Button label={t('Save')} kind="primary" busy={busy} disabled={!title.trim() || title.trim() === chat.title} onPress={() => void run({ title: title.trim() })} />
              <Button label={t('Cancel')} onPress={() => setRenaming(false)} />
            </View>
          </>
        ) : (
          <View style={local.actions}>
            <Button label={chat.pinnedAt ? t('Unpin') : t('Pin')} busy={busy} onPress={() => void run({ pinned: !chat.pinnedAt })} />
            <Button label={chat.archived ? t('Unarchive') : t('Archive')} busy={busy} onPress={() => void run({ archived: !chat.archived })} />
            <Button label={t('Rename')} onPress={() => setRenaming(true)} />
          </View>
        )}
        {error ? <Text style={shared.error}>{error}</Text> : null}
      </View>
    </Modal>
  )
}

const local = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#00000080' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: space.md,
    padding: space.lg,
    paddingBottom: space.xl,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderColor: colors.border
  },
  actions: { gap: space.sm },
  buttons: { flexDirection: 'row', gap: space.sm }
})
