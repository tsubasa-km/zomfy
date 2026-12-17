// A feedback bundle on disk (docs/specs/dev-feedback-overlay.md, docs/specs/feedback-to-issues.md):
// the window sends its images and payload one request at a time; the daemon writes them to
// `<os temp>/zomfy-feedback/<id>/` with feedback.json, feedback.md for an agent to read, and the
// short summary for a chat.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FeedbackBox, FeedbackBundleRef, FeedbackDrawing, FeedbackImage, FeedbackPayload, FeedbackPin, FeedbackPoint as Point, FeedbackSource } from "@zomfy/protocol";

export function feedbackBaseDir(env: Record<string, string | undefined> = process.env): string {
  return env.ZOMFY_FEEDBACK_DIR ?? join(tmpdir(), "zomfy-feedback");
}

export const viewShotName = (view: number) => `screenshot-${view}.png`;
export const cropName = (mark: number) => `element-${mark}.png`;

export function imageName(image: FeedbackImage): string {
  if (image.kind === "overview") return "screenshot.png";
  if (!Number.isInteger(image.n) || image.n < 1) throw new Error("An image's number must be a positive integer.");
  return image.kind === "view" ? viewShotName(image.n) : cropName(image.n);
}

/** A folder name that sorts by time and is valid on every OS: `2026-11-27T09-30-12-345Z`. */
export function bundleFolderName(at: Date): string {
  return at.toISOString().replace(/[:.]/g, "-");
}

/** A bundle's folder; only an id this module made reaches the filesystem. */
function bundleDir(baseDir: string, id: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(-\d+)?$/.test(id)) throw new Error(`No feedback bundle ${id}.`);
  return join(baseDir, id);
}

export async function createBundle(baseDir: string, now: Date = new Date()): Promise<FeedbackBundleRef> {
  const base = bundleFolderName(now);
  for (let i = 0; ; i++) {
    const id = i === 0 ? base : `${base}-${i}`;
    const dir = join(baseDir, id);
    await mkdir(baseDir, { recursive: true });
    try {
      await mkdir(dir);
      return { id, dir };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

function png(dataUrl: string, what: string): Buffer {
  const match = typeof dataUrl === "string" ? /^data:image\/png;base64,(.+)$/s.exec(dataUrl) : null;
  if (!match) throw new Error(`The ${what} is not a PNG data URL.`);
  return Buffer.from(match[1]!, "base64");
}

export async function saveBundleImage(baseDir: string, id: string, image: FeedbackImage, dataUrl: string): Promise<string> {
  const name = imageName(image);
  const path = join(bundleDir(baseDir, id), name);
  await writeFile(path, png(dataUrl, name));
  return path;
}

export async function saveBundle(baseDir: string, id: string, payload: FeedbackPayload): Promise<FeedbackBundleRef & { summary: string }> {
  const dir = bundleDir(baseDir, id);
  await Promise.all([
    writeFile(join(dir, "feedback.json"), `${JSON.stringify({ ...payload, screenshot: payload.overview ? "screenshot.png" : null }, null, 2)}
`),
    writeFile(join(dir, "feedback.md"), buildFeedbackMarkdown(payload, dir)),
  ]);
  return { id, dir, summary: buildFeedbackSummary(payload, dir) };
}

/** A saved bundle's summary, read back from its feedback.json. */
export async function bundleSummary(baseDir: string, id: string): Promise<string> {
  const dir = bundleDir(baseDir, id);
  const payload = JSON.parse(await readFile(join(dir, "feedback.json"), "utf8")) as FeedbackPayload;
  return buildFeedbackSummary(payload, dir);
}

const posix = (path: string) => path.replace(/\\/g, "/");

export function formatSource(source: FeedbackSource | null): string | null {
  if (!source) return null;
  return [source.file, source.line, source.column].filter((part) => part !== null && part !== undefined).join(":");
}

const round = (value: number) => Math.round(value);
const point = ([x, y]: Point) => `(${round(x)}, ${round(y)})`;

function drawingShape(drawing: FeedbackDrawing): string {
  const first = drawing.points[0] ?? [0, 0];
  const last = drawing.points[drawing.points.length - 1] ?? first;
  if (drawing.kind === "arrow") return `arrow from ${point(first)} to ${point(last)}`;
  if (drawing.kind === "rect") {
    const x = Math.min(first[0], last[0]);
    const y = Math.min(first[1], last[1]);
    return `rectangle at ${point([x, y])}, ${round(Math.abs(last[0] - first[0]))}×${round(Math.abs(last[1] - first[1]))}`;
  }
  return `freehand stroke from ${point(first)} to ${point(last)} (${drawing.points.length} points)`;
}

function boxText(box: FeedbackBox): string {
  return `${round(box.width)}×${round(box.height)} at (${round(box.x)}, ${round(box.y)})`;
}

const quote = (text: string) => (text ? `"${text.replace(/\s+/g, " ").trim()}"` : "(none)");

/** The marks in number order, pins and drawings together. */
function marksInOrder(payload: FeedbackPayload): Array<FeedbackPin | FeedbackDrawing> {
  return [...payload.pins, ...payload.drawings].sort((a, b) => a.n - b.n);
}

function shotLines(mark: FeedbackPin | FeedbackDrawing): string[] {
  const lines = [`- Shot: ${mark.view !== null ? `\`${viewShotName(mark.view)}\`` : "(none)"}${mark.onOverview ? ", also on `screenshot.png`" : ""}`];
  if (mark.kind === "element" && mark.crop) lines.push(`- Crop: \`${cropName(mark.n)}\``);
  return lines;
}

export function buildFeedbackMarkdown(payload: FeedbackPayload, dir: string): string {
  const { context } = payload;
  const folder = posix(dir);
  const overview = marksInOrder(payload).filter((mark) => mark.onOverview).map((mark) => mark.n);
  const lines: string[] = [
    `# UI feedback ${context.at}`,
    "",
    `Folder: \`${folder}\`. Viewport ${context.viewport.width}×${context.viewport.height} CSS px at ${context.viewport.dpr}× scale; coordinates are CSS px from the viewport's top-left.`,
    "",
    "## Screenshots",
    "",
    ...payload.views.map((view) => `- \`${viewShotName(view.n)}\`: the screen when mark${view.marks.length > 1 ? "s" : ""} ${view.marks.join(", ")} ${view.marks.length > 1 ? "were" : "was"} made, with ${view.marks.length > 1 ? "them" : "it"} drawn`),
    ...(payload.overview ? [`- \`screenshot.png\`: the screen at send time${overview.length ? `, with mark${overview.length > 1 ? "s" : ""} ${overview.join(", ")} (those still on it)` : ", no marks on it"}`] : []),
    "- `element-<n>.png`: a crop around each pinned element as it was when pinned",
    "",
    "## Page at send time",
    "",
    `- URL: ${context.url}`,
    `- Title: ${context.title || "(none)"}`,
    `- Window: ${context.windowRole}, theme ${context.theme}, ${context.build} build`,
    `- Selected tabs: ${context.selectedTabs.length ? context.selectedTabs.map((tab) => `"${tab}"`).join(", ") : "(none)"}`,
    `- Focused: ${context.focused ? `\`${context.focused}\`` : "(nothing)"}`,
  ];
  for (const mark of marksInOrder(payload)) {
    lines.push("");
    if (mark.kind === "element") {
      lines.push(`## ${mark.n}. Element: ${mark.comment || "(no comment)"}`, "");
      lines.push(...shotLines(mark));
      // A production build cannot know the component or its source; the line is left out.
      if (mark.component || mark.source) lines.push(`- Component: ${mark.component ? `\`${mark.component}\`` : "(unknown)"}${mark.source ? ` at \`${formatSource(mark.source)}\`` : ""}`);
      const owners = mark.stack.filter((frame) => frame.name || frame.source).slice(0, 8);
      if (owners.length) lines.push(`- Owners: ${owners.map((frame) => `${frame.name ?? "?"}${frame.source ? ` (\`${formatSource(frame.source)}\`)` : ""}`).join(" < ")}`);
      lines.push(`- Selector: ${mark.selector ? `\`${mark.selector}\`` : "(none)"}`);
      lines.push(`- Tag: \`<${mark.tag}>\`, box ${boxText(mark.box)}`);
      lines.push(`- Text: ${quote(mark.text)}`);
      if (mark.styles.trim()) lines.push("- Styles:", "", "```css", mark.styles.trim().slice(0, 2000), "```");
    } else {
      lines.push(`## ${mark.n}. Drawing: ${mark.comment || "(no comment)"}`, "");
      lines.push(...shotLines(mark));
      lines.push(`- Shape: ${drawingShape(mark)}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/** The short Markdown the overlay puts on the clipboard, to paste into the chat with the lead agent. */
export function buildFeedbackSummary(payload: FeedbackPayload, dir: string): string {
  const lines = [`UI feedback: \`${posix(dir)}\` (read \`feedback.md\` and look at the screenshots it names)`];
  for (const mark of marksInOrder(payload)) {
    const where =
      mark.kind === "element"
        ? [mark.component ? `\`${mark.component}\`` : `\`<${mark.tag}>\``, formatSource(mark.source) ? `\`${formatSource(mark.source)}\`` : null].filter(Boolean).join(" ")
        : drawingShape(mark);
    const shot = mark.view !== null ? ` [${viewShotName(mark.view)}]` : "";
    lines.push(`${mark.n}. ${where}${shot}: ${mark.comment || "(no comment)"}`);
  }
  return lines.join("\n");
}
