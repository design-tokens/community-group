/** Can people type in this element? */
function isEditable(target: EventTarget | null): boolean {
  const el = target as (HTMLElement & { editContext?: object | null }) | null;
  return Boolean(
    el &&
    (el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.isContentEditable ||
      // In browsers with the EditContext API, Monaco’s input is a plain <div>.
      // In others, it’s a <textarea>.
      el.editContext),
  );
}

/** Should this key press open the search? Only “/”, and not while typing. */
export function isSearchShortcut(
  evt: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'metaKey' | 'target'>,
): boolean {
  return (
    evt.key === '/' &&
    !evt.ctrlKey &&
    !evt.altKey &&
    !evt.metaKey &&
    !isEditable(evt.target)
  );
}
