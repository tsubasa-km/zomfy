// New thread (docs/specs/mobile/catch-up-2026-12.md, change 8): a project of a host (picked here when
// the "+" did not name one), the agent among the host's ready ones, the model with the project's
// defaults preselected (Claude's and Codex's from the thread catalog, with effort and, for a Codex
// model that has it, Fast), and the first message. Start makes the thread where the desktop would
// and opens it.

import { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { ChatAgentId, ChatAgentInfo, ProjectThreadCatalog, ThreadModelOptions } from '@zomfy/protocol'
import { projectLabel } from '../src/lib/host-tree'
import { catalogAgent, extras, initialPick, modelChoices, startableAgents, threadOptionsFor, type Choice } from '../src/lib/new-thread'
import { app } from '../src/ui/app-model'
import { Button, Section, styles } from '../src/ui/components'
import { useAllConnectionStates, useObservable } from '../src/ui/hooks'
import { t } from '../src/ui/i18n'
import { ProjectMark } from '../src/ui/ProjectMark'
import { colors, space } from '../src/ui/theme'

/** The agent last started with, per host, while the app runs. */
const lastAgent = new Map<string, ChatAgentId>()

function Chips({ choices, value, onPick, testID }: { choices: Choice[]; value: string | null; onPick: (value: string | null) => void; testID: string }) {
  return (
    <View style={local.chips}>
      {[{ value: null, name: t('Default') } as { value: string | null; name: string }, ...choices].map((choice) => {
        const on = choice.value === value
        return (
          <Pressable
            key={choice.value ?? 'default'}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            testID={`${testID}-${choice.value ?? 'default'}`}
            onPress={() => onPick(choice.value)}
            style={({ pressed }) => [local.chip, on && local.chipOn, pressed && { opacity: 0.7 }]}
          >
            <Text style={[local.chipText, on && local.chipTextOn]} numberOfLines={1}>
              {choice.name}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** The projects of every connected host, to start in when the "+" named none. */
function ProjectChooser({ onPick }: { onPick: (hostId: string, projectId: string) => void }) {
  const hosts = useObservable(app.hosts)
  const states = useAllConnectionStates()
  const several = hosts.length > 1
  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      {hosts.flatMap((host) =>
        (states.get(host.hostId)?.harness?.projects ?? []).map((project) => (
          <Pressable
            key={`${host.hostId}/${project.id}`}
            accessibilityRole="button"
            testID={`new-thread-project-${project.id}`}
            onPress={() => onPick(host.hostId, project.id)}
            style={({ pressed }) => [styles.card, styles.row, pressed && { opacity: 0.7 }]}
          >
            <ProjectMark hostId={host.hostId} project={project} size={22} />
            <Text style={[styles.text, { flex: 1, fontWeight: '600' }]} numberOfLines={1}>
              {projectLabel(project)}
            </Text>
            {several ? <Text style={styles.muted}>{host.hostName}</Text> : null}
          </Pressable>
        ))
      )}
    </ScrollView>
  )
}

export default function NewThreadScreen() {
  const params = useLocalSearchParams<{ hostId?: string; projectId?: string }>()
  const [target, setTarget] = useState<{ hostId: string; projectId: string } | null>(
    params.hostId && params.projectId ? { hostId: params.hostId, projectId: params.projectId } : null
  )
  const states = useAllConnectionStates()
  const hosts = useObservable(app.hosts)
  const state = target ? states.get(target.hostId) : undefined
  const project = target ? (state?.harness?.projects.find((p) => p.id === target.projectId) ?? null) : null

  const [agents, setAgents] = useState<ChatAgentInfo[] | null>(null)
  const [agentId, setAgentId] = useState<ChatAgentId | null>(null)
  const [pick, setPick] = useState<ThreadModelOptions>({ model: null, effort: null, fastMode: null })
  const [touched, setTouched] = useState(false)
  const [catalog, setCatalog] = useState<ProjectThreadCatalog | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const connected = state?.status === 'connected'

  // The host's ready agents; the one last started with here, else Claude, is picked.
  useEffect(() => {
    if (!target || !connected) return
    let live = true
    void app
      .chatAgents(target.hostId)
      .then((list) => {
        if (!live) return
        const ready = startableAgents(list)
        setAgents(ready)
        const last = lastAgent.get(target.hostId)
        setAgentId((current) => current ?? (ready.some((a) => a.id === last) ? last! : (ready[0]?.id ?? null)))
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? t(e.message) : String(e)))
    return () => {
      live = false
    }
  }, [target?.hostId, connected]) // eslint-disable-line react-hooks/exhaustive-deps

  const agent = agents?.find((a) => a.id === agentId)
  // A new agent starts from the project's (or the host's) defaults.
  useEffect(() => {
    setPick(initialPick(agent, project))
    setTouched(false)
  }, [agentId, project?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Claude and Codex: the catalog for the picked model, with its efforts and Fast mode.
  const own = agentId ? catalogAgent(agentId) : null
  const [catalogError, setCatalogError] = useState<string | null>(null)
  useEffect(() => {
    setCatalog(null)
    setCatalogError(null)
    if (!target || !own || !connected) return
    let live = true
    void app
      .threadCatalog(target.hostId, target.projectId, own, pick.model)
      .then((value) => live && setCatalog(value))
      // The thread can still start on the agent's own defaults.
      .catch((e: unknown) => live && setCatalogError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
  }, [target?.hostId, target?.projectId, own, pick.model, connected]) // eslint-disable-line react-hooks/exhaustive-deps

  const models = useMemo(() => modelChoices(agent, catalog), [agent, catalog])
  const more = extras(own ? catalog : null)
  const change = (next: Partial<ThreadModelOptions>) => {
    setPick((current) => ({ ...current, ...next }))
    setTouched(true)
  }

  const start = async () => {
    if (!target || !agentId || !text.trim()) return
    setBusy(true)
    setError(null)
    try {
      const sessionId = await app.startThread(target.hostId, { projectId: target.projectId, agent: agentId, options: threadOptionsFor(pick, touched), text: text.trim() })
      lastAgent.set(target.hostId, agentId)
      router.replace({ pathname: '/chat/[hostId]/[sessionId]', params: { hostId: target.hostId, sessionId } })
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!target) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <Stack.Screen options={{ title: t('New thread') }} />
        <ProjectChooser onPick={(hostId, projectId) => setTarget({ hostId, projectId })} />
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ title: t('New thread') }} />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.row}>
          <ProjectMark hostId={target.hostId} project={project} size={24} />
          <Text style={[styles.text, { flex: 1, fontSize: 17, fontWeight: '700' }]} numberOfLines={1}>
            {project ? projectLabel(project) : ''}
          </Text>
          {hosts.length > 1 ? <Text style={styles.muted}>{hosts.find((h) => h.hostId === target.hostId)?.hostName}</Text> : null}
        </View>
        <Section title={t('Agent')}>
          <View style={local.chips}>
            {(agents ?? []).map((a) => {
              const on = a.id === agentId
              return (
                <Pressable
                  key={a.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  testID={`new-thread-agent-${a.id}`}
                  onPress={() => setAgentId(a.id)}
                  style={({ pressed }) => [local.chip, on && local.chipOn, pressed && { opacity: 0.7 }]}
                >
                  <Text style={[local.chipText, on && local.chipTextOn]}>{a.label}</Text>
                </Pressable>
              )
            })}
          </View>
        </Section>
        {catalogError ? <Text style={styles.error}>{catalogError}</Text> : null}
        {models.length > 0 ? (
          <Section title={t('Model')}>
            <Chips choices={models} value={pick.model} onPick={(model) => change({ model, effort: null, fastMode: null })} testID="new-thread-model" />
          </Section>
        ) : null}
        {more.efforts.length > 0 ? (
          <Section title={t('Effort')}>
            <Chips choices={more.efforts} value={pick.effort} onPick={(effort) => change({ effort })} testID="new-thread-effort" />
          </Section>
        ) : null}
        {more.fast ? (
          <View style={[styles.row, { justifyContent: 'space-between' }]}>
            <Text style={styles.text}>{t('Fast mode')}</Text>
            <Switch testID="new-thread-fast" value={pick.fastMode === 'on'} onValueChange={(on) => change({ fastMode: on ? 'on' : 'off' })} />
          </View>
        ) : null}
        <TextInput
          style={[styles.input, { minHeight: 96, textAlignVertical: 'top' }]}
          value={text}
          onChangeText={setText}
          placeholder={t('Message')}
          placeholderTextColor={colors.muted}
          multiline
          testID="new-thread-message"
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button label={t('Start')} kind="primary" busy={busy} disabled={!connected || !agentId || !text.trim()} onPress={() => void start()} />
      </ScrollView>
    </SafeAreaView>
  )
}

const local = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, maxWidth: '100%' },
  chipOn: { borderColor: colors.accent, backgroundColor: colors.accent },
  chipText: { color: colors.text, fontSize: 14 },
  chipTextOn: { color: colors.accentText, fontWeight: '600' }
})
