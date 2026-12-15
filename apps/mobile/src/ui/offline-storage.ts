// Where offline reading keeps its files (src/lib/offline-cache.ts, change 13): a folder in the app's
// documents on the phone, like the prompt queue, as the lists are not secrets and may be long;
// localStorage in the web build.

import { Platform } from 'react-native'
import { Directory, File, Paths } from 'expo-file-system'
import type { CacheStorage } from '../lib/offline-cache'

const WEB_PREFIX = 'zomfy.offline.'

function folder(): Directory {
  const dir = new Directory(Paths.document, 'offline')
  if (!dir.exists) dir.create({ intermediates: true })
  return dir
}

export const offlineStorage: CacheStorage =
  Platform.OS === 'web'
    ? {
        read: async (name) => globalThis.localStorage?.getItem(WEB_PREFIX + name) ?? null,
        write: async (name, text) => globalThis.localStorage?.setItem(WEB_PREFIX + name, text),
        remove: async (name) => globalThis.localStorage?.removeItem(WEB_PREFIX + name)
      }
    : {
        read: async (name) => {
          const file = new File(folder(), name)
          return file.exists ? await file.text() : null
        },
        write: async (name, text) => {
          await new File(folder(), name).write(text)
        },
        remove: async (name) => {
          const file = new File(folder(), name)
          if (file.exists) file.delete()
        }
      }
