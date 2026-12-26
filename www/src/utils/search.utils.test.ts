import { describe, expect, it } from 'vitest';

import { isSearchShortcut } from './search.utils';

/** A key press on the page itself, unless `target` says otherwise */
function press(key: string, { target = {}, ...modifiers } = {}) {
  return isSearchShortcut({
    key,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    target: { tagName: 'BODY', ...target } as unknown as EventTarget,
    ...modifiers,
  });
}

describe('isSearchShortcut', () => {
  it('opens the search with “/”', () => {
    expect(press('/')).toBe(true);
    expect(press('/', { target: { tagName: 'A' } })).toBe(true);
    expect(press('/', { target: { tagName: 'BUTTON' } })).toBe(true);
  });

  it('ignores other keys', () => {
    expect(press('k')).toBe(false);
  });

  it.each([
    ['an input', { tagName: 'INPUT' }],
    ['a textarea', { tagName: 'TEXTAREA' }],
    ['an editable element', { tagName: 'DIV', isContentEditable: true }],
    ['the Monaco editor', { tagName: 'DIV', editContext: {} }],
  ])('ignores “/” typed in %s', (_, target) => {
    expect(press('/', { target })).toBe(false);
  });

  it.each(['ctrlKey', 'altKey', 'metaKey'])('ignores “/” with %s', (key) => {
    expect(press('/', { [key]: true })).toBe(false);
  });
});
