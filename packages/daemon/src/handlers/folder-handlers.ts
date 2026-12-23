import { HARNESS_METHODS, type FolderSummary } from "@zomfy/protocol";
import { readOrcaProjects } from "../orca-import.ts";
import { effectiveHook, layoutAwareHooks, layoutHookTargets, projectHookInfo, repoHook, writeHookRunner } from "../project-hooks.ts";
import { worktreeBaseOf } from "../project-registry";
import { cloneRepository, createRepository, projectCreationDefaults } from "../repo-bootstrap.ts";
import { expandHome, projectsFolder } from "../projects-folder.ts";
import { hostingAccounts } from "../hosting-account-service.ts";
import { cloneAuth, giveAccount, inspectFolder, publishToGitHub } from "../project-accounts.ts";
import { inspectFolderChanges, folderSummary } from "../folder-git-summary";
import { log } from "../log.ts";
import { join } from "node:path";
import { HARNESS_HOME } from "../harness-home.ts";
import { loadHostSettings } from "../host-settings.ts";
import { FolderSizes } from "../folder-sizes";
import { WorktreeCleanup } from "../worktree-cleanup.ts";
import { sanitizeFolderName } from "../worktree-naming.ts";
import { folderAfterMove } from "../folder-paths.ts";
import { existsSync } from "node:fs";
import { projectThreadCatalog } from "../project-thread-catalog.ts";
import { ProjectIcons } from "../project-icons.ts";
import type { HandlerContext } from "./handler-context.ts";

export function registerFolderHandlers(ctx: HandlerContext): void {
  const { handle, folders, sessions, terminals, followFolder, splitBusy } = ctx;
  const { runArchiveHook } = layoutAwareHooks((path) => folders.folderAt(path));
  const sizes = new FolderSizes(join(HARNESS_HOME, "worktree-sizes.json"));
  const cleanup = new WorktreeCleanup({
    folders,
    sizes,
    sessions: () => sessions.all(),
    terminals: () => terminals.list(),
    closeTerminals: (folderId) => terminals.closeFolder(folderId),
    moveChat: async (sessionId, folderId, notice) => {
      try {
        await ctx.moveSession({ sessionId, folderId: folderId });
        await ctx.emit(sessionId, { sessionUpdate: "notice", severity: "info", title: notice });
      } catch (error) {
        log(`cleanup kept a worktree: ${sessionId} could not move: ${String(error)}`);
      }
    },
    splitBusy,
    runArchiveHook,
    hostPolicy: async () => (await loadHostSettings()).worktreeCleanup,
    worktreeRoot: (project) => join(worktreeBaseOf(project), sanitizeFolderName(project.name)),
    statePath: join(HARNESS_HOME, "worktree-cleanup.json"),
  });
  // Tests make many agents; the policy runs only in a real daemon.
  if (process.env.NODE_ENV !== "test") cleanup.start();

  handle(HARNESS_METHODS.stateGet, () => folders.snapshot());
  const projectOf = async (projectId: string) => {
    const project = (await folders.snapshot()).projects.find((entry) => entry.id === projectId);
    if (!project) throw new Error(`Unknown project ${projectId}`);
    return project;
  };
  const icons = new ProjectIcons();
  handle(HARNESS_METHODS.projectIconGet, async (p) => {
    const project = await projectOf(p.projectId);
    return { icon: await (p.choice === undefined ? icons.current(project) : icons.chosen(project, p.choice)) };
  });
  handle(HARNESS_METHODS.projectIconCandidates, async (p) => ({ icons: await icons.candidates(await projectOf(p.projectId)) }));
  handle(HARNESS_METHODS.projectThreadCatalog, async ({ projectId, agent, model }) => {
    if (agent !== "claude" && agent !== "codex") throw new Error("This agent has no project thread defaults.");
    return projectThreadCatalog(await projectOf(projectId), agent, typeof model === "string" ? model : null);
  });
  handle(HARNESS_METHODS.projectAdd, async (p) => {
    const project = await folders.addProject(expandHome(p.path), { requireGit: p.requireGit === true, displayName: p.displayName, repos: p.repos });
    return giveAccount(folders, hostingAccounts(), project, p.hostingAccount);
  });
  handle(HARNESS_METHODS.projectInspectFolder, (p) => inspectFolder(expandHome(p.path)));
  handle(HARNESS_METHODS.projectRemove, async (p) => {
    const state = await folders.snapshot();
    await folders.removeProject(p.projectId);
    for (const w of state.folders.filter((w) => w.projectId === p.projectId)) {
      await sessions.removeFolder(w.id);
      terminals.closeFolder(w.id);
    }
    return {};
  });
  handle(HARNESS_METHODS.folderCreate, async (p) => {
    const created = await folders.createFolder(p);
    const { project } = folders.requireFolder(created.id);
    if (p.runSetup === false) return created;
    // A thread's folder of repositories: each worktree repository's setup in a terminal of its own (docs/specs/multi-repo-projects.md).
    if (created.layout) {
      let first: string | undefined;
      for (const { folder, repo } of layoutHookTargets(project, created)) {
        try {
          const script = await repoHook(project, repo.path, "setup", folder);
          if (!script) continue;
          const launch = await writeHookRunner(project, folder, "setup", script, repo);
          const terminal = await terminals.create({
            folderId: created.id,
            cwd: folder,
            cols: 120,
            rows: 30,
            program: { argv: launch.argv, title: repo.path === "." ? "Setup" : `Setup · ${repo.path}`, env: launch.env },
          });
          first ??= terminal.id;
        } catch (error) {
          log(`setup for ${folder} did not start: ${String(error)}`);
        }
      }
      return first ? { ...created, setupTerminalId: first } : created;
    }
    if (project.kind !== "git") return created;
    // Orca runs the setup script in a terminal of the new worktree, where the user can watch it.
    try {
      const script = await effectiveHook(project, "setup", created.path);
      if (!script) return created;
      const launch = await writeHookRunner(project, created.path, "setup", script);
      const terminal = await terminals.create({
        folderId: created.id,
        cwd: created.path,
        cols: 120,
        rows: 30,
        program: { argv: launch.argv, title: "Setup", env: launch.env },
      });
      return { ...created, setupTerminalId: terminal.id };
    } catch (error) {
      log(`setup for ${created.path} did not start: ${String(error)}`);
      return created;
    }
  });
  handle(HARNESS_METHODS.folderCreateScratch, () => folders.createScratchFolder());
  handle(HARNESS_METHODS.folderRemove, async (p) => {
    // Parts split off merge into this folder: it stays until they are done.
    const busy = sessions.all().filter((s) => s.folderId === p.folderId).map((s) => splitBusy(s.id)).find((b) => b);
    if (busy) throw new Error(`${busy} Remove the folder once they are done.`);
    const scratch = (await folders.snapshot()).folders.some((w) => w.id === p.folderId && w.scratch);
    if (!scratch) {
      const { folder, project } = folders.requireFolder(p.folderId);
      if ((project.kind === "git" || folder.layout) && !folder.isPrimary) await runArchiveHook(project, folder.path);
    }
    // Its terminals hold the folder open on Windows; they go first.
    terminals.closeFolder(p.folderId);
    await folders.removeFolder(p);
    await sessions.removeFolder(p.folderId);
    sizes.forget(p.folderId);
    return {};
  });
  handle(HARNESS_METHODS.folderUpdate, (p) => folders.updateFolder(p.folderId, p.patch));
  handle(HARNESS_METHODS.branchesList, (p) => folders.listBranches(p.projectId));
  handle(HARNESS_METHODS.floatingCwdSet, (p) => folders.setFloatingCwd(p.path));
  handle(HARNESS_METHODS.orcaProjects, () => readOrcaProjects());
  handle(HARNESS_METHODS.projectUpdate, async (p) => {
    const before = (await folders.snapshot()).projects.find((x) => x.id === p.projectId)?.hostingAccount;
    const project = await folders.updateProject(p.projectId, p.patch);
    // docs/specs/project-hosting-accounts.md: git pushes over HTTPS follow the project's account.
    if ("hostingAccount" in p.patch && project.kind === "git") {
      await hostingAccounts()
        .applyGitCredential(project.path, before, project.hostingAccount)
        .catch((error: unknown) => log(`credential helper for ${project.path} not updated: ${String(error)}`));
    }
    return project;
  });
  handle(HARNESS_METHODS.projectRelocate, async (p) => {
    const before = (await folders.snapshot()).folders.find((w) => w.projectId === p.projectId && w.isPrimary)?.path ?? null;
    const { project, primary } = await folders.relocateProject(p.projectId, expandHome(p.path));
    let waiting = 0;
    if (primary) {
      for (const session of sessions.all().filter((s) => s.folderId === primary.id)) {
        // A chat in a subfolder (an imported conversation's own) follows to that subfolder when it is there.
        const cwd = before ? folderAfterMove(session.cwd, before, primary.path) : primary.path;
        if (await followFolder(session.id, existsSync(cwd) ? cwd : primary.path)) waiting++;
      }
    }
    return { project, waiting };
  });
  handle(HARNESS_METHODS.projectsReorder, async (p) => {
    await folders.reorderProjects(p.projectIds);
    return {};
  });
  handle(HARNESS_METHODS.projectHooks, async (p) => {
    const project = (await folders.snapshot()).projects.find((x) => x.id === p.projectId);
    if (!project) throw new Error(`Unknown project ${p.projectId}`);
    return projectHookInfo(project);
  });
  handle(HARNESS_METHODS.projectClone, async (p) => {
    const accounts = hostingAccounts();
    const path = await cloneRepository(p.url, p.parentPath?.trim() || (await projectsFolder()), p.name, await cloneAuth(accounts, p.url, p.hostingAccount));
    return giveAccount(folders, accounts, await folders.addProject(path, { displayName: p.displayName }), p.hostingAccount);
  });
  handle(HARNESS_METHODS.projectCreateRepo, async (p) => {
    const project = await folders.addProject(await createRepository(p.parentPath?.trim() || (await projectsFolder()), p.name), { displayName: p.displayName });
    if (!p.publish) return project;
    // The account first, so the push gh makes goes through its credential helper.
    const accounts = hostingAccounts();
    const withAccount = await giveAccount(folders, accounts, project, p.publish.account);
    const publishError = await publishToGitHub(accounts, withAccount, p.publish);
    return publishError ? { ...withAccount, publishError } : withAccount;
  });
  handle(HARNESS_METHODS.projectCreationDefaults, () => projectCreationDefaults());
  handle(HARNESS_METHODS.projectGroupCreate, (p) => folders.createProjectGroup(p.name, p.projectIds));
  handle(HARNESS_METHODS.projectGroupUpdate, (p) => folders.updateProjectGroup(p.groupId, p.patch));
  handle(HARNESS_METHODS.projectGroupRemove, async (p) => {
    await folders.removeProjectGroup(p.groupId);
    return {};
  });
  handle(HARNESS_METHODS.foldersReorder, async (p) => {
    await folders.reorderFolders(p.folderIds);
    return {};
  });
  handle(HARNESS_METHODS.folderSummaries, async () => {
    const refs = new Map<string, Promise<[string, string]>>();
    const summaries = await Promise.all(
      folders
        .projectFolders()
        .filter(({ project }) => project.kind === "git")
        .map(async ({ folder, project }) => {
          let pair = refs.get(project.id);
          if (!pair) refs.set(project.id, (pair = Promise.all([folders.baseRefOf(project), folders.mergeTargetOf(project)])));
          const [base, target] = await pair;
          return folderSummary(folder, base, target).catch(() => null);
        }),
    );
    return summaries.filter((s): s is FolderSummary => s !== null);
  });
  handle(HARNESS_METHODS.folderSizes, async (p) => {
    const all = folders.projectFolders().map((x) => x.folder).filter((w) => !w.scratch);
    const wanted = p.folderIds ? all.filter((w) => p.folderIds!.includes(w.id)) : all;
    return sizes.get(wanted, { wait: p.wait === true });
  });
  handle(HARNESS_METHODS.cleanupList, (p) => cleanup.list(p.projectId));
  handle(HARNESS_METHODS.folderFreeSpace, (p) => cleanup.freeSpace(p.folderId));
  handle(HARNESS_METHODS.leftoverRemove, async (p) => {
    await cleanup.removeLeftover(p.projectId, p.path);
    return {};
  });
  handle(HARNESS_METHODS.cleanupLastRun, () => cleanup.lastRun());
  handle(HARNESS_METHODS.folderInspect, async (p) => {
    const { folder, project } = folders.requireFolder(p.folderId);
    if (project.kind !== "git") return { modifiedFiles: 0, untrackedFiles: 0, unpushedCommits: null };
    return inspectFolderChanges(folder, await folders.mergeTargetOf(project));
  });
}
