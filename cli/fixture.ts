import { Buffer } from "node:buffer";
import { deflateSync, crc32 } from "node:zlib";

export type Theme = "light" | "dim" | "dark";
export type View = "feed" | "post";
export type FixturePost = {
  id: string;
  handle: string;
  photos: number[];
  videos?: number[];
  deferred?: number;
  quote?: FixturePost;
  legacy?: boolean;
  sibling?: boolean;
  failure?: "once" | "always";
};

const range = (count: number) => Array.from({ length: count }, (_, index) => index + 1);
const quote = { id: "1009", handle: "quoting", photos: range(4), sibling: true };
export const posts: FixturePost[] = [
  { id: "1001", handle: "gallery", photos: range(20) },
  { id: "1002", handle: "deferred", photos: range(24), deferred: 12, sibling: true },
  { id: "1003", handle: "mixed", photos: range(20).filter(number => number !== 1 && number !== 3), videos: [1, 3], sibling: true },
  { id: "1004", handle: "single", photos: [1], legacy: true },
  { id: "1005", handle: "textonly", photos: [] },
  { id: "1006", handle: "quoting", photos: [1, 2], quote, sibling: true },
  { id: "1007", handle: "transient", photos: [1, 2], failure: "once" },
  { id: "1008", handle: "persistent", photos: [1, 2], failure: "always" },
];

export const photoKey = (post: FixturePost, number: number) => `fixture_${post.id}_${number}`;
export const photoUrl = (post: FixturePost, number: number, size = "large") =>
  `https://pbs.twimg.com/media/${photoKey(post, number)}?format=png&name=${size}`;

const glyphs = [
  "111101101101111", "010110010010111", "111001111100111", "111001111001111",
  "101101111001001", "111100111001111", "111100111101111", "111001001001001",
  "111101111101111", "111101111001111",
];

function pngChunk(type: string, data: Buffer) {
  const result = Buffer.alloc(data.length + 12);
  result.writeUInt32BE(data.length);
  result.write(type, 4);
  data.copy(result, 8);
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4);
  return result;
}

function image(post: FixturePost, number: number, original: boolean) {
  const scale = original ? 8 : 4;
  const width = 34 * scale;
  const height = 20 * scale;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const stride = width * 3 + 1;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const row = Math.floor(y / scale);
      const column = Math.floor(x / scale);
      const label = row < 10 ? post.id : String(number).padStart(2, "0");
      const start = row < 10 ? 9 : 13;
      const glyphColumn = column - start;
      const glyphRow = row < 10 ? row - 3 : row - 12;
      const digit = label[Math.floor(glyphColumn / 4)];
      const lit = digit !== undefined && glyphColumn % 4 < 3 && glyphRow >= 0 && glyphRow < 5
        && glyphs[Number(digit)]?.[glyphRow * 3 + glyphColumn % 4] === "1";
      const offset = y * stride + 1 + x * 3;
      pixels[offset] = lit ? 255 : 10 + number * 4;
      pixels[offset + 1] = lit ? 255 : 28 + Number(post.id) % 100 * 8;
      pixels[offset + 2] = lit ? 255 : 72 + Math.floor(x * 80 / width);
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(pixels)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const permalink = (post: FixturePost) => `/${post.handle}/status/${post.id}`;

function gallery(post: FixturePost) {
  if (!post.photos.length) return "";
  const items = [...post.photos, ...(post.videos ?? [])].sort((left, right) => left - right);
  const media = items.map(number => {
    if (post.videos?.includes(number)) {
      return `<div role="group" aria-label="Video player"><a href="${permalink(post)}/video/${number}" aria-label="Video"><video poster="${photoUrl(quote, 1)}"></video></a></div>`;
    }
    const url = photoUrl(post, number);
    const picture = number > (post.deferred ?? Infinity) ? ` data-lazy-src="${url}"` : ` src="${url}"`;
    const link = `<a data-engagement-action="media" href="${permalink(post)}/photo/${number}" aria-label="Image">`;
    const img = `<img loading="${number === 1 ? "eager" : "lazy"}" alt=""${picture}>`;
    return post.sibling ? `<div class="overlay-slide">${link}</a><div inert>${img}</div></div>` : `${link}${img}</a>`;
  });
  return `<div class="carousel"><div class="slides">${media.join("")}</div>${media.length > 1 ? '<button type="button" aria-label="Next media">›</button>' : ""}</div>`;
}

const labels: [string, string, string][] = [
  ["reply", "53 Replies. Reply", "○ 53"],
  ["repost", "609 Reposts. Repost", "↻ 609"],
  ["like", "4881 Likes. Like", "♡ 4.8K"],
  ["bookmark", "1025 Bookmarks. Bookmark", "♧ 1K"],
];

function article(post: FixturePost, view: View) {
  const stamp = `<a href="${permalink(post)}">${post.legacy ? '<time datetime="2026-12-29">Dec 29</time>' : "Dec 29"}</a>`;
  const header = `<header><div data-post-avatar="true"></div><a href="/${post.handle}"><img alt="@${post.handle}" src="https://pbs.twimg.com/profile_images/${post.id}/avatar.png"></a><div><strong>${post.handle}</strong> <a href="/${post.handle}">@${post.handle}</a> ${view === "feed" && !post.quote ? stamp : ""}</div></header>`;
  const body = `<div lang="en"${post.legacy ? ' data-testid="tweetText"' : ""}>Fixture post ${post.id}. <a href="/${post.handle}/status/9999">Related post</a></div>`;
  const quoted = post.quote ? `<div class="quoted" data-slot="embedded-tweet-frame" role="link" tabindex="0"><article><header><div data-post-avatar="true"><a href="/${post.quote.handle}">@${post.quote.handle}</a></div><a href="${permalink(post.quote)}">Dec 28</a></header>${gallery(post.quote)}</article></div>` : "";
  const actions = labels.map(([action, label, caption]) =>
    `<div data-engagement-action="${action}"><button type="button" aria-label="${label}">${caption}</button></div>`).join("");
  return `<article${post.legacy ? ' data-testid="tweet"' : ""}><div class="post">${header}${body}${quoted}${view === "feed" && post.quote ? stamp : ""}${gallery(post)}
    ${view === "post" ? `<div class="metadata">${stamp} · <a href="${permalink(post)}/analytics">Views</a> · <a href="${permalink(post)}/quotes">Quotes</a></div>` : ""}
    <div role="group" aria-label="53 replies, 609 reposts, 4881 likes, 1025 bookmarks">${actions}</div>
  </div></article>`;
}

const css = `
:root { color-scheme: light; --bg:#fff; --fg:#0f1419; --muted:#536471; --line:#eff3f4; }
[data-theme=dim] { color-scheme: dark; --bg:#15202b; --fg:#f7f9f9; --muted:#8b98a5; --line:#38444d; }
[data-theme=dark] { color-scheme: dark; --bg:#000; --fg:#e7e9ea; --muted:#71767b; --line:#2f3336; }
*, ::before, ::after { box-sizing:border-box; }
body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.35 -apple-system,BlinkMacSystemFont,Arial,sans-serif; }
main { width:min(100%,600px); min-height:100vh; margin:auto; border-inline:1px solid var(--line); }
h1 { font-size:20px; margin:0; padding:16px; border-bottom:1px solid var(--line); }
article { padding:12px 16px; border-bottom:1px solid var(--line); }
.post { display:flex; flex-direction:column; gap:8px; }
header { display:flex; gap:8px; align-items:center; }
header img { display:block; width:36px; height:36px; border-radius:50%; object-fit:cover; }
header a, .metadata, [role=group] { color:var(--muted); }
a { color:inherit; }
.carousel { position:relative; }
.slides { display:flex; overflow-x:auto; scroll-snap-type:x mandatory; scrollbar-width:none; border-radius:16px; background:var(--line); }
.slides > * { flex:0 0 100%; scroll-snap-align:start; }
.overlay-slide { position:relative; }
.overlay-slide > a { position:absolute; inset:0; z-index:1; }
.slides img, .slides video { display:block; width:100%; aspect-ratio:17 / 10; object-fit:cover; }
.carousel > button { position:absolute; right:10px; top:50%; transform:translateY(-50%); border-radius:50%; background:#0009; color:white; font-size:22px; width:32px; height:32px; }
.quoted { border:1px solid var(--line); border-radius:16px; }
.quoted article { padding:8px; border:0; }
[role=group] { display:flex; align-items:center; justify-content:space-between; min-height:30px; }
button { border:0; background:none; color:inherit; font:inherit; cursor:pointer; }
@media (max-width:430px) { article { padding-inline:8px; } [data-engagement-action] > button { padding-inline:2px; } }
`;

function page(view: View, theme: Theme, selected: FixturePost) {
  const visible = view === "feed" ? posts : [selected, ...posts.filter(post => post.id !== selected.id)];
  const recycled = article(posts[3]!, view);
  return `<!doctype html><html lang="en" data-theme="${theme}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${view === "feed" ? "Home" : "Post"}</title><style>${css}</style>
    <main><h1>${view === "feed" ? "Home" : "Post"}</h1>${visible.map(post => article(post, view)).join("")}</main>
    <script>
      document.addEventListener("scroll", event => {
        const slides = event.target;
        if (!(slides instanceof Element) || !slides.matches(".slides")) return;
        const box = slides.getBoundingClientRect();
        for (const picture of slides.querySelectorAll("[data-lazy-src]")) {
          const rect = picture.getBoundingClientRect();
          if (rect.left >= box.right || rect.right <= box.left) continue;
          picture.src = picture.dataset.lazySrc;
          delete picture.dataset.lazySrc;
        }
      }, true);
      document.addEventListener("click", event => {
        const next = event.target.closest('button[aria-label="Next media"]');
        if (!next) return;
        const slides = next.previousElementSibling;
        slides.scrollLeft += slides.clientWidth;
      });
      const first = document.querySelector("article");
      const original = first.firstElementChild.outerHTML;
      addEventListener("fixture-rerender", () => { first.innerHTML = original; });
      addEventListener("fixture-recycle", () => { first.innerHTML = ${JSON.stringify(recycled.slice(recycled.indexOf(">") + 1, -"</article>".length))}; });
    </script></html>`;
}

export function createFixture(tls: { cert: string; key: string }) {
  const photos = new Map<string, { post: FixturePost; number: number }>();
  for (const post of [...posts, quote]) {
    for (const number of post.photos) photos.set(photoKey(post, number), { post, number });
  }
  const originals = new Map<string, Buffer>();
  const requests = new Map<string, number>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    tls,
    fetch(request) {
      const url = new URL(request.url);
      if (url.hostname === "pbs.twimg.com") {
        if (/^\/profile_images\/\d+\/avatar\.png$/.test(url.pathname)) {
          return new Response(new Uint8Array(image(quote, 1, false)), { headers: { "Content-Type": "image/png" } });
        }
        const key = url.pathname.slice("/media/".length);
        const photo = url.pathname.startsWith("/media/") ? photos.get(key) : undefined;
        if (!photo || url.searchParams.get("format") !== "png") return new Response(null, { status: 404 });
        const original = url.searchParams.get("name") === "orig";
        if (original) {
          const attempt = (requests.get(key) ?? 0) + 1;
          requests.set(key, attempt);
          if (photo.post.failure === "always" || (photo.post.failure === "once" && attempt === 1)) {
            return new Response("Fixture failure", { status: 503, headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "https://x.com" } });
          }
        }
        const bytes = image(photo.post, photo.number, original);
        if (original) originals.set(key, bytes);
        return new Response(new Uint8Array(bytes), {
          headers: { "Content-Type": "image/png", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "https://x.com" },
        });
      }
      if (url.hostname !== "x.com") return new Response(null, { status: 404 });
      const pathname = url.pathname;
      const selected = posts.find(post => permalink(post) === pathname);
      if (pathname !== "/" && !selected) return new Response(null, { status: 404 });
      const theme = url.searchParams.get("theme");
      return new Response(page(selected ? "post" : "feed", theme === "dim" || theme === "dark" ? theme : "light", selected ?? posts[0]!), {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    },
  });
  return { server, originals, requests };
}

export function fixtureUrl(view: View, theme: Theme, post = posts[0]!) {
  return `https://x.com${view === "post" ? permalink(post) : "/"}?theme=${theme}`;
}
