// Projects: a card per project across every paired host (src/ui/ProjectCards.tsx,
// docs/specs/mobile/catch-up-2026-12.md change 5); the header's "+" starts a thread in a project
// picked next (change 8).

import { Pressable, Text } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { styles, TabBar } from '../src/ui/components'
import { t } from '../src/ui/i18n'
import { ProjectCards } from '../src/ui/ProjectCards'
import { colors, space } from '../src/ui/theme'

function NewThreadButton() {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('New thread')} testID="projects-new-thread" hitSlop={12} style={{ paddingHorizontal: space.md }} onPress={() => router.push('/new-thread')}>
      <Text style={{ color: colors.accent, fontSize: 24, fontWeight: '600' }}>+</Text>
    </Pressable>
  )
}

export default function ProjectsScreen() {
  // `focus`: `<hostId>/<project name>`, from a #project link in a reply (change 7).
  const { focus } = useLocalSearchParams<{ focus?: string }>()
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ headerRight: () => <NewThreadButton /> }} />
      <ProjectCards {...(focus ? { focus } : {})} />
      <TabBar />
    </SafeAreaView>
  )
}
