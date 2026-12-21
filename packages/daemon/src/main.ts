import * as acp from "@agentclientprotocol/sdk";
import { Readable, Writable } from "node:stream";
import { createHarnessAgent } from "./harness-agent.ts";
import { serveWebSocket } from "./websocket-server.ts";
import { ProjectRegistry } from "./project-registry";
import { SessionRegistry } from "./session-registry.ts";
import { folderProjects } from "./thread-project.ts";
import { TerminalManager } from "./terminal-manager.ts";
import { join } from "node:path";
import { keepLogIn, log } from "./log.ts";
import { runManagerMcpBridge } from "./manager-mcp-bridge.ts";
import { pruneChatAttachments } from "./chat-attachment-files.ts";
import { HARNESS_HOME, takeHomeMigrationLog } from "./harness-home.ts";
import { retireLegacyHomeAtStart } from "./legacy-home-retire.ts";
import { migrateFolderRecord } from "./folder-record-migration.ts";
import { migrateClaudeCommand } from "./claude-command-migration.ts";
import { migrateBotsToMaster } from "./master-migration.ts";
import { defaultMasterDir } from "./master-home.ts";
import { liveEnvironment } from "./user-environment.ts";

const DEFAULT_PORT = 7801;
const bridgeIndex = process.argv.indexOf("--mcp-bridge");
if (bridgeIndex !== -1) {
  // An agent's stdio MCP server, not a daemon: relay and exit with stdin.
  await runManagerMcpBridge(process.argv[bridgeIndex + 1] ?? "");
  process.exit(0);
}
// The daemon windows reach keeps its log in a file; a --stdio daemon's client owns its stderr, and a
// second writer would break the file's rotation (docs/specs/daemon-log-file.md).
if (!process.argv.includes("--stdio")) keepLogIn(join(HARNESS_HOME, "logs"));
for (const line of takeHomeMigrationLog()) log(line);
// Before any store loads: stored paths under the legacy home move to the new one.
await retireLegacyHomeAtStart(log).catch((error) => log(`retiring the legacy home failed: ${error}`));
// Stored state from before the folder record was renamed, carried over once (R1a).
await migrateFolderRecord(HARNESS_HOME, log).catch((error) => log(`carrying the folder record over failed: ${error}`));
// Claude's command, once a host setting, is Claude's launch command (docs/specs/per-agent-settings.md).
await migrateClaudeCommand(HARNESS_HOME, log).catch((error) => log(`moving Claude's command failed: ${error}`));
// The bots become one Master, once (docs/specs/master/overview.md); a WSL or SSH host keeps none.
await migrateBotsToMaster({ home: HARNESS_HOME, masterDir: defaultMasterDir(), remoteHost: process.argv.includes("--remote-host"), log }).catch(
  (error) => log(`moving the bots to the Master failed: ${error}`),
);
const folders = new ProjectRegistry();
await folders.load();
const sessions = new SessionRegistry(folderProjects(folders));
await sessions.load();
await sessions.adoptFloatingFolder(folders.floatingFolderId);
void pruneChatAttachments().catch((error) => log(`attachment cleanup failed: ${error}`));
// The person's environment as the daemon starts, so a variable removed later is told from one the launcher set.
liveEnvironment().prime();
// Inline terminals of chats deleted while the host was down are dropped on restore.
const agent = createHarnessAgent(folders, sessions, new TerminalManager((id) => sessions.get(id) !== undefined), {
  remoteGateway: !process.argv.includes("--stdio"),
  // The desktop app starts its WSL and SSH daemons with this flag (docs/specs/master/overview.md).
  remoteHost: process.argv.includes("--remote-host"),
});

if (process.argv.includes("--stdio")) {
  // For ACP clients that launch the agent themselves (Zed, Orca).
  agent.connect(
    acp.ndJsonStream(
      Writable.toWeb(process.stdout),
      // process.stdin yields Buffers, which are Uint8Arrays.
      Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>,
    ),
  );
  log("ready on stdio");
} else {
  const portArg = process.argv.find((arg) => arg.startsWith("--port="));
  await serveWebSocket(agent, portArg ? Number(portArg.slice(7)) : DEFAULT_PORT, {
    printConnection: process.argv.includes("--print-connection"),
  });
}
