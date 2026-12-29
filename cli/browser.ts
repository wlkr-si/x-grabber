import { createHash, X509Certificate } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import { createFixture } from "./fixture";

export const root = import.meta.dir + "/..";
export const extension = join(root, "extension");
export const exits = {
  usage: 2,
  not_found: 3,
  unavailable: 4,
  invalid_extension: 5,
  timeout: 6,
  save_partial: 7,
  copy_failed: 8,
  verification_failed: 9,
  runtime: 10,
  archive_failed: 11,
  interrupted: 130,
};

export class CommandError extends Error {
  constructor(public code: keyof typeof exits, message: string, public result?: object) {
    super(message);
  }
}

export async function chromePath() {
  const executable = chromium.executablePath();
  await access(executable).catch(() => {
    throw new CommandError("unavailable", "Install Chrome for Testing with bun node_modules/playwright-core/cli.js install chromium.");
  });
  return executable;
}

export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function certificate(directory: string) {
  const certPath = join(directory, "fixture-cert.pem");
  const keyPath = join(directory, "fixture-key.pem");
  const generated = Bun.spawnSync([
    "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", "/CN=x.com", "-addext", "subjectAltName=DNS:x.com,DNS:pbs.twimg.com",
    "-keyout", keyPath, "-out", certPath,
  ], { stdout: "ignore", stderr: "pipe", timeout: 5000 });
  if (generated.exitCode !== 0) throw new CommandError("unavailable", "Could not generate the local HTTPS certificate with openssl.");
  const [cert, key] = await Promise.all([readFile(certPath, "utf8"), readFile(keyPath, "utf8")]);
  const publicKey = new X509Certificate(cert).publicKey.export({ type: "spki", format: "der" });
  const fingerprint = createHash("sha256").update(publicKey).digest("base64");
  return { cert, key, fingerprint };
}

type Session = ReturnType<typeof createFixture> & {
  downloads: string;
  page: Page;
  context: BrowserContext;
};

export async function runFixture<T>(
  options: { width?: number; loadExtension: boolean },
  action: (session: Session) => Promise<T>,
) {
  const executablePath = await chromePath();
  const abort = new AbortController();
  const interrupt = () => abort.abort(new CommandError("interrupted", "Interrupted the fixture run."));
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  const timer = setTimeout(() => abort.abort(new CommandError("timeout", "The fixture run exceeded 40 seconds.")), 40_000);
  let directory: string | undefined;
  let fixture: ReturnType<typeof createFixture> | undefined;
  let context: BrowserContext | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), "xg-"));
    const downloads = join(directory, "downloads");
    const profile = join(directory, "profile");
    await Promise.all([mkdir(downloads), mkdir(join(profile, "Default"), { recursive: true })]);
    await writeFile(join(profile, "Default", "Preferences"), JSON.stringify({
      download: { default_directory: downloads, prompt_for_download: false, directory_upgrade: true },
    }));
    const tls = await certificate(directory);
    fixture = createFixture(tls);
    const port = fixture.server.port;
    abort.signal.throwIfAborted();
    context = await chromium.launchPersistentContext(profile, {
      executablePath,
      headless: true,
      acceptDownloads: true,
      downloadsPath: downloads,
      artifactsDir: join(directory, "artifacts"),
      viewport: { width: options.width ?? 760, height: 850 },
      timeout: 10_000,
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
      ignoreDefaultArgs: ["--disable-extensions"],
      args: [
        "--proxy-server=http://127.0.0.1:1",
        "--proxy-bypass-list=<-loopback>;x.com;pbs.twimg.com",
        "--disable-quic",
        "--disable-crash-reporter",
        "--disable-sync",
        "--no-first-run",
        `--ignore-certificate-errors-spki-list=${tls.fingerprint}`,
        `--host-resolver-rules=MAP x.com 127.0.0.1:${port}, MAP pbs.twimg.com 127.0.0.1:${port}, MAP * ~NOTFOUND`,
        ...(options.loadExtension ? [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] : []),
      ],
    });
    abort.signal.throwIfAborted();
    const page = context.pages()[0] ?? await context.newPage();
    page.setDefaultTimeout(5000);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Browser.setDownloadBehavior", { behavior: "default" });
    const cancelled = new Promise<never>((_, reject) => {
      abort.signal.addEventListener("abort", () => reject(abort.signal.reason), { once: true });
    });
    abort.signal.throwIfAborted();
    return await Promise.race([action({ ...fixture, page, downloads, context }), cancelled]);
  } finally {
    try {
      await context?.close();
    } finally {
      await fixture?.server.stop(true);
      if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 3 });
      clearTimeout(timer);
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", interrupt);
    }
  }
}

export async function checkedWrite(path: string, bytes: Uint8Array) {
  try {
    await writeFile(path, bytes, { flag: "wx" });
  } catch {
    throw new CommandError("runtime", `Could not write screenshot at ${path}. Choose a new file in an existing directory.`);
  }
}
