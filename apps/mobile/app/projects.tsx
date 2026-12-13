// Projects: a card per project across every paired host (src/ui/ProjectCards.tsx,
// docs/specs/mobile/catch-up-2026-12.md change 5).

import { SafeAreaView } from 'react-native-safe-area-context'
import { styles, TabBar } from '../src/ui/components'
import { ProjectCards } from '../src/ui/ProjectCards'

export default function ProjectsScreen() {
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ProjectCards />
      <TabBar />
    </SafeAreaView>
  )
}
