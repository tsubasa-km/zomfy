// Host: one host's projects and chats (src/ui/HostTree.tsx), opened from Projects when there are
// several hosts, and from Settings.

import { Stack, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { styles } from '../../src/ui/components'
import { useHost } from '../../src/ui/hooks'
import { HostTree } from '../../src/ui/HostTree'
import { t } from '../../src/ui/i18n'

export default function HostScreen() {
  const { hostId } = useLocalSearchParams<{ hostId: string }>()
  const host = useHost(hostId)
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ title: host?.hostName ?? t('Hosts') }} />
      {hostId ? <HostTree hostId={hostId} /> : null}
    </SafeAreaView>
  )
}
