// One-time migrations of the window's stored state, run before any store reads it: main.tsx imports this
// module before everything else, and modules run in the order they are imported.
import { migrateFolderRename } from '@/shared/persistence/folder-rename'
import { movePins } from '@/shared/persistence/pins-handover'

migrateFolderRename()
movePins()
