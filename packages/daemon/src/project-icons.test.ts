import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { imageSize, imageTypeOf } from "./image-info.ts";
import { findProjectIcons, iconChoice, iconNameRank, ProjectIcons } from "./project-icons.ts";

// A project's own icon (docs/specs/project-icons.md).

const svg = (width = 32, height = 32, id = "") => `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" id="${id}"/>`;
function png(size: number): Uint8Array {
  const bytes = new Uint8Array(40);
  bytes.set([0x89, 0x50, 0x4e, 0x47]);
  new DataView(bytes.buffer).setUint32(16, size);
  new DataView(bytes.buffer).setUint32(20, size);
  return bytes;
}

const made: string[] = [];
function folder(files: Record<string, string | Uint8Array>): string {
  const root = mkdtempSync(join(tmpdir(), "zomfy-icons-"));
  made.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}
afterEach(() => {
  for (const root of made.splice(0)) rmSync(root, { recursive: true, force: true });
});
const paths = async (root: string, isGit = false) => (await findProjectIcons(root, isGit)).map((i) => i.path);
const project = (path: string) => ({ id: "p", path, kind: "folder" as const });

describe("finding a project's icon", () => {
  test("a favicon before an app icon before a logo; the project's own before a package's", async () => {
    const root = folder({
      "assets/logo.svg": svg(32, 32, "logo"),
      "src-tauri/icons/128x128.png": png(128),
      "public/favicon.svg": svg(32, 32, "favicon"),
      "apps/web/public/favicon.svg": svg(32, 32, "nested"),
    });
    expect(await paths(root)).toEqual(["public/favicon.svg", "src-tauri/icons/128x128.png", "apps/web/public/favicon.svg", "assets/logo.svg"]);
  });

  test("not in dependencies, build output or hidden folders", async () => {
    const root = folder({ "node_modules/x/favicon.svg": svg(), "dist/favicon.svg": svg(), ".cache/favicon.svg": svg(), ".idea/icon.svg": svg(16, 16, "idea") });
    expect(await paths(root)).toEqual([".idea/icon.svg"]);
  });

  test("not what git ignores", async () => {
    const root = folder({ ".gitignore": "generated/\n", "generated/favicon.svg": svg(), "public/favicon.svg": svg(32, 32, "own") });
    Bun.spawnSync(["git", "init", "-q"], { cwd: root, windowsHide: true });
    expect(await paths(root, true)).toEqual(["public/favicon.svg"]);
  });

  test("a tiny image after one that reads at 16 to 20 px; the same image once", async () => {
    const root = folder({ "favicon.png": png(16), "public/favicon.png": png(64), "static/favicon.png": png(64) });
    expect(await paths(root)).toEqual(["public/favicon.png", "favicon.png"]);
  });

  test("not a file that is no image, is too large, or is a mask or banner", async () => {
    const root = folder({ "favicon.png": "<html>", "favicon.svg": svg() + " ".repeat(300 * 1024), "public/favicon-mask.svg": svg(), "public/logo-banner.svg": svg() });
    expect(await paths(root)).toEqual([]);
  });

  test("a wide logo is offered last and never taken by itself", async () => {
    const root = folder({ "assets/logo.svg": svg(300, 60), ".idea/icon.svg": svg(16, 16) });
    expect(await paths(root)).toEqual([".idea/icon.svg", "assets/logo.svg"]);
    const wide = folder({ "assets/logo.svg": svg(300, 60) });
    expect(await new ProjectIcons().current(project(wide))).toBeNull();
  });

  test("names that read as a mark", () => {
    expect(["favicon.ico", "icon.png", "apple-touch-icon.png", "logo-dark.svg", "photo.png", "icon.txt"].map((f) => iconNameRank(f, "public"))).toEqual([0, 1, 2, 3, null, null]);
    expect(iconNameRank("Square30x30Logo.png", "src-tauri/icons")).toBeNull();
  });
});

describe("the person's choice", () => {
  test("a file, the initials, or automatic; a saved file that is gone is automatic", async () => {
    const root = folder({ "favicon.svg": svg(), "art/other.svg": svg(32, 32, "other"), "notes.txt": "hello" });
    const icons = new ProjectIcons();
    expect((await icons.current(project(root)))?.path).toBe("favicon.svg");
    expect((await icons.current({ ...project(root), icon: { kind: "file", path: "art/other.svg" } }))?.path).toBe("art/other.svg");
    expect(await icons.current({ ...project(root), icon: { kind: "initials" } })).toBeNull();
    expect((await icons.current({ ...project(root), icon: { kind: "file", path: "gone.png" } }))?.path).toBe("favicon.svg");
    expect(icons.chosen(project(root), { kind: "file", path: "notes.txt" })).rejects.toThrow("is not a PNG");
  });

  test("only a well-formed choice is kept", () => {
    expect(iconChoice({ kind: "file", path: "  " })).toBeNull();
    expect(iconChoice({ kind: "file", path: " a.png " })).toEqual({ kind: "file", path: "a.png" });
    expect(iconChoice({ kind: "script" } as never)).toBeNull();
  });
});

test("an image's type comes from its bytes, its size from its header", () => {
  const ico = new Uint8Array([0, 0, 1, 0, 2, 0, 16, 16, ...Array(14).fill(0), 48, 48, ...Array(14).fill(0)]);
  expect([imageTypeOf(png(8)), imageTypeOf(ico), imageTypeOf(new TextEncoder().encode(svg())), imageTypeOf(new TextEncoder().encode("<html><svg></html>"))]).toEqual(["image/png", "image/x-icon", "image/svg+xml", null]);
  expect(imageSize(png(64), "image/png")).toEqual({ width: 64, height: 64 });
  expect(imageSize(ico, "image/x-icon")).toEqual({ width: 48, height: 48 });
  expect(imageSize(new TextEncoder().encode(svg(300, 60)), "image/svg+xml")).toEqual({ width: 300, height: 60 });
  expect(imageSize(new Uint8Array(4), "image/png")).toBeNull();
});
