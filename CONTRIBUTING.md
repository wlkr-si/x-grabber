# Contributing to X Grabber

Small fixes, clearer instructions and reports from different browsers and apps are welcome. Check [open issues](https://github.com/wlkr-si/x-grabber/issues) for existing work. For a larger idea, start with the problem you want to solve.

## Report a problem

Include your Chrome version, operating system, X Grabber version and the button you used. Say what you expected and what happened. For a gallery, include the number of photos and whether you were in the feed or on the post. For Copy, name the app you pasted into and what appeared.

A public example helps. Leave out private posts, account details, cookies and screenshots that show unrelated tabs. Use the [studio’s private reporting route](https://github.com/wlkr-si/.github/blob/main/SECURITY.md) for security concerns.

## Try a change

1. Fork the repo, clone your fork and create a branch.
2. Load the clone’s `extension/` folder in a spare Chrome profile using [the install steps](README.md#install-in-desktop-chrome).
3. Edit the extension, reload it in `chrome://extensions` and refresh X. The JavaScript and CSS run directly from the folder.

For a local gallery without a login, use [Bun](https://bun.sh), OpenSSL and `unzip`. From the repository root, run

```sh
bun install --frozen-lockfile
bun node_modules/playwright-core/cli.js install chromium
bun xg check
bun xg status
bun xg shot --view post --theme dark --width 390 --out gallery.png
bun xg save 1002
bun xg zip 1002
bun xg copy 1002
```

The browser commands load the extension in a disposable profile with generated posts and images. Post `1002` has 24 photos, including 12 that only load when scrolled into view. Save and ZIP compare file contents and order. Copy checks the embedded images and the plain text links. Use `bun xg describe --json` for other examples, including videos, quotes and failed downloads.

## Send a pull request

Keep the change focused. Describe what improves for someone using the extension and include the commands and results you checked. For layout changes, attach a cropped screenshot at a narrow width. For photo selection, check a real public gallery as well as the local example. If you could only check one platform, say which one.

See [the code map](AGENTS.md) and [design notes](DESIGN.md). Follow the [studio code of conduct](https://github.com/wlkr-si/.github/blob/main/CODE_OF_CONDUCT.md).
