// Host: one host's project cards (src/ui/ProjectCards.tsx), opened from Settings.

import { Stack, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { styles } from '../../src/ui/components'
import { useHost } from '../../src/ui/hooks'
import { t } from '../../src/ui/i18n'
import { ProjectCards } from '../../src/ui/ProjectCards'

export default function HostScreen() {
  const { hostId } = useLocalSearchParams<{ hostId: string }>()
  const host = useHost(hostId)
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ title: host?.hostName ?? t('Hosts') }} />
      {hostId ? <ProjectCards hostIds={[hostId]} /> : null}
    </SafeAreaView>
  )
}
