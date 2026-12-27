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

/**
 * Check that the RSS feed lists the same posts as the blog page, in the same
 * order, and that its links to our own pages work.
 *
 * @param {string} origin
 * @param {(url: string) => Promise<string>} fetchText throws on HTTP errors
 * @returns {Promise<string[]>} problems
 */
export async function checkFeed(origin, fetchText) {
  const [feed, page] = await Promise.all([
    fetchText(`${origin}/rss.xml`),
    fetchText(`${origin}/blog/`),
  ]);
  // The production origin, also when another one is tested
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

  if (!items.length) return ['The feed is empty'];
  if (!posts.length) return ['No posts were found on the blog page'];

  const problems = [];
  for (const item of items) {
    for (const [key, value] of Object.entries(item)) {
      if (!value) {
        problems.push(`Missing or invalid ${key}: ${JSON.stringify(item)}`);
      }
    }
    if (site && item.link.startsWith(site)) {
      await fetchText(origin + new URL(item.link).pathname).catch((err) =>
        problems.push(err.message),
      );
    }
  }
  if (problems.length) return problems;

  const count = Math.max(items.length, posts.length);
  for (let i = 0; i < count; i++) {
    const [inFeed, onPage] = [items[i], posts[i]].map((entry) =>
      entry ? JSON.stringify(entry) : 'nothing',
    );
    if (inFeed !== onPage) {
      return [
        `Post ${i + 1} is ${inFeed} in the feed, but ${onPage} on the blog page`,
      ];
    }
  }
  return [];
}
