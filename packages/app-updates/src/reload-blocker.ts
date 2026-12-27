import * as Predicate from 'effect/Predicate';

import type { AutomaticReloadBlocker } from './app-update-events';

// Marks what a reload would lose that no text field shows, such as a
// selection or a form's edited choices; set only while there is something.
const UNSAVED_INPUT_ATTRIBUTE = 'data-unsaved-input';

// Marks a dialog or sheet the app opens again by itself after a reload.
const REOPENS_AFTER_RELOAD_ATTRIBUTE = 'data-reopens-after-reload';

const DIALOGS = '[role="dialog"], [role="alertdialog"]';

// `@repo/ui`'s Sheet, Dialog and AlertDialog are Base UI
// popups: `data-open` while open, `data-closed` while they animate away.
const OPEN_DIALOGS =
  '[role="dialog"][data-open], [role="alertdialog"][data-open]';

const TEXT_FIELDS = [
  'textarea',
  'input:not([type])',
  ...['text', 'search', 'email', 'tel', 'url', 'number', 'password'].map(
    (type) => `input[type="${type}"]`
  ),
  '[contenteditable]:not([contenteditable="false"])',
].join(', ');

/**
 * What a reload would lose on this page now, for `AppUpdatePrompt`'s
 * `automaticReload`, or `null` when nothing would be:
 *
 * - `saving`: `client` has a mutation or action it hasn't heard back about,
 *   including one held while the socket is down, which lives only in memory;
 * - `unsaved_input`: a text field outside any dialog holds text, as a search
 *   does, or an element is marked `data-unsaved-input`: something picked or
 *   edited that no text field shows, marked only while there is something;
 * - `dialog_open`: a dialog or sheet is open, unless it is marked
 *   `data-reopens-after-reload` because the app opens it again by itself.
 *   Whatever is typed in one goes with it.
 */
export const findReloadBlocker = (client: {
  readonly connectionState: () => { readonly hasInflightRequests: boolean };
}): AutomaticReloadBlocker | null => {
  if (client.connectionState().hasInflightRequests) return 'saving';
  const isMarkedUnsaved = Predicate.isNotNull(
    document.querySelector(`[${UNSAVED_INPUT_ATTRIBUTE}]`)
  );
  const holdsText = Array.from(document.querySelectorAll(TEXT_FIELDS)).some(
    (field) => {
      if (Predicate.isNotNull(field.closest(DIALOGS))) return false;
      const hasValue =
        field instanceof HTMLInputElement ||
        field instanceof HTMLTextAreaElement;
      const text = hasValue ? field.value : (field.textContent ?? '');
      return text !== '';
    }
  );
  const hasUnsavedInput = isMarkedUnsaved || holdsText;
  if (hasUnsavedInput) return 'unsaved_input';
  const isDialogOpen = Array.from(document.querySelectorAll(OPEN_DIALOGS)).some(
    (dialog) => !dialog.hasAttribute(REOPENS_AFTER_RELOAD_ATTRIBUTE)
  );
  return isDialogOpen ? 'dialog_open' : null;
};
