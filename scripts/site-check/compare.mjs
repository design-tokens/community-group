/**
 * Compares two builds of the site, and reports what readers and other sites
 * could miss: pages and files that are gone, links to a section that no longer
 * work, and changes to the text of the specs.
 *
 *   node scripts/site-check/compare.mjs <dist before> <dist after> [--strict]
 *
 * Exits with 1 if there are differences and --strict is set, and 2 if the
 * builds could not be compared.
 */
import { appendFile, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

const MAX_LISTED = 50;

const usage = () => {
  console.error('Usage: compare.mjs <dist before> <dist after> [--strict]');
  process.exit(2);
};

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: { strict: { type: 'boolean', default: false } },
  });
} catch {
  usage();
}
const { strict } = parsed.values;
const [before, after] = parsed.positionals;
if (parsed.positionals.length !== 2) usage();

/** Files whose names contain a hash, or that only make sense together */
const isInternal = (file) => /^(_astro|pagefind)\//.test(file);

/** ThemeSwitcher.astro gets a new id in every build */
const isRandomId = (id) => /^theme-switcher-[\w-]{6}$/.test(id);

async function listFiles(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(dir, path.join(entry.parentPath, entry.name))
        .split(path.sep)
        .join('/'),
    )
    .filter((file) => !isInternal(file))
    .sort();
  if (!files.some((file) => file.endsWith('.html'))) {
    throw new Error(`There are no pages in ${dir}`);
  }
  return files;
}

const stripInvisible = (html) =>
  html
    .replace(/<!--.*?-->/gs, '')
    .replace(/<(script|style|template|head)\b[^>]*>.*?<\/\1\s*>/gis, '');

const ATTRIBUTE = /\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;

function getAnchors(html) {
  const ids = new Set();
  for (const [tag] of stripInvisible(html).matchAll(
    /<[a-z](?:"[^"]*"|'[^']*'|[^"'>])*>/gi,
  )) {
    for (const [, name, double, single, bare] of tag.matchAll(ATTRIBUTE)) {
      const value = double ?? single ?? bare;
      if (name.toLowerCase() === 'id' && value && !isRandomId(value)) {
        ids.add(value);
      }
    }
  }
  return ids;
}

const NAMED_ENTITIES = {
  amp: '&',
  apos: "'",
  copy: '©',
  gt: '>',
  hellip: '…',
  lt: '<',
  mdash: '—',
  nbsp: ' ',
  ndash: '–',
  quot: '"',
};

/** So that writing the same character in another way isn’t a difference */
const decodeEntities = (text) =>
  text
    .replace(/&#x([\da-f]{1,6});/gi, (_, hex) => fromCodePoint(hex, 16))
    .replace(/&#(\d{1,7});/g, (_, decimal) => fromCodePoint(decimal, 10))
    .replace(/&([a-z]+);/gi, (entity, name) => NAMED_ENTITIES[name] ?? entity);

function fromCodePoint(digits, radix) {
  const code = parseInt(digits, radix);
  return code <= 0x10ffff ? String.fromCodePoint(code) : '�';
}

/** Tags that don’t separate words */
const INLINE_TAGS =
  /<\/?(?:a|abbr|b|bdi|bdo|cite|code|data|del|dfn|em|i|ins|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var|wbr)(?=[\s/>])(?:"[^"]*"|'[^']*'|[^"'>])*>/gi;
const ANY_TAG = /<[/!]?[a-z](?:"[^"]*"|'[^']*'|[^"'>])*>/gi;

function getText(html, file) {
  let visible = stripInvisible(html);
  if (file.startsWith('TR/drafts/')) {
    // ReSpec dates drafts on the day of the build
    visible = visible.replace(
      /(<time\b[^>]*\bdt-published\b[^>]*>)[^<]*/gi,
      '$1(date)',
    );
  }
  return decodeEntities(visible.replace(INLINE_TAGS, '').replace(ANY_TAG, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Describe the span of words between the first and last difference */
function describeChange(a, b) {
  const from = a.split(' ');
  const to = b.split(' ');
  let start = 0;
  while (start < Math.min(from.length, to.length) && from[start] === to[start])
    start++;
  let end = 0;
  while (
    end < Math.min(from.length, to.length) - start &&
    from.at(-1 - end) === to.at(-1 - end)
  )
    end++;

  const excerpt = (words) => {
    const context = words.slice(Math.max(0, start - 6), start).join(' ');
    const changed = words.slice(start, words.length - end).join(' ');
    const shown =
      changed.length > 200 ? `${changed.slice(0, 200)} […]` : changed;
    return `… ${context} ${shown ? `[${shown}]` : '[nothing]'}`;
  };
  return { before: excerpt(from), after: excerpt(to) };
}

/** Text from a page, made inert for Markdown */
const code = (text) => `\`${text.replace(/[`\s]+/g, ' ').trim()}\``;

function section(title, items) {
  if (!items.length) return [];
  return [
    `#### ${title} (${items.length})`,
    '',
    ...items.slice(0, MAX_LISTED),
    ...(items.length > MAX_LISTED
      ? [`- … and ${items.length - MAX_LISTED} more`]
      : []),
    '',
  ];
}

async function main() {
  const [filesBefore, filesAfter] = await Promise.all([
    listFiles(before),
    listFiles(after),
  ]);
  const remaining = new Set(filesAfter);
  const lost = filesBefore.filter((file) => !remaining.has(file));
  const kept = filesBefore.filter((file) => remaining.has(file));

  const lostAnchors = [];
  const changedText = [];

  for (const file of kept) {
    if (!file.endsWith('.html')) continue;

    const [a, b] = await Promise.all(
      [before, after].map((dir) => readFile(path.join(dir, file), 'utf8')),
    );
    if (a === b) continue;

    const anchors = getAnchors(b);
    for (const id of getAnchors(a)) {
      if (!anchors.has(id)) lostAnchors.push(`- ${code(`${file}#${id}`)}`);
    }

    if (file.startsWith('TR/')) {
      const textBefore = getText(a, file);
      const textAfter = getText(b, file);
      if (textBefore !== textAfter) {
        const change = describeChange(textBefore, textAfter);
        changedText.push(
          [
            `- ${code(file)}`,
            `  - before: ${code(change.before)}`,
            `  - after: ${code(change.after)}`,
          ].join('\n'),
        );
      }
    }
  }

  const asList = (files) => files.map((file) => `- ${code(file)}`);
  const details = [
    ...section(
      'Lost pages',
      asList(lost.filter((file) => file.endsWith('.html'))),
    ),
    ...section(
      'Lost files',
      asList(lost.filter((file) => !file.endsWith('.html'))),
    ),
    ...section('Lost anchors', lostAnchors),
    ...section('Changed text in technical reports', changedText),
  ];

  const pages = kept.filter((file) => file.endsWith('.html')).length;
  const title = details.length
    ? `### ${strict ? '❌' : 'ℹ️'} This changes what the site publishes`
    : `### ✅ No lost pages or anchors, and no changes to the specs`;
  const report = [title, '', `Compared ${pages} pages.`, '', ...details].join(
    '\n',
  );

  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
  }
  return strict && details.length ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (err) {
  console.error(err);
  process.exitCode = 2;
}
