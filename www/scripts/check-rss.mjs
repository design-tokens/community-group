/**
 * Checks that the RSS feed in a build of the site isn't empty, and that it
 * lists the same posts as the blog page, in the same order.
 *
 *   node scripts/check-rss.mjs [dist folder]
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist =
  process.argv[2] ?? fileURLToPath(new URL('../dist', import.meta.url));

const ENTITIES = { amp: '&', apos: "'", gt: '>', lt: '<', quot: '"' };

const decode = (text) =>
  text
    .replace(
      /&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi,
      (entity, dec, hex, name) =>
        name
          ? (ENTITIES[name] ?? entity)
          : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16)),
    )
    .trim();

const find = (text, pattern) => decode(text.match(pattern)?.[1] ?? '');

/** Absolute and with a trailing slash, or '' if the link is missing or broken */
function normalizeLink(link, base) {
  if (!link || !URL.canParse(link, base)) return '';
  const url = new URL(link, base);
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

/** In ISO format, or '' if the date is missing or invalid */
function normalizeDate(date) {
  const time = Date.parse(date);
  return Number.isNaN(time) ? '' : new Date(time).toISOString();
}

const feed = readFileSync(path.join(dist, 'rss.xml'), 'utf8');
const page = readFileSync(path.join(dist, 'blog/index.html'), 'utf8');
const site = find(feed, /<link>(.*?)<\/link>/s);

const items = [...feed.matchAll(/<item>(.*?)<\/item>/gs)].map(([, item]) => ({
  title: find(item, /<title>(.*?)<\/title>/s),
  // No base: links in a feed must be absolute
  link: normalizeLink(find(item, /<link>(.*?)<\/link>/s)),
  date: normalizeDate(find(item, /<pubDate>(.*?)<\/pubDate>/s)),
}));

const posts = [...page.matchAll(/<article\b.*?<\/article>/gs)].map(
  ([article]) => ({
    title: find(article, /<a\b[^>]*>([^<]*)/),
    link: normalizeLink(find(article, /<a\b[^>]*\shref="([^"]*)"/), site),
    date: normalizeDate(find(article, /<time\b[^>]*\sdatetime="([^"]*)"/)),
  }),
);

const errors = [];
if (!items.length) errors.push('The feed is empty.');
if (!posts.length) errors.push('No posts were found on the blog page.');

for (const item of items) {
  for (const [key, value] of Object.entries(item)) {
    if (!value) {
      errors.push(`Missing or invalid ${key}: ${JSON.stringify(item)}`);
    }
  }
  if (item.link.startsWith(site)) {
    const { pathname } = new URL(item.link);
    if (!existsSync(path.join(dist, decodeURI(pathname), 'index.html'))) {
      errors.push(`There is no page at ${item.link}`);
    }
  }
}

if (!errors.length && JSON.stringify(items) !== JSON.stringify(posts)) {
  const list = (entries) =>
    entries
      .map(({ date, title, link }) => `  ${date} ${title} ${link}`)
      .join('\n');
  errors.push(
    `The feed and the blog page differ.\nFeed:\n${list(items)}\nBlog page:\n${list(posts)}`,
  );
}

if (errors.length) {
  console.error(`rss.xml:\n${errors.join('\n')}`);
  process.exit(1);
}
console.log(`rss.xml lists all ${items.length} posts from the blog page.`);
