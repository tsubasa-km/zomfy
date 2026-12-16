import { HARNESS_METHODS, HOST_DIRECTORY_NOTIFICATIONS, PROJECT_CATALOG_NOTIFICATIONS, TODO_NOTIFICATIONS } from "@zomfy/protocol";
import { directoryOf, HostDirectoryStore, sharesId } from "../host-directory.ts";
import type { HandlerContext } from "./handler-context.ts";

// The host directory (docs/specs/shared-host-identity.md, change 2). A report also rekeys, once, the
// catalog's locations and the Inbox's links that still name the reported address. A host whose id
// another address also reports (a copied home) is listed but never rekeyed onto: the two would merge.

export function registerHostDirectoryHandlers({ handle, broadcast, catalog, todos }: HandlerContext, directory = new HostDirectoryStore()): void {
  handle(HARNESS_METHODS.hostsList, async () => directoryOf(await directory.list()));
  handle(HARNESS_METHODS.hostsReport, async (report) => {
    const { hosts, changed } = await directory.report(report);
    if (!sharesId(hosts, report)) {
      const moved = await catalog.rekey(report.address, report.id);
      if (moved.changed) broadcast(PROJECT_CATALOG_NOTIFICATIONS.projectCatalogChanged, moved.catalog);
      if (await todos.rekey(report.address, report.id)) broadcast(TODO_NOTIFICATIONS.todosChanged, await todos.list());
    }
    const listed = directoryOf(hosts);
    if (changed) broadcast(HOST_DIRECTORY_NOTIFICATIONS.hostsChanged, listed);
    return listed;
  });
}
