// What a reload would lose, read from real `@repo/ui` sheets
// and dialogs; only the Convex client is a stand-in.
import type { ReactNode } from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  Sheet,
  SheetContent,
  SheetTitle,
} from '@repo/ui';

import { findReloadBlocker } from './index';

const idle = { connectionState: () => ({ hasInflightRequests: false }) };
const saving = { connectionState: () => ({ hasInflightRequests: true }) };

const renderPage = async (page: ReactNode) => {
  const view = render(<>{page}</>);
  // Base UI marks a popup open once it has mounted.
  await act(() => Promise.resolve());
  return view;
};

afterEach(cleanup);

it('lets a page with nothing open, typed or saving reload', async () => {
  await renderPage(
    <input aria-label="Find a user" defaultValue="" readOnly={false} />
  );

  expect(findReloadBlocker(idle)).toBeNull();
});

it('holds the reload while a save is on its way', async () => {
  await renderPage(null);

  expect(findReloadBlocker(saving)).toBe('saving');
});

it.each([
  { name: 'a search box', field: <input defaultValue="Ada" /> },
  { name: 'a text area', field: <textarea defaultValue="Half a note" /> },
  {
    name: 'an element marked as unsaved',
    field: <div data-unsaved-input>2 selected</div>,
  },
])('holds the reload while $name holds something', async ({ field }) => {
  await renderPage(field);

  expect(findReloadBlocker(idle)).toBe('unsaved_input');
});

it.each([
  {
    name: 'a sheet',
    page: (
      <Sheet open>
        <SheetContent>
          <SheetTitle>Edit user</SheetTitle>
          <textarea defaultValue="Half a note" />
        </SheetContent>
      </Sheet>
    ),
  },
  {
    name: 'an alert dialog',
    page: (
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>Delete user?</AlertDialogTitle>
        </AlertDialogContent>
      </AlertDialog>
    ),
  },
])('holds the reload while $name is open', async ({ page }) => {
  await renderPage(page);

  expect(findReloadBlocker(idle)).toBe('dialog_open');
});

it('lets a sheet that opens again after a reload stay open, unless it holds something', async () => {
  const reminders = (isEdited: boolean) => (
    <Sheet open>
      <SheetContent data-reopens-after-reload>
        <SheetTitle>Reminders</SheetTitle>
        <form data-unsaved-input={isEdited || undefined} />
      </SheetContent>
    </Sheet>
  );
  const view = await renderPage(reminders(false));
  expect(findReloadBlocker(idle)).toBeNull();

  view.rerender(reminders(true));

  expect(findReloadBlocker(idle)).toBe('unsaved_input');
});

it('lets the page reload once a sheet has closed', async () => {
  const view = await renderPage(
    <Sheet open>
      <SheetContent>
        <SheetTitle>Edit user</SheetTitle>
      </SheetContent>
    </Sheet>
  );

  view.rerender(
    <Sheet open={false}>
      <SheetContent>
        <SheetTitle>Edit user</SheetTitle>
      </SheetContent>
    </Sheet>
  );
  await act(() => Promise.resolve());

  expect(findReloadBlocker(idle)).toBeNull();
});
