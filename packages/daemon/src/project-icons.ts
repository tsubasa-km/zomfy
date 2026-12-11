import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Project, ProjectIconChoice, ProjectIconImage } from "@zomfy/protocol";
import { ICON_CAP, imageDataUrl } from "./favicons.ts";
import { git } from "./git-cli.ts";
import { imageSize, imageTypeOf } from "./image-info.ts";

// A project's own icon (docs/specs/project-icons.md): found in well-known places of its folder and of the
// packages one and two folders below, never by reading whole trees. Told by its bytes, capped in size, and
// handed to the window as a data: URL, which shows it as an image only.

/** Where icons are kept, below the project's folder or a package; earlier wins between equals. */
const PLACES = ["", "public", "static", "app", "src/app", "src-tauri/icons", "assets", "src/assets", "src", "icons", "public/icons", "public/images", "assets/icons", "assets/images", "images", "resources", ".idea"];
/** Dependencies, build output and the like; hidden folders are left out too. */
const SKIPPED = new Set(["node_modules", "bower_components", "vendor", "dist", "build", "out", "target", "bin", "obj", "coverage", "venv", "__pycache__", "pods", "tmp", "temp", "logs"]);
const IMAGE = /^(.+)\.(svg|png|ico|webp|jpe?g)$/i;
const NOT_A_MARK = /mask|pinned|safari|mono|badge|banner|social|wordmark|sprite|^og[-_]/;
const MAX_PACKAGES = 150;
const MAX_READ = 40;
const MAX_CANDIDATES = 12;
const FRESH_MS = 10 * 60_000;

/** How much a file name reads as the project's mark, lower first; null for another image. */
export function iconNameRank(file: string, place: string): number | null {
  const stem = IMAGE.exec(file)?.[1]?.toLowerCase();
  if (!stem || NOT_A_MARK.test(stem)) return null;
  if (place === ".idea") return stem === "icon" ? 4 : null;
  if (/^favicon([-_.]?\d+(x\d+)?)?$/.test(stem)) return 0;
  if (place === "src-tauri/icons") return stem === "icon" || /^\d+x\d+(@2x)?$/.test(stem) ? 1 : null;
  if (/^(app[-_]?)?icon([-_.]?\d+(x\d+)?)?$/.test(stem) || /^favicon[-_]/.test(stem)) return 1;
  if (/^(apple-touch-icon|android-chrome)/.test(stem)) return 2;
  if (/^logo([-_.].*)?$|[-_](logo|icon)$/.test(stem)) return 3;
  return null;
}

interface Found {
  path: string;
  score: number;
}

/** The folders in `dir` worth looking into. */
async function subfolders(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && !e.name.startsWith(".") && !SKIPPED.has(e.name.toLowerCase())).map((e) => e.name).sort();
}

/** The project's folder ("") and the folders one and two below it. */
async function packagesOf(root: string): Promise<{ path: string; depth: number }[]> {
  const first = await subfolders(root);
  const out = [{ path: "", depth: 0 }, ...first.map((path) => ({ path, depth: 1 }))];
  for (const path of first) {
    if (out.length >= MAX_PACKAGES) break;
    out.push(...(await subfolders(join(root, path))).map((name) => ({ path: `${path}/${name}`, depth: 2 })));
  }
  return out.slice(0, MAX_PACKAGES);
}

async function iconFiles(root: string): Promise<Found[]> {
  const found = new Map<string, number>();
  for (const { path, depth } of await packagesOf(root)) {
    await Promise.all(
      PLACES.map(async (place, at) => {
        const folder = [path, place].filter(Boolean).join("/");
        // A link could lead out of the project: readdir says which entries are files themselves.
        const entries = await readdir(join(root, folder), { withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
          const rank = entry.isFile() ? iconNameRank(entry.name, place) : null;
          if (rank === null) continue;
          const file = folder ? `${folder}/${entry.name}` : entry.name;
          // Both `public` as a place and `public` as a package come here: the nearer reading counts.
          const score = rank * 10 + depth * 8 + at / 100;
          found.set(file, Math.min(score, found.get(file) ?? Infinity));
        }
      }),
    );
  }
  return [...found].map(([path, score]) => ({ path, score })).sort((a, b) => a.score - b.score || a.path.localeCompare(b.path));
}

/** Of `paths`, those git ignores; none where git cannot say. */
async function ignoredPaths(root: string, paths: string[]): Promise<Set<string>> {
  if (paths.length === 0) return new Set();
  const out = await git(root, ["-c", "core.quotePath=false", "check-ignore", "--", ...paths], { quiet: true, timeoutMs: 5_000 }).catch(() => "");
  return new Set(out.split("\n").map((line) => line.trim()).filter(Boolean));
}

/** The image a file holds; an error says why it cannot be an icon. */
async function readIcon(file: string): Promise<{ bytes: Uint8Array; type: string }> {
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw new Error(`${file} is not a file on this host.`);
  if (info.size > ICON_CAP) throw new Error(`${file} is larger than ${ICON_CAP / 1024} KB.`);
  const bytes = new Uint8Array(await readFile(file));
  const type = imageTypeOf(bytes);
  if (!type) throw new Error(`${file} is not a PNG, SVG, ICO, WebP or JPEG image.`);
  return { bytes, type };
}

interface Candidate extends ProjectIconImage {
  square: boolean;
}

/** The images in `root` that read as the project's mark, best first; wide ones last. */
export async function findProjectIcons(root: string, isGit: boolean): Promise<Candidate[]> {
  const files = await iconFiles(root);
  const ignored = isGit ? await ignoredPaths(root, files.slice(0, MAX_READ * 2).map((f) => f.path)) : new Set<string>();
  const read: (Candidate & { score: number })[] = [];
  const seen = new Set<string>();
  for (const { path, score } of files.filter((f) => !ignored.has(f.path)).slice(0, MAX_READ)) {
    const image = await readIcon(join(root, path)).catch(() => null);
    if (!image) continue;
    const dataUrl = imageDataUrl(image.type, image.bytes);
    if (seen.has(dataUrl)) continue;
    seen.add(dataUrl);
    const size = imageSize(image.bytes, image.type);
    const square = !size || Math.max(size.width, size.height) <= Math.min(size.width, size.height) * 1.25;
    const vector = image.type === "image/svg+xml";
    const small = !vector && size !== null && Math.max(size.width, size.height) < 32;
    read.push({ path, dataUrl, square, score: score + (square ? 0 : 1000) + (vector ? -2 : 0) + (small ? 15 : 0) });
  }
  return read
    .sort((a, b) => a.score - b.score)
    .slice(0, MAX_CANDIDATES)
    .map(({ path, dataUrl, square }) => ({ path, dataUrl, square }));
}

/** A well-formed choice, or null for automatic. */
export function iconChoice(value: ProjectIconChoice | null | undefined): ProjectIconChoice | null {
  if (value?.kind === "initials") return { kind: "initials" };
  const path = value?.kind === "file" && typeof value.path === "string" ? value.path.trim() : "";
  return path ? { kind: "file", path } : null;
}

type IconProject = Pick<Project, "id" | "path" | "kind" | "icon">;

/** Projects' icons, looked for one project at a time and kept ten minutes. */
export class ProjectIcons {
  private readonly kept = new Map<string, { root: string; at: number; icons: Promise<Candidate[]> }>();
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly now: () => number = Date.now) {}

  private find(project: IconProject, fresh = false): Promise<Candidate[]> {
    const kept = this.kept.get(project.id);
    if (!fresh && kept && kept.root === project.path && this.now() - kept.at < FRESH_MS) return kept.icons;
    const icons = this.last.then(() => findProjectIcons(project.path, project.kind === "git")).catch(() => []);
    this.last = icons;
    this.kept.set(project.id, { root: project.path, at: this.now(), icons });
    return icons;
  }

  async candidates(project: IconProject): Promise<ProjectIconImage[]> {
    return (await this.find(project, true)).map(({ path, dataUrl }) => ({ path, dataUrl }));
  }

  /** The project's icon now; a saved file that is gone gives way to the one found. */
  async current(project: IconProject): Promise<ProjectIconImage | null> {
    return this.chosen(project, project.icon ?? null).catch(() => this.chosen(project, null));
  }

  /** The icon `choice` gives; an error when its file cannot be one. */
  async chosen(project: IconProject, choice: ProjectIconChoice | null): Promise<ProjectIconImage | null> {
    const wanted = iconChoice(choice);
    if (wanted?.kind === "initials") return null;
    if (wanted) {
      const { bytes, type } = await readIcon(resolve(project.path, wanted.path));
      return { path: wanted.path, dataUrl: imageDataUrl(type, bytes) };
    }
    const best = (await this.find(project)).find((icon) => icon.square);
    return best ? { path: best.path, dataUrl: best.dataUrl } : null;
  }
}
