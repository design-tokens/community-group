/**
 * The published reports are static HTML that is corrected by hand, so their
 * table of contents can get out of sync with their sections. ReSpec generates
 * the one of the drafts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { globSync } from 'tinyglobby';
import { describe, expect, it } from 'vitest';
import { htmlToText } from './helpers.js';

const DIR = join(import.meta.dirname, '../../www/src/pages/TR/2025.10');
const reports = globSync('*/index.html', { cwd: DIR }).sort();

/** Number and title, such as "4.4 $schema" */
const getLabel = (html: string) =>
  htmlToText(html)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^Appendix /, '');

it('finds the published reports', () => {
  expect(reports).toHaveLength(3);
});

describe.each(reports)('%s', (file) => {
  const html = readFileSync(join(DIR, file), 'utf-8');
  const toc = html.match(/<nav id="toc">[\s\S]*?<\/nav>/)?.[0] ?? '';
  const body = html.replace(toc, '');

  const entries = [
    ...toc.matchAll(/<a class="tocxref" href="#([^"]+)">([\s\S]*?)<\/a>/g),
  ].map(([, id, label]) => ({ id, label: getLabel(label) }));

  const headings: { ids: string[]; label: string }[] = [];
  let sectionId = '';
  for (const [, section, id, label] of body.matchAll(
    /<section\b[^>]*?\bid="([^"]+)"|<h[2-6]\b(?:[^>]*?\bid="([^"]+)")?[^>]*>([\s\S]*?)<\/h[2-6]>/g,
  )) {
    if (section) sectionId = section;
    else headings.push({ ids: [sectionId, id], label: getLabel(label) });
  }

  it('lists every section in the table of contents, in order', () => {
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.map((entry) => entry.label)).toEqual(
      headings.map((heading) => heading.label),
    );
  });

  it('links each entry to its section', () => {
    const wrong = entries.filter(
      (entry, i) => !headings[i]?.ids.includes(entry.id),
    );
    expect(wrong).toEqual([]);
  });
});
