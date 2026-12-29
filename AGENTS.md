# X Grabber

X Grabber is an open-source WLKR.SI project. Keep setup easy for new contributors. Public bug reports, small changes and real examples of clipboard behavior are welcome. Keep account data and private posts out of the repository.

Chrome loads `extension/` directly. The [install guide](README.md) describes the controls and [DESIGN.md](DESIGN.md) covers their layout.

- `extension/content.js` identifies posts and photos, places the buttons and prepares ZIP and clipboard data. X serves both images inside links and images beside overlay links. Match post IDs and exclude embedded articles.
- `extension/background.js` handles separate file downloads. It checks the sender, gallery numbers and image URLs and chooses the filenames.
- `extension/manifest.json` and `package.json` share a version. The manifest currently grants `downloads` and runs the content script on `https://x.com/*`.
- `cli/` runs the unpacked extension with generated posts and photos in a disposable Chrome for Testing profile.

## Commands

Run `bun install --frozen-lockfile` for development. The browser commands use OpenSSL and Playwright’s Chromium build. If missing, install the browser with `bun node_modules/playwright-core/cli.js install chromium`. The ZIP check also uses `unzip`.

```sh
bun xg help
bun xg describe --json
bun xg status --json
bun xg check --json
bun xg shot --theme dim --width 390 --view post --out /tmp/xg-post.png --json
bun xg save 1001 --json
bun xg zip 1002 --json
bun xg copy 1003 --json
```

Use `describe` for fixture IDs and exit codes. The commands accept `--json` and `bun run --silent xg` suppresses Bun’s own logging. Screenshots accept light, dim or dark themes and feed or post views. Choose an unused file for `--out`.

## Verification

The command browser points X and its image host at a local HTTPS fixture and isolates downloads and the clipboard. `status` reports local readiness. It cannot tell whether the extension is enabled in a personal profile.

For changes to photo selection, also check a live gallery, a quote and a mix of photos and videos. Verify the count, order and original files. Look for overlapping actions on narrow windows. Check ZIP as a single download when Chrome asks for a location. Use an isolated clipboard or preserve and restore the Mac pasteboard during copy checks.

## Release

Increment the version in both manifests. From a clean checkout at the release commit, run

```sh
git archive --format=zip --prefix=x-grabber/ --add-file=LICENSE -o x-grabber.zip HEAD:extension
unzip -t x-grabber.zip
```

Check that the extracted folder loads in Chrome. Publish `x-grabber.zip` with the version tag and source commit. The README download link uses this exact filename. Download the public asset and compare it to the checked archive.
