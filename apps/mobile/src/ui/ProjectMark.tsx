// A project's mark (docs/specs/project-icons.md): its own icon, else its initials on its colour.

import { useState } from 'react'
import { Image, Text, View } from 'react-native'
import type { Project } from '@zomfy/protocol'
import { projectColorIndex, projectInitials } from '../lib/project-icons'
import { projectLabel } from '../lib/host-tree'
import { useProjectIcon } from './hooks'
import { projectMarkColors } from './theme'

export function ProjectMark({ hostId, project, size = 20 }: { hostId: string; project: Project | null; size?: number }) {
  const icon = useProjectIcon(hostId, project)
  const [broken, setBroken] = useState<string | null>(null)
  if (!project) return <View style={{ width: size, height: size }} />
  const name = projectLabel(project)
  const box = { width: size, height: size, borderRadius: Math.round(size / 4) }
  if (icon && broken !== icon) {
    // Drawn for a light page: a white tile keeps dark icons readable on the dark theme.
    return (
      <Image
        accessibilityLabel={name}
        source={{ uri: icon }}
        onError={() => setBroken(icon)}
        resizeMode="contain"
        style={[box, { backgroundColor: '#fff' }]}
      />
    )
  }
  const color = projectMarkColors[projectColorIndex(name, projectMarkColors.length)]!
  return (
    <View accessibilityLabel={name} style={[box, { alignItems: 'center', justifyContent: 'center', backgroundColor: color.background }]}>
      <Text style={{ color: color.text, fontSize: Math.round(size * 0.45), fontWeight: '700' }}>{projectInitials(name)}</Text>
    </View>
  )
}
