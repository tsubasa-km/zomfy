import { HARNESS_METHODS, SETTINGS_NOTIFICATIONS } from "@zomfy/protocol";
import { claudeCliStatus, updateClaudeCli } from "../claude-executable.ts";
import { loadHostSettings, updateHostSettings } from "../host-settings.ts";
import { checkProjectsFolder } from "../projects-folder.ts";
import type { HandlerContext } from "./handler-context.ts";

export function registerSettingsHandlers({ handle, broadcast }: HandlerContext): void {
  handle(HARNESS_METHODS.settingsGet, async () => loadHostSettings());
  handle(HARNESS_METHODS.settingsUpdate, async (p) => {
    const patch = { ...p.patch };
    if ("projectsFolder" in patch) patch.projectsFolder = await checkProjectsFolder(patch.projectsFolder);
    const next = await updateHostSettings(patch);
    broadcast(SETTINGS_NOTIFICATIONS.settingsChanged, next);
    return next;
  });
  handle(HARNESS_METHODS.claudeCliStatus, async () => claudeCliStatus());
  handle(HARNESS_METHODS.claudeCliUpdate, async () => updateClaudeCli());
}
