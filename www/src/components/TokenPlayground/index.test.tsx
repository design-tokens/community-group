// @vitest-environment happy-dom
// cSpell:words vnode
import { type ComponentType, options, render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Monaco needs a real browser
vi.mock('./components/editor.js', () => ({ default: () => null }));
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
});
