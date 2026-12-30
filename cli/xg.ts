import { access, readFile, readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { errors, type Locator } from "playwright-core";
import { CommandError, checkedWrite, chromePath, exits, extension, root, runFixture, sha256 } from "./browser";
import { fixtureUrl, photoKey, photoUrl, posts, type Theme, type View } from "./fixture";
import pkg from "../package.json";

const commands = {
  help: "help",
  describe: "describe [--json]",
  check: "check [--json]",
  status: "status [--json]",
  shot: "shot [--theme light|dim|dark] [--width N] [--view feed|post] [--out FILE] [--json]",
  save: "save POST [--json]",
  zip: "zip POST [--json]",
  copy: "copy POST [--json]",
};
const postIndex = posts.map(({ id, handle, photos, failure }) => ({ id, handle, photos: photos.length, failure }));
const help = `X Grabber ${pkg.version}\n\n${Object.values(commands).map(command => `bun xg ${command}`).join("\n")}\n\nFixture posts: ${postIndex.map(post => `${post.id} (${post.handle})`).join(", ")}`;

function parse(args: string[]): { command: string; postId?: string; theme: Theme; view: View; width: number; out?: string } {
  const name = args.shift() ?? "help";
  const command = name === "--help" || name === "-h" ? "help" : name;
  if (!Object.hasOwn(commands, command)) throw new CommandError("usage", `Unknown command ${name}. Run bun xg help.`);
  const positionals: string[] = [];
  const flags = new Map<string, string>();
  while (args.length) {
    const arg = args.shift()!;
    if (!arg.startsWith("-")) {
      positionals.push(arg);
      continue;
    }
    if (command !== "shot" || !["--theme", "--width", "--view", "--out"].includes(arg) || flags.has(arg)) {
      throw new CommandError("usage", `Unexpected argument ${arg}. Run bun xg help.`);
    }
    const value = args.shift();
    if (!value || value.startsWith("-")) throw new CommandError("usage", `${arg} needs a value.`);
    flags.set(arg, value);
  }
  const needsPost = ["save", "zip", "copy"].includes(command);
  if (positionals.length !== Number(needsPost)) throw new CommandError("usage", `Use bun xg ${commands[command as keyof typeof commands]}.`);
  const theme = flags.get("--theme") ?? "light";
  const view = flags.get("--view") ?? "feed";
  const width = Number(flags.get("--width") ?? 760);
  if (theme !== "light" && theme !== "dim" && theme !== "dark") throw new CommandError("usage", "Choose --theme light, dim or dark.");
  if (view !== "feed" && view !== "post") throw new CommandError("usage", "Choose --view feed or post.");
  if (!Number.isInteger(width) || width < 240 || width > 2400) throw new CommandError("usage", "Choose an integer --width from 240 to 2400.");
  return { command, postId: positionals[0], theme, view, width, out: flags.get("--out") };
}

async function checkManifest() {
  let manifest;
  try {
    manifest = JSON.parse(await readFile(join(extension, "manifest.json"), "utf8"));
  } catch {
    throw new CommandError("invalid_extension", "extension/manifest.json is missing or invalid JSON.");
  }
  function assert(condition: unknown, message: string): asserts condition {
    if (!condition) throw new CommandError("invalid_extension", message);
  }
  assert(manifest?.manifest_version === 3 && manifest.name === "X Grabber" && manifest.version === pkg.version, "Use MV3 with the package name and version.");
  assert(JSON.stringify(manifest.permissions) === '["downloads"]', "The manifest must request exactly the downloads permission.");
  for (const key of ["host_permissions", "optional_host_permissions", "optional_permissions", "web_accessible_resources", "action", "options_page", "options_ui", "externally_connectable"]) {
    assert(!(key in manifest), `Remove ${key} from the manifest.`);
  }
  assert(manifest.background?.service_worker === "background.js", "Set the background service worker to background.js.");
  const scripts = manifest.content_scripts;
  assert(Array.isArray(scripts) && scripts.length === 1, "Declare one content script on https://x.com/*.");
  const [script] = scripts;
  assert(JSON.stringify(script?.matches) === '["https://x.com/*"]'
    && (!script.world || script.world === "ISOLATED") && !script.all_frames
    && JSON.stringify(script.js) === '["content.js"]'
    && JSON.stringify(script.css) === '["content.css"]', "Scope the content script to the isolated world of X top-level pages.");
  for (const file of ["background.js", "content.js", "content.css"]) {
    assert(await access(join(extension, file)).then(() => true, () => false), `Missing extension/${file}.`);
  }
}

async function terminalState(button: Locator, states: string[]) {
  await button.click();
  for (let attempt = 0; attempt < 160; attempt++) {
    const state = await button.getAttribute("data-state", { timeout: 1000 });
    if (state && states.includes(state)) return state;
    await Bun.sleep(100);
  }
  throw new CommandError("timeout", `Button did not reach ${states.join(" or ")}.`);
}

async function downloadedFiles(downloads: string) {
  const entries = await readdir(downloads, { recursive: true, withFileTypes: true });
  return entries.filter(entry => entry.isFile()).map(entry => relative(downloads, join(entry.parentPath, entry.name)));
}

async function save(post: typeof posts[number]) {
  return runFixture({ loadExtension: true }, async ({ page, downloads, originals, requests }) => {
    await page.goto(fixtureUrl("feed", "light"));
    const button = page.locator(`[data-xgrabber-post="${post.id}"] button[data-xgrabber=save]`);
    const state = await terminalState(button, ["saved", "partial"]);
    const directory = join(downloads, "X Grabber", `${post.handle} ${post.id}`);
    const names = (await readdir(directory).catch(error => {
      if (error.code === "ENOENT") return [];
      throw error;
    })).sort();
    const strays = (await downloadedFiles(downloads)).filter(path => !path.startsWith(join("X Grabber", `${post.handle} ${post.id}`)));
    const files = await Promise.all(names.map(async name => {
      const order = Number(name.split(".")[0]);
      const photo = post.photos[order - 1];
      const expected = photo === undefined ? undefined : originals.get(photoKey(post, photo));
      const data = await readFile(join(directory, name));
      const expectedSha256 = expected ? sha256(expected) : null;
      const digest = sha256(data);
      const matchesOriginal = name === `${String(order).padStart(2, "0")}.png` && digest === expectedSha256;
      return { name, order, photo, size: data.length, sha256: digest, expectedSha256, matchesOriginal };
    }));
    const result = {
      post: post.id, state, expected: post.photos.length, files, strays,
      requests: post.photos.map(photo => ({ photo, originalAttempts: requests.get(photoKey(post, photo)) ?? 0 })),
    };
    if (strays.length || files.some(file => !file.matchesOriginal) || (state === "saved" && files.length !== post.photos.length)) {
      throw new CommandError("verification_failed", "Downloaded files did not match the fixture originals.", result);
    }
    if (state === "partial") throw new CommandError("save_partial", "The extension reported a partial save.", result);
    return result;
  });
}

async function zip(post: typeof posts[number]) {
  return runFixture({ loadExtension: true }, async ({ page, downloads, originals, requests }) => {
    await page.goto(fixtureUrl("feed", "light"));
    const button = page.locator(`[data-xgrabber-post="${post.id}"] button[data-xgrabber=zip]`);
    const state = await terminalState(button, ["started", "failed"]);
    const name = `${post.handle} ${post.id}.zip`;
    const path = join(downloads, name);
    const label = await button.getAttribute("aria-label");
    const attempts = () => post.photos.map(photo => ({ photo, originalAttempts: requests.get(photoKey(post, photo)) ?? 0 }));
    if (state === "failed") {
      const files = await readdir(downloads, { recursive: true });
      const result = { post: post.id, state, label, archive: null, files, requests: attempts() };
      if (files.length) throw new CommandError("verification_failed", "A failed ZIP left download files.", result);
      throw new CommandError("archive_failed", "The extension reported a failed ZIP with no archive.", result);
    }
    for (let attempt = 0; attempt < 50 && !(await Bun.file(path).exists()); attempt++) await Bun.sleep(100);
    const verify = Bun.spawnSync(["unzip", "-tqq", path], { stderr: "pipe", stdout: "pipe", timeout: 4000 });
    if (verify.exitCode !== 0) {
      throw new CommandError("verification_failed", "The download did not produce a valid ZIP archive.", { post: post.id, state, name });
    }
    const list = Bun.spawnSync(["unzip", "-Z1", path], { stderr: "pipe", stdout: "pipe", timeout: 4000 });
    if (list.exitCode !== 0) throw new CommandError("verification_failed", "Could not list the ZIP entries.");
    const names = list.stdout.toString().trimEnd().split("\n");
    const methods = Bun.spawnSync(["unzip", "-Zv", path], { stderr: "pipe", stdout: "pipe", timeout: 4000 }).stdout.toString()
      .match(/compression method:\s+.+/g) ?? [];
    const stored = methods.length === names.length && methods.every(method => method.includes("none (stored)"));
    const strays = (await downloadedFiles(downloads)).filter(file => file !== name);
    const entries = names.map((entry, index) => {
      const order = index + 1;
      const photo = post.photos[index];
      const expected = photo === undefined ? undefined : originals.get(photoKey(post, photo));
      const expectedSha256 = expected ? sha256(expected) : null;
      const expectedName = `${String(order).padStart(2, "0")}.png`;
      const extracted = entry === expectedName ? Bun.spawnSync(["unzip", "-p", path, entry], {
        stderr: "pipe", stdout: "pipe", timeout: 4000,
      }) : undefined;
      const size = extracted?.stdout?.length ?? 0;
      const digest = extracted?.exitCode === 0 ? sha256(extracted.stdout) : null;
      return { name: entry, order, photo, size, sha256: digest, expectedSha256, matchesOriginal: Boolean(digest && digest === expectedSha256) };
    });
    const result = {
      post: post.id, state, label, archive: { name, size: Bun.file(path).size, integrity: "passed", stored }, strays,
      entries, requests: attempts(),
    };
    if (!stored || strays.length || entries.length !== post.photos.length || entries.some(entry => !entry.matchesOriginal)) {
      throw new CommandError("verification_failed", "ZIP entries did not match the ordered fixture originals.", result);
    }
    return result;
  });
}

function matchesOriginalUrl(value: string, expected?: string) {
  const actual = URL.parse(value);
  const original = expected ? new URL(expected) : null;
  return Boolean(actual && original && actual.origin === original.origin && actual.pathname === original.pathname
    && actual.searchParams.get("format") === "png" && actual.searchParams.get("name") === "orig");
}

async function copy(post: typeof posts[number]) {
  return runFixture({ loadExtension: true }, async ({ context, page, originals }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "https://x.com" });
    await page.goto(fixtureUrl("feed", "light"));
    const button = page.locator(`[data-xgrabber-post="${post.id}"] button[data-xgrabber=copy]`);
    const state = await terminalState(button, ["copied", "failed"]);
    if (state === "failed") throw new CommandError("copy_failed", "The extension reported a failed copy.", { post: post.id, state });
    const { items, links, sources } = await page.evaluate(async () => {
      const clipboard = await navigator.clipboard.read();
      const items = clipboard.map(item => item.types);
      const plainItem = clipboard.find(item => item.types.includes("text/plain"));
      const htmlItem = clipboard.find(item => item.types.includes("text/html"));
      const plain = plainItem ? await (await plainItem.getType("text/plain")).text() : "";
      const html = htmlItem ? await (await htmlItem.getType("text/html")).text() : "";
      const images = Array.from(new DOMParser().parseFromString(html, "text/html").images);
      return {
        items, links: plain.split(/\r?\n/).filter(Boolean),
        sources: images.map(image => image.getAttribute("src") ?? ""),
      };
    });
    const expected = post.photos.map(photo => photoUrl(post, photo, "orig"));
    const embeddedImages = sources.filter((source, index) => {
      const data = /^data:image\/png;base64,(.+)$/.exec(source)?.[1];
      const photo = post.photos[index];
      const original = photo === undefined ? undefined : originals.get(photoKey(post, photo));
      return Boolean(data && original && sha256(Buffer.from(data, "base64")) === sha256(original));
    }).length;
    const linkedImages = sources.filter((source, index) => matchesOriginalUrl(source, expected[index])).length;
    const label = await button.getAttribute("aria-label");
    const result = { post: post.id, state, label, items, imageCount: sources.length, embeddedImages, linkedImages, links };
    if (items.length !== 1 || sources.length !== expected.length || embeddedImages + linkedImages !== expected.length
      || links.length !== expected.length || links.some((url, index) => !matchesOriginalUrl(url, expected[index]))) {
      throw new CommandError("verification_failed", "Clipboard data did not contain ordered original links and images.", result);
    }
    return result;
  });
}

async function shot(theme: Theme, width: number, view: View, out?: string) {
  return runFixture({ loadExtension: true, width }, async ({ page }) => {
    await page.goto(fixtureUrl(view, theme));
    const buttons = page.locator("[data-xgrabber-post] button[data-xgrabber]");
    await buttons.first().waitFor({ state: "visible" });
    const controls = await buttons.evaluateAll(elements => elements.map(button => ({
      post: button.closest("[data-xgrabber-post]")?.getAttribute("data-xgrabber-post"),
      action: button.getAttribute("data-xgrabber"),
      state: button.getAttribute("data-state"),
      label: button.getAttribute("aria-label"),
      text: button.textContent?.trim(),
    })));
    const png = await page.screenshot({ animations: "disabled" });
    const file = out ? resolve(out) : null;
    if (file) await checkedWrite(file, png);
    return { theme, width, view, file, controls, ...(file ? {} : { pngBase64: png.toString("base64") }) };
  });
}

async function main(args: string[]) {
  const { command, postId, theme, view, width, out } = parse(args);
  if (command === "help") return { help };
  if (command === "describe") return { name: pkg.name, version: pkg.version, commands, exits, posts: postIndex };
  if (command === "status") {
    const manifest = await checkManifest().then(() => ({ valid: true }), error => ({ valid: false, message: error.message }));
    const chrome = await chromePath().catch(() => null);
    return { name: pkg.name, version: pkg.version, mode: "local-fixture", ready: Boolean(chrome && manifest.valid), chrome, manifest, controls: ["save", "zip", "copy"], posts: postIndex };
  }
  await checkManifest();
  if (command === "check") {
    const compiler = [process.execPath, join(root, "node_modules/typescript/bin/tsc"), "--project", join(root, "tsconfig.json")];
    for (const flags of [[], ["--checkJs", "false", "--noImplicitAny", "true", "--strictNullChecks", "true"]]) {
      const checker = Bun.spawnSync([...compiler, ...flags], { stdout: "pipe", stderr: "pipe", timeout: 15_000 });
      if (checker.exitCode !== 0) {
        throw new CommandError("invalid_extension", "Type check failed.", { diagnostics: checker.stdout.toString() + checker.stderr.toString() });
      }
    }
    return { version: pkg.version, types: "passed", manifest: "passed" };
  }
  if (command === "shot") return shot(theme, width, view, out);
  const post = posts.find(post => post.id === postId);
  if (!post) throw new CommandError("not_found", `Unknown fixture post ${postId}. Run bun xg describe --json for post IDs.`);
  if (post.photos.length < 2) throw new CommandError("not_found", `Fixture post ${post.id} has fewer than two photos, so X Grabber stays hidden.`);
  if (command === "save") return save(post);
  if (command === "zip") return zip(post);
  return copy(post);
}

const args = process.argv.slice(2);
const json = args.includes("--json");
try {
  const result = await main(args.filter(arg => arg !== "--json"));
  console.log(json || !("help" in result) ? JSON.stringify(result, null, json ? 0 : 2) : result.help);
} catch (error) {
  const problem = error instanceof CommandError ? error : new CommandError(
    error instanceof errors.TimeoutError ? "timeout" : "runtime",
    error instanceof Error ? error.message : String(error),
  );
  const result = { error: { code: problem.code, message: stripVTControlCharacters(problem.message) }, ...problem.result };
  if (json) console.log(JSON.stringify(result));
  else console.error(JSON.stringify(result, null, 2));
  process.exitCode = exits[problem.code];
}
