import { HARNESS_METHODS } from "@zomfy/protocol";
import { listFolderFiles } from "../folder-file-list";
import type { HandlerContext } from "./handler-context.ts";

export function registerQuickOpenHandlers({ handle, folderRoot: folderRoot }: HandlerContext): void {
  handle(HARNESS_METHODS.quickOpenFiles, async (p) => listFolderFiles(folderRoot(p.folderId)));
}
