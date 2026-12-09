// Rewrites the post list on blog.html from the Substack RSS feed.
// Run with: node scripts/update-blog.mjs   (Node 18+, no packages needed)
// The GitHub workflow in .github/workflows/update-blog.yml runs this on a schedule.

import { readFile, writeFile } from "node:fs/promises";

const FEED_URL = "https://lincolncrockett.substack.com/feed";
const PAGE = new URL("../blog.html", import.meta.url);
const START = "<!-- POSTS:START -->";
const END = "<!-- POSTS:END -->";
const INDENT = "        ";

// Text inside an RSS tag, with CDATA unwrapped.
function tag(xml, name) {
  const match = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  if (!match) return "";
  return match[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1").trim();
}

// Turn feed text (which may contain HTML entities) into plain text.
function plain(text) {
  return text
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

const formatDate = (date) =>
  date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

function postHtml({ title, link, date, summary }) {
  const lines = [
    `<article class="item">`,
    `  <div class="item-head">`,
    `    <a class="item-title" href="${escapeHtml(link)}">${escapeHtml(title)}</a>`,
    `    <time class="item-date" datetime="${date.toISOString().slice(0, 10)}">${formatDate(date)}</time>`,
  ];
  if (summary) lines.push(`    <span class="item-sub">${escapeHtml(summary)}</span>`);
  lines.push(`  </div>`, `</article>`);
  return lines.map((line) => INDENT + line).join("\n");
}

const response = await fetch(FEED_URL, { headers: { "User-Agent": "website-blog-updater" } });
if (!response.ok) throw new Error(`Feed request failed: ${response.status} ${response.statusText}`);
const xml = await response.text();

const posts = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
  .map(([, item]) => ({
    title: plain(tag(item, "title")),
    link: tag(item, "link"),
    date: new Date(tag(item, "pubDate")),
    summary: shorten(plain(tag(item, "description"))),
  }))
  .filter((post) => post.title && /^https:\/\//.test(post.link) && !isNaN(post.date))
  .sort((a, b) => b.date - a.date);

// Don't wipe the page if the feed came back empty or malformed.
if (posts.length === 0) throw new Error("No posts found in the feed; leaving blog.html unchanged.");

const page = await readFile(PAGE, "utf8");
const startAt = page.indexOf(START);
const endAt = page.indexOf(END);
if (startAt < 0 || endAt < startAt) throw new Error("POSTS markers not found in blog.html");

const updated =
  page.slice(0, startAt + START.length) +
  "\n" + posts.map(postHtml).join("\n") + "\n" + INDENT +
  page.slice(endAt);

if (updated === page) {
  console.log(`No changes (${posts.length} posts).`);
} else {
  await writeFile(PAGE, updated);
  console.log(`Updated blog.html with ${posts.length} posts.`);
}
