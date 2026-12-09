// Rewrites the post list on blog.html from the Substack feed.
// Run with: node scripts/update-blog.mjs   (Node 18+, no packages needed)
// The GitHub workflow in .github/workflows/update-blog.yml runs this on a schedule.
//
// Every post ever seen is remembered in scripts/blog-posts.json, so posts never
// drop off the page when the feed only returns the most recent ones.

import { readFile, writeFile } from "node:fs/promises";

const FEED_URL = "https://lincolncrockett.substack.com/feed";
const PAGE = new URL("../blog.html", import.meta.url);
const STORE = new URL("./blog-posts.json", import.meta.url);
const START = "<!-- POSTS:START -->";
const END = "<!-- POSTS:END -->";
const INDENT = "        ";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; personal-site-blog-updater/1.0)",
  Accept: "application/rss+xml, application/xml;q=0.9, application/json;q=0.9, */*;q=0.8",
};

// ---------------------------------------------------------------------------
// Text helpers

// Text inside an RSS tag, with CDATA unwrapped.
function tag(xml, name) {
  const match = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  if (!match) return "";
  return match[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1").trim();
}

// Turn feed text (which may contain HTML tags and entities) into plain text.
function plain(text) {
  return String(text ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

// Keep summaries to a line or two, cutting at a word boundary.
const MAX_SUMMARY = 200;
function shorten(text) {
  if (text.length <= MAX_SUMMARY) return text;
  return text.slice(0, MAX_SUMMARY).replace(/\s+\S*$/, "").replace(/[\s,;:.]+$/, "") + "…";
}

const escapeHtml = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const formatDate = (iso) =>
  new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

function cleanPost({ title, link, date, summary }) {
  const d = new Date(date);
  return {
    title: plain(title),
    link: String(link ?? "").trim().replace(/\?.*$/, ""), // drop tracking parameters
    date: isNaN(d) ? "" : d.toISOString(),
    summary: shorten(plain(summary)),
  };
}

const isValid = (post) => post.title && /^https:\/\//.test(post.link) && post.date;

// ---------------------------------------------------------------------------
// Sources. Substack often refuses requests from cloud servers (like GitHub's),
// so if the feed itself fails, fall back to rss2json, which relays it as JSON
// (its free tier returns only the 10 newest posts; older ones come from the store).

async function fromRss() {
  const response = await fetch(FEED_URL, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  const xml = await response.text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) =>
    cleanPost({
      title: tag(item, "title"),
      link: tag(item, "link"),
      date: tag(item, "pubDate"),
      summary: tag(item, "description"),
    }),
  );
}

async function fromRss2Json() {
  const url = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(FEED_URL)}`;
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  const data = await response.json();
  if (data.status !== "ok") throw new Error(data.message || "bad response");
  return data.items.map((item) =>
    cleanPost({
      title: item.title,
      link: item.link,
      // rss2json gives "YYYY-MM-DD HH:MM:SS" in UTC
      date: String(item.pubDate).replace(" ", "T") + "Z",
      summary: item.description,
    }),
  );
}

async function fetchPosts() {
  for (const [name, source] of [["Substack feed", fromRss], ["rss2json", fromRss2Json]]) {
    try {
      const posts = (await source()).filter(isValid);
      if (posts.length > 0) {
        console.log(`Loaded ${posts.length} posts from ${name}.`);
        return posts;
      }
      console.log(`${name}: no posts found`);
    } catch (error) {
      console.log(`${name}: ${error.message}`);
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Merge, render, write

function postHtml({ title, link, date, summary }) {
  const lines = [
    `<article class="item">`,
    `  <div class="item-head">`,
    `    <a class="item-title" href="${escapeHtml(link)}">${escapeHtml(title)}</a>`,
    `    <time class="item-date" datetime="${date.slice(0, 10)}">${formatDate(date)}</time>`,
  ];
  if (summary) lines.push(`    <span class="item-sub">${escapeHtml(summary)}</span>`);
  lines.push(`  </div>`, `</article>`);
  return lines.map((line) => INDENT + line).join("\n");
}

const fetched = await fetchPosts();
if (!fetched) {
  // Leave the page alone; a GitHub warning shows on the run without failing it.
  console.log("::warning::Could not load the Substack feed; blog.html left unchanged.");
  process.exit(0);
}

let stored = [];
try {
  stored = JSON.parse(await readFile(STORE, "utf8"));
} catch {
  // First run: no store yet.
}

// Newly fetched details win over stored ones for the same post.
const byLink = new Map(stored.filter(isValid).map((post) => [post.link, post]));
for (const post of fetched) byLink.set(post.link, post);
const posts = [...byLink.values()].sort((a, b) => b.date.localeCompare(a.date));

const page = await readFile(PAGE, "utf8");
const startAt = page.indexOf(START);
const endAt = page.indexOf(END);
if (startAt < 0 || endAt < startAt) throw new Error("POSTS markers not found in blog.html");

const updated =
  page.slice(0, startAt + START.length) +
  "\n" + posts.map(postHtml).join("\n") + "\n" + INDENT +
  page.slice(endAt);

await writeFile(STORE, JSON.stringify(posts, null, 2) + "\n");
if (updated === page) {
  console.log(`No changes (${posts.length} posts).`);
} else {
  await writeFile(PAGE, updated);
  console.log(`Updated blog.html with ${posts.length} posts.`);
}
