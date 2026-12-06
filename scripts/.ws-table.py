import json, re, collections

inv = json.load(open('scripts/.ws-inventory.json', encoding='utf-8'))
names = inv['names']

KEEP = {  # meaning 3: the LSP's or Orca's own words
    'workspaceFolders': 'LSP initialize param', 'workspaceFolder': 'LSP server config', 'workspaceEdit': 'LSP capability',
    'WorkspaceEdit': 'LSP type', 'LspWorkspaceEdit': 'LSP type', 'workspaceEditSteps': 'LSP edit', 'applyWorkspaceEditAndReport': 'LSP edit',
    'WorkspaceEditStep': 'LSP edit', 'WorkspaceEditOutcome': 'LSP edit', 'WorkspaceEditApplier': 'LSP edit',
    'setWorkspaceEditApplier': 'LSP edit', 'applyWorkspaceEdit': 'LSP edit', 'ORCA_WORKSPACE_NAME': "question: Orca's setup-script variable, kept for Orca compatibility unless told otherwise",
}
V1 = {  # meaning 2: the pane lane's names (V1), after its review on 2026-12-06
    'layoutWorkspaceId': 'layoutKey', 'paneWorkspaceId': 'layoutKey',
    'WorkspaceTab': 'Tab', 'WorkspaceTabs': 'PaneArea', 'useWorkspaceTabs': 'useTabs', 'closeWorkspaceTabs': 'closeTabs',
    'syncWorkspaceFocus': 'syncFrontTab', 'WorkspaceWindow': 'PaneWindow', 'installWorkspaceWindows': 'installPaneWindows',
    'WorkspaceMain': 'MainArea', 'FloatingWorkspace': 'FloatingPane', 'FloatingWorkspaceTriggerMenu': 'FloatingPaneTriggerMenu',
    'FloatingWorkspaceTriggerLocation': 'FloatingPaneTriggerLocation', 'useFloatingWorkspaceTrigger': 'useFloatingPaneTrigger',
    'FloatingWorkspaceToggleButton': 'FloatingPaneToggleButton', 'FloatingWorkspaceWindowControls': 'FloatingPaneWindowControls',
    'FloatingWorkspaceResizeHandles': 'FloatingPaneResizeHandles', 'FloatingWorkspacePanel': 'FloatingPanePanel',
    'FloatingWorkspacePane': 'FloatingPaneSettings', 'FloatingWorkspaceSection': 'FloatingPaneSection',
    'FloatingWorkspaceSegment': 'FloatingPaneSegment', 'useWorkspacePanels': 'useProjectPanels', 'WorkspacePanelView': 'ProjectPanelView',
    'WorkspacePanel': 'ProjectPanel', 'useWorkspacePanel': 'useProjectPanel', 'reconcileWorkspacePanes': 'reconcileTerminalPanes',
    'WorkspacePane': 'PreviewPane', 'activeSessionByWorkspace': 'frontTabByKey', 'activeTabByWorkspace': 'frontTabByKey',
}
V1_NOTES = {
    'activeSessionByWorkspace': "keys are folder ids and window layout keys since W4; the stored 'zomfy.layout.v1' field keeps its name",
    'activeTabByWorkspace': 'the parameter activeSessionByWorkspace is passed into (side-chat-actions)',
    'WorkspaceWindow': 'its inner PaneWindow becomes PaneWindowBody in V1',
    'paneWorkspaceId': 'TabItem prop alias of the layout key',
}
STORED_PANE = {  # meaning 2 settings fields that are stored: V1 renames the identifier, keeps or migrates the key
    'floatingWorkspaceEnabled', 'floatingWorkspaceTriggerLocation',
}
PANE = set()
PANE_PREFIX = ()
GONE = {  # no declaration left since A4/W5; leftovers named here are excluded from the codemod
    'setActiveWorkspace': 'gone since A4/W5', 'workspaceWindowTitle': 'gone since A4/W5', 'PoppedOutWorkspace': 'gone since A4/W5',
    'workspaceColumn': 'gone since A4/W5', 'canPopOutWorkspace': 'gone since A4/W5', 'popOutWorkspace': 'gone since A4/W5',
    'WINDOW_WORKSPACE_ID': 'gone since W5; two stale test mocks (host-snapshots, threads-store) still name it, the pane lane renames them to WINDOW_ID',
    'activeWorkspaceId': "only LegacyLayout.activeWorkspaceId is left: a JSON key read once from the stored 'zomfy.layout.v1'; never renamed",
}
ASK_PANE = set()
SPECIAL = {  # meaning 1 with a name other than the mechanical one, or a decision
    'WorkspaceManager': ('ProjectRegistry', 'decided 2026-12-06: it keeps projects and their folders'),
    'create_workspace': ('create_worktree', 'decided 2026-12-06: agent tool; it makes a git worktree; no alias'),
    'list_workspaces': ('list_projects', 'decided 2026-12-06: agent tool; lists projects and their folders; no alias'),
    'ZOMFY_WORKSPACE_NAME': ('ZOMFY_FOLDER_NAME', 'decided 2026-12-06: setup-script variable, replaced; the old one is not kept'),
    'WorkspaceNode': ('FolderNode', 'mobile app'),
    'workspaceForFolder': ('folderAtPath', 'the mechanical name would repeat itself'),
    'activeWorkspace': ('placeForNew', 'AutomationsPage local holding usePlaceForNew() (pane lane review)'),
}
SPLIT = {  # one name, two declarations of different meanings
    'WorkspaceLayout': [('packages/protocol, packages/daemon', 1, 'FolderLayout', "a folder's repositories"),
                        ('apps/desktop (stores, components)', 2, 'WindowLayout', "the window's tab layout (V1)")],
    'workspaceId': [('everywhere else', 1, 'folderId', ''),
                    ('where it is a layout key: stores/tab-layout-store.ts, stores/layout-tree.ts, components/tab-layout/', 2, 'layoutKey', 'V1 (pane lane)')],
}

def mech(n):
    for a, b in (('WORKSPACES', 'FOLDERS'), ('WORKSPACE', 'FOLDER'), ('Workspaces', 'Folders'), ('workspaces', 'folders'), ('Workspace', 'Folder'), ('workspace', 'folder')):
        n = n.replace(a, b)
    return n

def areas(e):
    c = collections.Counter()
    for f, k in e['files'].items():
        p = f.split('/')
        c['protocol' if p[1] == 'protocol' else 'daemon' if p[1] == 'daemon' else 'desktop' if p[1] == 'desktop' else p[1]] += k
    return ', '.join(f'{a} {k}' for a, k in c.most_common())

rows = []
for n, e in sorted(names.items(), key=lambda kv: -kv[1]['count']):
    if n in SPLIT:
        for where, m, new, note in SPLIT[n]:
            rows.append(dict(old=n, where=where, meaning=m, new=new, note=note, count=e['count'], areas=areas(e)))
        continue
    if n in GONE: m, new, note = 0, '(excluded)', GONE[n]
    elif n in KEEP: m, new, note = 3, n, KEEP[n]
    elif n in V1: m, new, note = 2, V1[n], 'V1 (pane lane)' + ('; ' + V1_NOTES[n] if n in V1_NOTES else '')
    elif n in STORED_PANE: m, new, note = 2, '(V1; stored key kept or migrated)', 'stored settings field: not renamed mechanically'
    elif n in SPECIAL: m, (new, note) = 1, SPECIAL[n]
    else: m, new, note = 1, mech(n), ''
    rows.append(dict(old=n, where='all', meaning=m, new=new, note=note, count=e['count'], areas=areas(e)))

wire = sorted(k for k in inv['strings'] if k.startswith('_harness/workspaces/'))
files = sorted(inv['fileNames'])
def file_row(f):
    base = f.split('/')[-1]
    if 'lsp-workspace-edit' in f: return (3, base, 'LSP')
    planned = {'WorkspaceTabs.tsx': 'PaneArea.tsx', 'WorkspaceWindow.tsx': 'PaneWindow.tsx', 'workspace-panels.tsx': 'project-panels.tsx',
               'workspace-tab-model.ts': 'tab-model.ts', 'workspace-window.ts': 'windows.ts', 'WorkspaceColumns.tsx': 'MainArea.tsx'}
    if base in planned: return (2, planned[base], 'V1 (pane lane)')
    if 'floating-workspace' in f or base == 'FloatingWorkspace.tsx':
        new = f.split('/apps/desktop/')[-1] if False else f.replace('floating-workspace', 'floating-pane').replace('FloatingWorkspace', 'FloatingPane').split('/')[-1]
        folder = 'floating-pane/' if 'floating-workspace/' in f else ''
        return (2, folder + new, 'V1 (pane lane), following its component names')
    if base == 'panes-as-workspaces.test.ts': return (2, '(pane lane)', "the panes spec's test")
    return (1, mech(base), '')
file_rows = [dict(old=f, meaning=m, new=n, note=note) for f in files for (m, n, note) in [file_row(f)]]

table = dict(
    generated='2026-12-06 at e3067a4b; docs/refactor/plan/workspace-rename.md',
    rule='meaning 1: the folder record (renamed by thread-place W3); 2: a split area, window or layout (renamed by the pane lane, V1); 3: the LSP or Orca word (kept)',
    identifiers=rows, files=file_rows,
    wire=[dict(old=w, new=w.replace('/workspaces/', '/folders/')) for w in wire],
    tools=[dict(old='create_workspace', new='create_worktree'), dict(old='list_workspaces', new='list_projects')],
    tauri=[dict(old='open_workspace_in', new='open_folder_in', note='Tauri command (Rust, apps/desktop/src-tauri): changed by hand in R3')],
    stored=[dict(old='state.json: workspaces (and parentWorkspaceId, homeWorkspaceId)', new='folders (parentFolderId, homeFolderId)', step='R1, migrated once at load'), dict(old='sessions/index.json: workspaceId', new='folderId', step='R1, migrated once at load'),
            dict(old="zomfy.layout.v1: activeWorkspaceId, activeSessionByWorkspace (fields)", new='kept (read as stored)', step='never'), dict(old='settings: floatingWorkspaceEnabled, floatingWorkspaceTriggerLocation', new='(V1: kept or migrated)', step='V1'), dict(old='zomfy.floating-workspace.panel-bounds.v1', new='(pane lane)', step='V1'), dict(old='zomfy.floating-workspace.trigger-position.v1', new='(pane lane)', step='V1')],
)
json.dump(table, open('scripts/codemods/workspace-rename-table.json', 'w', encoding='utf-8', newline='\n'), indent=1, ensure_ascii=False)
c = collections.Counter(r['meaning'] for r in rows)
print('rows', len(rows), dict(c), 'files', collections.Counter(r['meaning'] for r in file_rows), 'wire', len(wire))
occ = collections.Counter()
for r in rows:
    if r['where'] in ('all', 'everywhere else', 'everywhere else (locals, params, fields)', 'packages/protocol, packages/daemon') and r['meaning'] == 1: occ['m1'] += 1
print(occ)
