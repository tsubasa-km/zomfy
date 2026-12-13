// Projects: with one host, its projects and chats right away; with several, the hosts, each opening
// its own. Change 5 of docs/specs/mobile/catch-up-2026-12.md turns this into project cards across hosts.

import { ScrollView } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { app } from '../src/ui/app-model'
import { Button, Empty, styles, TabBar } from '../src/ui/components'
import { useObservable } from '../src/ui/hooks'
import { HostStatus } from '../src/ui/HostStatus'
import { HostTree } from '../src/ui/HostTree'
import { t } from '../src/ui/i18n'

export default function ProjectsScreen() {
  const hosts = useObservable(app.hosts)
  const only = hosts.length === 1 ? hosts[0]! : null
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      {only ? (
        <HostTree hostId={only.hostId} />
      ) : (
        <ScrollView contentContainerStyle={styles.scroll}>
          {hosts.length === 0 ? (
            <Empty title={t('No hosts yet')}>
              <Button label={t('Pair a host')} kind="primary" onPress={() => router.push('/pair')} />
            </Empty>
          ) : (
            hosts.map((host) => (
              <HostStatus
                key={host.hostId}
                host={host}
                onPress={() => router.push({ pathname: '/host/[hostId]', params: { hostId: host.hostId } })}
              />
            ))
          )}
        </ScrollView>
      )}
      <TabBar />
    </SafeAreaView>
  )
}
