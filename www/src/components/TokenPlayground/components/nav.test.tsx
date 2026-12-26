// @vitest-environment happy-dom
// cSpell:words figma, unstub
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Preset } from '../lib/types.js';
import Nav from './nav.js';

describe('Nav', () => {
  let container: HTMLElement;
  let onPresetChange: ReturnType<typeof vi.fn<(preset: Preset) => void>>;

  /** Pick a preset the way a visitor would, and return the select */
  async function choose(preset: Preset) {
    const select = container.querySelector('select')!;
    await act(() => {
      select.value = preset;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    return select;
  }

  beforeEach(async () => {
    container = document.createElement('div');
    onPresetChange = vi.fn<(preset: Preset) => void>();
    await act(() =>
      render(
        <Nav preset="github-primer" onPresetChange={onPresetChange} />,
        container,
      ),
    );
  });

  afterEach(() => {
    render(null, container);
    vi.unstubAllGlobals();
  });

  it('goes back to the loaded preset when the change is canceled', async () => {
    vi.stubGlobal('confirm', () => false);
    const select = await choose('figma-sds');
    expect(select.value).toBe('github-primer');
    expect(onPresetChange).not.toHaveBeenCalled();
  });

  it('changes the preset when the change is confirmed', async () => {
    vi.stubGlobal('confirm', () => true);
    const select = await choose('figma-sds');
    expect(select.value).toBe('figma-sds');
    expect(onPresetChange).toHaveBeenCalledExactlyOnceWith('figma-sds');
  });
});
