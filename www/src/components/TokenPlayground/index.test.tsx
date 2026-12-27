// @vitest-environment happy-dom
// cSpell:words vnode
import { type ComponentType, options, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Monaco needs a real browser
const editor = vi.hoisted(() => ({
  props: {} as {
    defaultValue?: string;
    onChange?: (changes: unknown, contents: string) => void;
  },
}));
vi.mock('./components/editor.js', () => ({
  default: (props: typeof editor.props) => {
    editor.props = props;
    return null;
  },
}));
vi.mock('./components/resolver-result.js', () => ({ default: () => null }));

/** Import the playground, with other files in its default preset */
async function importPlayground(
  loadPreset: () => Promise<Record<string, string>>,
): Promise<ComponentType> {
  vi.doMock('./lib/examples/github-primer.js', async () => ({
    default: await loadPreset(),
  }));
  return (await import('./index.js')).default;
}

describe('TokenPlayground', () => {
  let container: HTMLElement;

  beforeEach(() => {
    vi.resetModules();
    container = document.createElement('div');
  });

  afterEach(() => {
    render(null, container);
  });

  it('does not render in a loop while a preset is loading', async () => {
    const TokenPlayground = await importPlayground(() => new Promise(() => {}));

    let renders = 0;
    const { diffed } = options;
    options.diffed = (vnode) => {
      if (vnode.type === TokenPlayground) renders++;
      diffed?.(vnode);
    };
    try {
      render(<TokenPlayground />, container);
      await new Promise((resolve) => setTimeout(resolve, 500));
    } finally {
      options.diffed = diffed;
    }

    expect(container.textContent).toBe('Loading');
    expect(renders).toBeGreaterThan(0);
    expect(renders).toBeLessThan(5);
  });

  it('shows an error when a preset has no resolver', async () => {
    const TokenPlayground = await importPlayground(async () => ({
      'color.tokens.json': JSON.stringify({
        red: { $type: 'color', $value: '#f00' },
      }),
    }));

    render(<TokenPlayground />, container);
    await vi.waitFor(() =>
      expect(container.textContent).toContain(
        'Design system error: *.resolver.json not found',
      ),
    );
  });

  describe('when a file has an error', () => {
    const type = (contents: string) =>
      act(() => editor.props.onChange!({}, contents));

    const open = (filename: string) =>
      act(() =>
        [...container.querySelectorAll('button')]
          .find((el) => el.textContent === filename)!
          .click(),
      );

    beforeEach(async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const TokenPlayground = await importPlayground(async () => ({
        'test.resolver.json': JSON.stringify({
          name: 'Test',
          version: '2025.10',
          resolutionOrder: [{ $ref: '#/sets/base' }],
          sets: { base: { sources: [{ $ref: 'color.tokens.json' }] } },
        }),
        'color.tokens.json': JSON.stringify({
          red: { $type: 'color', $value: '#f00' },
        }),
      }));
      render(<TokenPlayground />, container);
      await vi.waitFor(() =>
        expect(container.querySelectorAll('button')).toHaveLength(2),
      );
      await open('color.tokens.json');
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it.each(['{ "red": ', ''])(
      'keeps the text %j and its error',
      async (text) => {
        await type(text);
        expect(container.textContent).toContain('SyntaxError');

        await open('test.resolver.json');
        expect(container.textContent).not.toContain('SyntaxError');
        expect(editor.props.defaultValue).toContain('resolutionOrder');

        await open('color.tokens.json');
        expect(container.textContent).toContain('SyntaxError');
        expect(editor.props.defaultValue).toBe(text);
      },
    );

    it('forgets both once the text is fixed', async () => {
      await type('{ "red": ');
      await type('{}');
      await open('test.resolver.json');
      await open('color.tokens.json');
      expect(container.textContent).not.toContain('SyntaxError');
      expect(editor.props.defaultValue).toBe('{}');
    });
  });
});
