import { HARNESS_METHODS, type QuickCommand, type QuickCommandList } from "@zomfy/protocol";
import { isGitRepository } from "../git-cli.ts";
import { QuickCommandStore } from "../quick-command-store.ts";
import {
  readRepoQuickCommands,
  removeRepoQuickCommand,
  saveRepoQuickCommand,
  type RepoQuickCommandsRead,
} from "../repo-zomfy-folder.ts";
import { resolveTerminalPaths } from "../terminal-path-links.ts";
import { detectInstalledAgents } from "../tui-agent-detection.ts";
import type { HandlerContext } from "./handler-context.ts";

export function registerTerminalHandlers({ handle, terminals, folderRoot: folderRoot }: HandlerContext): void {
  const quickCommands = new QuickCommandStore();

  handle(HARNESS_METHODS.shellsList, async () => terminals.listShells());
  handle(HARNESS_METHODS.terminalsList, async () => terminals.list());
  handle(HARNESS_METHODS.terminalCreate, async (p) =>
    // Listed field by field: `program` (hook runners) is daemon-internal and must not come from a client.
    terminals.create({
      folderId: p.folderId,
      shellId: p.shellId,
      cols: p.cols,
      rows: p.rows,
      agent: p.agent,
      prompt: p.prompt,
      command: p.command,
      pastedLines: p.pastedLines,
      inline: p.inline,
      cwd: folderRoot(p.folderId),
    }),
  );
  handle(HARNESS_METHODS.terminalAttach, async (p) => ({ buffer: terminals.replay(p.terminalId) }));
  handle(HARNESS_METHODS.terminalInput, async (p) => {
    terminals.write(p.terminalId, p.data);
    return {};
  });
  handle(HARNESS_METHODS.terminalResize, async (p) => {
    terminals.resize(p.terminalId, p.cols, p.rows);
    return {};
  });
  handle(HARNESS_METHODS.terminalClose, async (p) => {
    terminals.close(p.terminalId);
    return {};
  });
  handle(HARNESS_METHODS.terminalRestart, async (p) => terminals.restart(p.terminalId));
  handle(HARNESS_METHODS.terminalRename, async (p) => terminals.rename(p.terminalId, p.title));
  handle(HARNESS_METHODS.terminalSetInline, async (p) => terminals.setInline(p.terminalId, p.inline));
  handle(HARNESS_METHODS.terminalResolvePaths, async (p) => {
    const info = terminals.get(p.terminalId);
    return resolveTerminalPaths(info.cwd, folderRoot(info.folderId), p.paths);
  });
  handle(HARNESS_METHODS.terminalAgentControl, async (p) => terminals.setAgentControl(p.terminalId, p.action));
  handle(HARNESS_METHODS.agentsDetect, async (p) => detectInstalledAgents(p.refresh === true));
  // The person's own commands, then the tools' folder's repository's, read from its file each time
  // (docs/specs/repo-zomfy-folder.md).
  handle(HARNESS_METHODS.quickCommandsList, async (p) => {
    let root: string | null = null;
    try {
      root = p.folderId ? folderRoot(p.folderId) : null;
    } catch {
      // A folder this host no longer has: the person's own commands still list.
    }
    return listed(await quickCommands.list(), root ? await repoOf(root, readRepoQuickCommands(root)) : null);
  });
  // A repository's quick command is written to the tools' folder's file, left uncommitted
  // (docs/specs/quick-command-destinations.md).
  handle(HARNESS_METHODS.quickCommandSave, async (p) => {
    if (p.place === "own") return listed(await quickCommands.save(p.command), null);
    const root = folderRoot(p.folderId);
    return listed(await quickCommands.list(), await repoOf(root, saveRepoQuickCommand(root, p.command)));
  });
  handle(HARNESS_METHODS.quickCommandRemove, async (p) => {
    if (p.place === "own") return listed(await quickCommands.remove(p.id), null);
    const root = folderRoot(p.folderId);
    return listed(await quickCommands.list(), await repoOf(root, removeRepoQuickCommand(root, p.id)));
  });
}

interface FolderRepo {
  read: RepoQuickCommandsRead;
  inRepository: boolean;
}

/** The folder's file as read (or written), with whether the folder is in a git repository, in one answer. */
async function repoOf(root: string, read: Promise<RepoQuickCommandsRead>): Promise<FolderRepo> {
  const [file, inRepository] = await Promise.all([read, isGitRepository(root)]);
  return { read: file, inRepository };
}

/** The person's own commands, then the repository's in the file's order. */
function listed(own: QuickCommand[], repo: FolderRepo | null): QuickCommandList {
  const commands = own.map((c) => ({ ...c, source: "own" as const }));
  if (!repo) return { commands };
  const { read, inRepository } = repo;
  return { commands: [...commands, ...read.commands], ...(read.error ? { repoError: read.error } : {}), inRepository };
}
