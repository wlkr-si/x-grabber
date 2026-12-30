# <img src="extension/icons/icon-48.png" alt="" width="32" height="32"> X Grabber

Save every photo in an X post with one click. The buttons sit under the post, so you can grab a whole gallery without leaving your feed.

![An X post’s action bar with Save 20, ZIP and Copy beside the usual controls](docs/actions.png)

**[Download X Grabber for Chrome](https://github.com/wlkr-si/x-grabber/releases/latest/download/x-grabber.zip)** · [v0.0.3](https://github.com/wlkr-si/x-grabber/releases/tag/v0.0.3) · [MIT license](LICENSE)

## Install in desktop Chrome

1. Unzip the download and move the folder somewhere you’ll keep it. Chrome loads the extension from there.
2. Open `chrome://extensions`, enable **Developer mode** and click **Load unpacked**.
3. Select the folder containing `manifest.json`. Reload any open X tabs.

You can also load [the extension folder](extension) from a clone. No build or separate login is required. [Chrome’s illustrated guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) shows where to find the controls.

## Try it

Open [this 20-photo gallery](https://x.com/astro_jaz/status/2124245807557665133) or any post with two or more photos in your feed. The buttons stay hidden on posts with a single photo.

| Button | What happens |
| --- | --- |
| **Save 20** | Downloads the originals in order as `01.jpg`, `02.jpg` and so on. Look in `X Grabber/<author> <post ID>/` inside your Chrome download folder. **Retry** fetches only missing photos. |
| **ZIP** | Downloads one archive with the same numbered photos. **Use ZIP if Chrome asks where to save each file.** If a photo is unavailable, the archive stops and you can try again. |
| **Copy** | Pastes the photos into editors that accept embedded HTML images. Plain text fields get one original link per line. For individual files in Finder, use Save. |

The number changes with the post. X Grabber skips avatars, videos, quoted posts and neighboring galleries. Keep the tab open while X loads the photos and until ZIP or Copy finishes preparing them. If Copy has to use links for some images, hover over the result for the count.

To update, replace the files in the same folder with the latest release, click the reload arrow on X Grabber in `chrome://extensions` and refresh X.

## Privacy

The extension runs on `https://x.com` and retrieves original photos directly from X’s image host, `pbs.twimg.com`. It uses Chrome’s `downloads` permission to save individual files and check their progress. It prepares ZIP files and clipboard content on your device. There’s no analytics or upload service.

## Make it better

An easy first contribution is to [tell us what pastes into your favorite app](https://github.com/wlkr-si/x-grabber/issues/1). One paste and a short comment help other people know what to expect.

Found a gallery we miss? [Report it](https://github.com/wlkr-si/x-grabber/issues/new/choose) or [send a pull request](CONTRIBUTING.md). You can try changes against a local 24-photo gallery without an X account.

X Grabber is an independent [WLKR.SI](https://wlkr.si) project. Use it for photos you have permission to save and share.
