// cSpell:words pageerror, requestfailed
/**
 * Opens every page of the site in a real browser, and fails if one is broken.
 *
 *   node scripts/site-check/smoke.mjs --dist www/dist
 *   node scripts/site-check/smoke.mjs --url https://www.designtokens.org
 *
 * --out <dir>  where to save screenshots of failures and summary.md
 *              (default: a "site-check" folder in the system’s temp folder)
 *
 * Exits with 1 if a check failed, and 2 if the checks could not run.
 */
import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import puppeteer from 'puppeteer';
import { checkFeed } from './feed.mjs';
import { serve } from './serve.mjs';

const CONCURRENCY = 4;
const PAGE_TIMEOUT = 15_000;
/** Retrying is for blips. When everything is broken, don’t double the wait. */
const RETRY_BUDGET = 45_000;

/** Checked even if the sitemap forgets about them */
const ESSENTIAL_PAGES = ['/', '/playground/', '/TR/drafts/format/'];
const MIN_PAGES = 10;
const MIN_TEXT_LENGTH = 200;

/** The playground shows a source editor and a result editor */
const MIN_EDITORS = 2;
const MIN_LINES_PER_EDITOR = 10;

/** The specs get their styles from W3C */
const THIRD_PARTIES = ['*://www.w3.org/*'];

const SEARCH_QUERY = 'token';

/** “/” opens the search, so it’s easy to break typing one */
const TEXT_WITH_SLASH = 'color/a';

const SCHEMAS = ['format', 'resolver'].map((name) => ({
  path: `/schemas/2025.10/${name}.json`,
  id: `https://www.designtokens.org/schemas/2025.10/${name}.json`,
}));

const { values: args } = parseArgs({
  options: {
    dist: { type: 'string' },
    url: { type: 'string' },
    out: { type: 'string', default: path.join(os.tmpdir(), 'site-check') },
  },
});

if (!args.dist === !args.url) {
  console.error(
    'Usage: smoke.mjs (--dist <dir> | --url <origin>) [--out <dir>]',
  );
  process.exit(2);
}

/** A check that did not hold. Anything else that is thrown is reported too. */
class Failure extends Error {}

/** Wait for `fn` to return no problems. Returns the last ones on a timeout. */
async function settle(fn, timeout) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const problems = await fn();
    if (!problems.length || Date.now() > deadline) return problems;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

async function fetchText(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(PAGE_TIMEOUT) });
  if (!res.ok) throw new Failure(`${url} answered HTTP ${res.status}`);
  return res.text();
}

/** @returns {Promise<string[]>} paths of all pages in the sitemap */
async function discoverPages(origin) {
  const locations = async (pathname) =>
    [
      ...(await fetchText(origin + pathname)).matchAll(
        /<loc>\s*([^<]+?)\s*<\/loc>/g,
      ),
    ].map(([, loc]) => new URL(loc).pathname); // drops the production origin

  const pages = new Set(ESSENTIAL_PAGES);
  for (const sitemap of await locations('/sitemap-index.xml')) {
    for (const page of await locations(sitemap)) pages.add(page);
  }
  if (pages.size < MIN_PAGES) {
    throw new Failure(
      `The sitemap leads to only ${pages.size} pages, expected at least ${MIN_PAGES}`,
    );
  }
  return [...pages];
}

/** Open a page, and collect what goes wrong while it loads and after */
async function openPage(page, url, { blockThirdParties }) {
  const { origin } = new URL(url);
  const problems = [];
  const isOurs = (requestUrl) => requestUrl.startsWith(`${origin}/`);

  page.on('pageerror', (err) => {
    problems.push(`Uncaught error: ${err?.message ?? err}`.slice(0, 500));
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && isOurs(res.url()) && res.url() !== url) {
      problems.push(`HTTP ${res.status()} for ${res.url()}`);
    }
  });
  page.on('requestfailed', (req) => {
    const reason = req.failure()?.errorText ?? 'unknown error';
    if (isOurs(req.url()) && reason !== 'net::ERR_ABORTED') {
      problems.push(`Could not load ${req.url()} (${reason})`);
    }
  });

  if (blockThirdParties) {
    // Not with page.setRequestInterception(): requests by web workers, like
    // those of the search, then sometimes never finish.
    const session = await page.createCDPSession();
    await session.send('Network.enable');
    await session.send('Network.setBlockedURLs', { urls: THIRD_PARTIES });
  }

  const res = await page.goto(url, {
    waitUntil: 'load',
    timeout: PAGE_TIMEOUT,
  });
  if (res?.status() !== 200) {
    throw new Failure(`The page answered HTTP ${res?.status()}`);
  }
  // Give late scripts a chance to fail
  await page
    .waitForNetworkIdle({ idleTime: 300, timeout: 5_000 })
    .catch(() => {});

  return problems;
}

async function checkText(page) {
  const length = await page.evaluate(
    () => document.body.innerText.replace(/\s+/g, ' ').trim().length,
  );
  return length < MIN_TEXT_LENGTH
    ? [`The page is almost empty: ${length} characters of text`]
    : [];
}

/**
 * Counting lines is not enough. In April 2026, an update dropped Monaco’s
 * stylesheet from the build: every line was in the page, but unreadable.
 */
async function checkPlayground(page) {
  return page.evaluate(
    (minEditors, minLines) => {
      const problems = [];
      const isVisible = (el) => {
        const { width, height } = el.getBoundingClientRect();
        return (
          width > 1 &&
          height > 1 &&
          el.checkVisibility({
            opacityProperty: true,
            visibilityProperty: true,
          })
        );
      };

      const editors = [...document.querySelectorAll('.monaco-editor')]
        .filter(isVisible)
        .map((el) => {
          const box = el.getBoundingClientRect();
          const lines = [...el.querySelectorAll('.view-line')]
            .filter((line) => line.textContent.trim() && isVisible(line))
            .map((line) => line.getBoundingClientRect())
            .filter(
              (line) =>
                line.left < box.right &&
                line.right > box.left &&
                line.top < Math.min(box.bottom, innerHeight) &&
                line.bottom > Math.max(box.top, 0),
            );
          return {
            lines: lines.length,
            offset: Math.min(...lines.map((line) => line.top - box.top)),
            background: getComputedStyle(el).backgroundColor,
          };
        })
        // The diff editor contains a second one, squashed to its line numbers
        .filter(({ lines }) => lines >= minLines);

      if (editors.length < minEditors) {
        problems.push(
          `${editors.length} Monaco editors show code, expected at least ${minEditors}`,
        );
      }
      for (const [i, { offset, background }] of editors.entries()) {
        const issues = [];
        if (/^(transparent|rgba\(.*, 0\))$/.test(background)) {
          issues.push('it has no background');
        }
        if (offset > 40) {
          issues.push(`its code starts ${Math.round(offset)}px too low`);
        }
        if (issues.length) {
          problems.push(
            `Monaco editor ${i + 1} looks unstyled: ${issues.join(', and ')}. Is its stylesheet missing?`,
          );
        }
      }

      for (const el of document.querySelectorAll(
        '[role="alert"], [class*="error" i]',
      )) {
        const text = el.textContent.trim();
        if (text && isVisible(el) && !el.closest('[class*="monaco"]')) {
          problems.push(`An error is displayed: ${text.slice(0, 200)}`);
        }
      }
      return problems;
    },
    MIN_EDITORS,
    MIN_LINES_PER_EDITOR,
  );
}

/**
 * Type at the end of a description, where the file stays valid after each key:
 * a valid edit updates the whole playground, an invalid one doesn’t.
 */
async function checkTypingInPlayground(page) {
  const position = await page.evaluate(() => {
    const line = [
      ...document.querySelectorAll(
        '.monaco-editor:not(.monaco-diff-editor *) .view-line',
      ),
    ].find((el) => /"description":\s".*",$/.test(el.textContent));
    if (!line) return null;
    const { x, y, height } = line.getBoundingClientRect();
    return { x: x + 20, y: y + height / 2 };
  });
  if (!position) return ['The editor shows no description to type in'];
  // Not with line.click(): Monaco may replace its lines at any time
  await page.mouse.click(position.x, position.y);
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft'); // before the comma
  await page.keyboard.press('ArrowLeft'); // before the quote
  await page.keyboard.type(TEXT_WITH_SLASH, { delay: 20 });

  const problems = await settle(
    () =>
      page.evaluate((text) => {
        const lines = [
          ...document.querySelectorAll('.monaco-editor .view-line'),
        ];
        return lines.some((el) => el.textContent.includes(`${text}",`))
          ? []
          : [`Typing “${text}” in a description does not work`];
      }, TEXT_WITH_SLASH),
    5_000,
  );
  // Also fails if the edit was refused
  return problems.length ? problems : checkPlayground(page);
}

/** “/” opens the search, but not while typing in it */
async function checkSearchShortcut(page) {
  const focusedValue = () =>
    page.evaluate(() => {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return el?.matches('input, [role="searchbox"]') ? el.value : null;
    });

  await page.keyboard.press('/');
  const closed = await settle(
    async () =>
      (await focusedValue()) === ''
        ? []
        : ['Pressing “/” did not open an empty search field'],
    5_000,
  );
  if (closed.length) return closed;

  await page.keyboard.type(TEXT_WITH_SLASH, { delay: 20 });
  const value = await focusedValue();
  return value === TEXT_WITH_SLASH
    ? []
    : [`Typing “${TEXT_WITH_SLASH}” in the search gives “${value}”`];
}

/**
 * Search like a visitor would: press the button, type, look for new links.
 * This knows nothing about the search library’s markup, so that updating the
 * library doesn’t break the check. Shadow roots are searched too.
 */
async function checkSearch(page) {
  const opened = await page.evaluate(() => {
    const button = [
      ...document.querySelectorAll('button, [role="button"]'),
    ].find(
      (el) =>
        /search/i.test(el.ariaLabel || el.textContent) && el.checkVisibility(),
    );
    button?.click();
    return Boolean(button);
  });
  if (!opened) return ['There is no visible search button'];

  const inspect = () =>
    page.evaluate(() => {
      let input = document.activeElement;
      while (input?.shadowRoot?.activeElement) {
        input = input.shadowRoot.activeElement;
      }
      const isTextField = Boolean(input?.matches('input, [role="searchbox"]'));

      const links = [];
      (function collect(root) {
        for (const el of root.querySelectorAll('*')) {
          if (
            el.matches('a[href]') &&
            el.origin === location.origin &&
            el.textContent.trim() &&
            el.checkVisibility()
          ) {
            links.push(el.href);
          }
          if (el.shadowRoot) collect(el.shadowRoot);
        }
      })(document);
      return { isTextField, value: input?.value, links };
    });

  const noField = await settle(
    async () =>
      (await inspect()).isTextField
        ? []
        : ['Opening the search did not focus a text field'],
    5_000,
  );
  if (noField.length) return noField;

  const before = new Set((await inspect()).links);
  await page.keyboard.type(SEARCH_QUERY, { delay: 20 });

  const problems = await settle(async () => {
    const { links, value } = await inspect();
    if (!value?.includes(SEARCH_QUERY)) {
      return ['Could not type in the search field'];
    }
    return links.some((link) => !before.has(link))
      ? []
      : [`Searching for “${SEARCH_QUERY}” gives no results`];
  }, 10_000);
  if (problems.length) return problems;

  const { links } = await inspect();
  const result = links.find((link) => !before.has(link));
  const { ok, status } = await fetch(result);
  return ok ? [] : [`The first search result, ${result}, is HTTP ${status}`];
}

async function checkSchema(origin, schema) {
  const text = await fetchText(origin + schema.path);
  let json;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new Failure(`It is not valid JSON: ${err.message}`);
  }
  if (json.$id !== schema.id) {
    throw new Failure(`Its $id is ${json.$id}, expected ${schema.id}`);
  }
}

/** Run one browser check in a window of its own */
async function runInBrowser(browser, { url, name, extra }, attempt) {
  // Separate contexts share nothing, and each has a page in the foreground:
  // browsers don’t render background tabs
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    let problems = [];
    try {
      // Third parties can be slow, and we can’t fix them. Let them in only when
      // that could be what the page is missing.
      const loading = await openPage(page, url, {
        blockThirdParties: attempt === 1,
      });
      const content = await settle(() => checkText(page), 5_000);
      const extras = extra ? await extra(page) : [];
      problems = [...new Set([...loading, ...content, ...extras])];
    } catch (err) {
      problems.push(err.message);
    }
    const file = `${name.replace(/[^\w.]+/g, '-').replace(/^-|-$/g, '') || 'home'}.png`;
    const screenshot = path.join(args.out, file);
    if (problems.length) {
      await page
        .screenshot({ path: screenshot })
        .catch((err) =>
          console.warn(`No screenshot of ${name}: ${err.message}`),
        );
    } else {
      await rm(screenshot, { force: true }); // from a first attempt
    }
    return problems;
  } finally {
    await context.close().catch(() => {});
  }
}

async function main() {
  const started = Date.now();
  await rm(args.out, { recursive: true, force: true });
  await mkdir(args.out, { recursive: true });

  const server = args.dist ? await serve(args.dist) : null;
  const origin = server?.origin ?? new URL(args.url).origin;
  let browser;

  try {
    const checks = [];
    const failures = [];
    let pages = [];
    try {
      pages = await discoverPages(origin);
    } catch (err) {
      failures.push({
        name: 'Sitemap',
        problems: [
          [err.message, err.cause?.message].filter(Boolean).join(': '),
        ],
      });
    }

    if (pages.length) {
      // Google Chrome’s sandbox isn’t available to root, nor in some containers.
      // This only ever opens our own site.
      browser = await puppeteer.launch({ args: ['--no-sandbox'] });
      for (const pathname of pages) {
        checks.push({
          name: pathname,
          run: (attempt) =>
            runInBrowser(
              browser,
              {
                name: pathname,
                url: origin + pathname,
                extra:
                  pathname === '/playground/'
                    ? async (page) => {
                        const problems = await settle(
                          () => checkPlayground(page),
                          10_000,
                        );
                        return problems.length
                          ? problems
                          : checkTypingInPlayground(page);
                      }
                    : undefined,
              },
              attempt,
            ),
        });
      }
      checks.push({
        name: 'Search',
        run: (attempt) =>
          runInBrowser(
            browser,
            { name: 'search', url: `${origin}/`, extra: checkSearch },
            attempt,
          ),
      });
      checks.push({
        name: 'Search shortcut',
        run: (attempt) =>
          runInBrowser(
            browser,
            {
              name: 'search-shortcut',
              url: `${origin}/`,
              extra: checkSearchShortcut,
            },
            attempt,
          ),
      });
      checks.push({
        name: '/rss.xml',
        run: () => checkFeed(origin, fetchText).catch((err) => [err.message]),
      });
      for (const schema of SCHEMAS) {
        checks.push({
          name: schema.path,
          run: () =>
            checkSchema(origin, schema).then(
              () => [],
              (err) => [err.message],
            ),
        });
      }
    }

    const queue = [...checks];
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        for (let check = queue.shift(); check; check = queue.shift()) {
          let problems = await check.run(1);
          if (problems.length && Date.now() - started < RETRY_BUDGET) {
            console.log(`↻ ${check.name}: ${problems[0]}`);
            problems = await check.run(2);
          }
          console.log(`${problems.length ? '✗' : '✓'} ${check.name}`);
          if (problems.length) failures.push({ name: check.name, problems });
        }
      }),
    );

    const seconds = Math.round((Date.now() - started) / 1000);
    const target = args.url ? origin : args.dist;
    const summary = failures.length
      ? [
          `### ❌ Smoke test: ${failures.length} of ${Math.max(checks.length, 1)} checks failed`,
          '',
          `Tested ${target}`,
          '',
          ...failures.flatMap(({ name, problems }) => [
            `- **${name}**`,
            // Messages can come from the page: keep them inert in Markdown
            ...problems.map(
              (problem) => `  - \`${problem.replace(/[`\s]+/g, ' ').trim()}\``,
            ),
          ]),
          '',
        ].join('\n')
      : `### ✅ Smoke test: ${checks.length} checks passed\n\nTested ${target}\n`;

    console.log(`\n${summary}\nTook ${seconds}s.`);
    if (failures.length) console.log(`Screenshots: ${args.out}`);
    await writeFile(path.join(args.out, 'summary.md'), summary);
    if (process.env.GITHUB_STEP_SUMMARY) {
      await appendFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
    }
    return failures.length ? 1 : 0;
  } finally {
    await browser?.close();
    server?.close();
  }
}

try {
  process.exitCode = await main();
} catch (err) {
  console.error(err);
  process.exitCode = 2;
}
