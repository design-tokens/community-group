// @ts-check
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import pagefind from 'astro-pagefind';
import sitemap from '@astrojs/sitemap';
import preact from '@astrojs/preact';
import astroBrokenLinksChecker from 'astro-broken-links-checker';
import robotsTxt from 'astro-robots-txt';
import icon from 'astro-icon';
import rehypeAutolinkHeadings from 'rehype-autolink-headings';
import rehypeSlug from 'rehype-slug';
import remarkDirective from 'remark-directive';
import rehypeAutoToc from './md-plugins/rehype-auto-toc.js';

// https://astro.build/config
export default defineConfig({
  site: 'https://www.designtokens.org/',
  // Astro 7’s default ('jsx') drops spaces between inline elements. The formatter
  // relies on this: change astroCompressHTML in .prettierrc together with it.
  compressHTML: true,
  integrations: [
    astroBrokenLinksChecker({
      checkExternalLinks: false,
      cacheExternalLinks: true,
      throwError: true,
      linkCheckerDir: '.link-checker',
    }),
    sitemap(),
    robotsTxt(),
    icon({
      iconDir: 'src/assets/vectors',
      // SVGO 4 no longer strips <title> by default. Icons are decorative (or
      // labelled where they’re used), so keep their titles out of the markup.
      svgoOptions: { plugins: ['preset-default', 'removeTitle'] },
    }),
    pagefind(),
    preact({ compat: true }), // compat: true is needed to use React libraries
  ],
  devToolbar: {
    enabled: false,
  },
  prefetch: true,
  markdown: {
    shikiConfig: {
      theme: 'ayu-dark',
    },
    processor: unified({
      remarkRehype: {
        allowDangerousHtml: true,
      },
      remarkPlugins: [remarkDirective],
      rehypePlugins: [rehypeSlug, rehypeAutolinkHeadings, rehypeAutoToc],
    }),
  },
  vite: {
    build: {
      // Same browser support as before Vite 8, which stopped emitting color fallbacks and vendor prefixes by default
      // cSpell:words firefox
      cssTarget: ['chrome107', 'edge107', 'firefox104', 'safari16'],
    },
    css: {
      transformer: 'lightningcss',
    },
    resolve: {
      noExternal: ['monaco-editor'],
    },
  },
});
