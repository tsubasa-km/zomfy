// First, so the stored state is in its current form before any store reads it.
import "./storage-at-start";
import React from "react";
import ReactDOM from "react-dom/client";
import { WINDOW_ROLE } from "./lib/window-role";
import { installLinkRouting } from "./lib/link-routing";
import { followLanguageChanges } from "./i18n/i18n";
import { STORAGE_KEY } from "./stores/settings-store";
import { ErrorBoundary, ViewError } from "./components/ErrorBoundary";
import { startThreadEvents } from "./app/thread-events";
import { startHostEvents } from "./app/host-events";
import { startPinsHandover } from "./app/pins-handover";
import { startManagerCalls } from "./manager/manager-calls";
import { startChatUsageEvents } from "./app/chat-usage-events";
import { watchProjectMemorySaves, watchTabLayoutSaves } from "@/features/layout";
import { watchStartTabSaves } from "./stores/start-tab-store";
import { FeedbackTool } from "@/features/feedback";
import { startMasterEvents } from "@/features/master";

// Every window's threads follow the daemon link's events (daemon/events.ts) before any host connects.
startThreadEvents();
startHostEvents();
startPinsHandover();
startManagerCalls();
startChatUsageEvents();
startMasterEvents();
watchTabLayoutSaves();
watchProjectMemorySaves();
watchStartTabSaves();
// Both roots show links (chats, panels), and the webview has no opener of its own.
installLinkRouting();
followLanguageChanges(STORAGE_KEY);
// A profiling build (scripts/preview.ts --profile) lets a measurement drive the stores.
if (import.meta.env.VITE_ZOMFY_PERF) void import("./dev/perf-hook").then((m) => m.installPerfHook());

// Pop-outs (the dashboard, a workspace) load only their own root, so the app shell's startup work does not run twice.
const Root =
  WINDOW_ROLE === "dashboard"
    ? React.lazy(() => import("./components/DashboardWindow"))
    : WINDOW_ROLE === "pane"
      ? React.lazy(() => import("./components/PaneWindow"))
      : React.lazy(() => import("./App"));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {/* A render error shows what broke instead of a blank window. */}
    <ErrorBoundary fallback={(error, reset) => <div className="flex h-screen bg-background text-foreground"><ViewError error={error} onRetry={reset} whole /></div>}>
      <React.Suspense fallback={null}>
        <Root />
      </React.Suspense>
      {/* The feedback tool, while it is on: in the dev server always, else when Settings turns it on. */}
      <FeedbackTool />
    </ErrorBoundary>
  </React.StrictMode>,
);
