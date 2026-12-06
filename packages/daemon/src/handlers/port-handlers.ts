import { HARNESS_METHODS } from "@zomfy/protocol";
import { killFolderPort, scanFolderPorts } from "../folder-ports";
import type { HandlerContext } from "./handler-context.ts";

export function registerPortHandlers({ handle, folders: registry, terminals }: HandlerContext): void {
  // The floating folder sits in the home folder, which would claim every process by cwd.
  const projectFolders = async () => (await registry.snapshot()).folders.filter((w) => w.projectId !== null);
  handle(HARNESS_METHODS.portsList, async () => scanFolderPorts(await projectFolders(), terminals.shellPids()));
  handle(HARNESS_METHODS.portsKill, async (p) => {
    await killFolderPort(await projectFolders(), terminals.shellPids(), p.pid, p.port);
    return {};
  });
}
