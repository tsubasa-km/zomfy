import { HARNESS_METHODS } from "@zomfy/protocol";
import { listDirectory, readFolderFile, writeFolderFile } from "../folder-files";
import { searchFolder } from "../folder-search";
import { readFolderFileBinary, readFolderFileRevision, statFolderFile } from "../folder-file-bytes";
import { createEntry, deleteEntries, duplicateEntry, renameEntry } from "../folder-file-ops";
import { replaceInFolder } from "../folder-replace";
import { abortTextWrite, beginTextWrite, commitTextWrite, readTextChunk, writeTextChunk } from "../folder-text-files";
import { fileLineIndex, findInFile, readFileLines } from "../folder-file-lines";
import type { HandlerContext } from "./handler-context.ts";

export function registerFileHandlers({ handle, folderRoot: folderRoot }: HandlerContext): void {
  handle(HARNESS_METHODS.fsList, async (p) => listDirectory(folderRoot(p.folderId), p.dir));
  handle(HARNESS_METHODS.fsRead, async (p) => readFolderFile(folderRoot(p.folderId), p.path));
  handle(HARNESS_METHODS.fsWrite, async (p) =>
    writeFolderFile(folderRoot(p.folderId), p.path, p.content, p.expectedMtimeMs),
  );
  handle(HARNESS_METHODS.search, async (p) => searchFolder(folderRoot(p.folderId), p));
  handle(HARNESS_METHODS.fsReadBinary, async (p) => readFolderFileBinary(folderRoot(p.folderId), p.path));
  handle(HARNESS_METHODS.fsReadRevision, async (p) => readFolderFileRevision(folderRoot(p.folderId), p));
  handle(HARNESS_METHODS.fsStat, async (p) => statFolderFile(folderRoot(p.folderId), p.path));
  handle(HARNESS_METHODS.fsReadText, async (p) => readTextChunk(folderRoot(p.folderId), p));
  handle(HARNESS_METHODS.fsWriteBegin, async (p) => beginTextWrite(folderRoot(p.folderId), p));
  handle(HARNESS_METHODS.fsWriteChunk, async (p) => writeTextChunk(p.writeId, p.content));
  handle(HARNESS_METHODS.fsWriteCommit, async (p) => commitTextWrite(p.writeId));
  handle(HARNESS_METHODS.fsWriteAbort, async (p) => {
    await abortTextWrite(p.writeId);
    return {};
  });
  handle(HARNESS_METHODS.fsLineIndex, async (p) => fileLineIndex(folderRoot(p.folderId), p));
  handle(HARNESS_METHODS.fsReadLines, async (p) => readFileLines(folderRoot(p.folderId), p));
  handle(HARNESS_METHODS.fsFindInFile, async (p) => findInFile(folderRoot(p.folderId), p));
  handle(HARNESS_METHODS.fsCreate, async (p) => {
    await createEntry(folderRoot(p.folderId), p.path, p.kind);
    return {};
  });
  handle(HARNESS_METHODS.fsRename, async (p) => {
    await renameEntry(folderRoot(p.folderId), p.from, p.to);
    return {};
  });
  handle(HARNESS_METHODS.fsDelete, async (p) =>
    deleteEntries(folderRoot(p.folderId), p.paths, p.permanent === true),
  );
  handle(HARNESS_METHODS.fsDuplicate, async (p) => duplicateEntry(folderRoot(p.folderId), p.path));
  handle(HARNESS_METHODS.searchReplace, async (p) => replaceInFolder(folderRoot(p.folderId), p));
}
