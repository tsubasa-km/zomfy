import { useEffect } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { app } from '../src/ui/app-model'
import { useObservable } from '../src/ui/hooks'
import { startPush } from '../src/ui/push-setup'
import { t } from '../src/ui/i18n'
import { colors } from '../src/ui/theme'

export default function RootLayout() {
  const ready = useObservable(app.ready)
  useEffect(() => {
    void app.init()
  }, [])
  // Push starts once the hosts are known, so a tap that opened the app can find its chat.
  useEffect(() => {
    if (ready) void startPush()
  }, [ready])

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {ready ? (
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.surface },
            headerTintColor: colors.text,
            contentStyle: { backgroundColor: colors.background },
            animation: 'fade'
          }}
        >
          <Stack.Screen name="index" options={{ title: t('Now') }} />
          <Stack.Screen name="projects" options={{ title: t('Projects') }} />
          <Stack.Screen name="settings" options={{ title: t('Settings') }} />
          <Stack.Screen name="pair" options={{ title: t('Pair a host') }} />
        </Stack>
      ) : (
        <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.accent} />
        </View>
      )}
    </SafeAreaProvider>
  )
}
