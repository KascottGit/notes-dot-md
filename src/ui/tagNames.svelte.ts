/**
 * Whether board cards and story tiles show their `#tag` names or only colored
 * dots (SPEC "Hidden tag names"). Hidden by default; remembered on this
 * device for all boards and stories.
 */
import { safeLocalStorage } from '../store/storage';

const KEY = 'mdnotes.showTagNames';

let shown = $state(safeLocalStorage()?.getItem(KEY) === '1');

export const tagNames = {
  /** True: names show as text; false: hidden, with dots. */
  get shown() {
    return shown;
  },
  toggle() {
    shown = !shown;
    const storage = safeLocalStorage();
    if (shown) storage?.setItem(KEY, '1');
    else storage?.removeItem(KEY);
  },
};
