import type { ComponentProps } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DayPicker } from './day-picker';

const renderPicker = (
  props: Partial<ComponentProps<typeof DayPicker>> = {}
) => {
  const onPick = vi.fn<(day: string) => void>();
  render(
    <DayPicker
      today="2026-10-21"
      minDay="2026-08-10"
      maxDay="2026-12-20"
      firstDay={null}
      lastDay={null}
      onPick={onPick}
      footer={null}
      {...props}
    />
  );
  return onPick;
};

const getDay = (name: string) =>
  screen.getByRole<HTMLButtonElement>('button', { name });

const getSelectedDays = () =>
  screen
    .queryAllByRole('gridcell', { selected: true })
    .map((cell) => cell.textContent);

const getTabStops = () =>
  Array.from(
    screen.getByRole('grid').querySelectorAll<HTMLElement>('[tabindex="0"]')
  ).map((day) => day.getAttribute('aria-label'));

const getFocusedName = () => document.activeElement?.getAttribute('aria-label');

/** Presses a key on whichever day holds focus. */
const pressKey = (key: string, init: { shiftKey?: boolean } = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });

afterEach(cleanup);

describe('DayPicker', () => {
  describe('picking and showing days', () => {
    it('opens on the month of today with nothing selected', () => {
      renderPicker();

      expect(screen.getByRole('grid', { name: 'October 2026' })).toBeTruthy();
      expect(getSelectedDays()).toEqual([]);
      expect(screen.getByRole('status').textContent).toBe('No days picked.');
      expect(
        getDay('Wednesday, October 21, 2026').getAttribute('aria-current')
      ).toBe('date');
    });

    it('reports the pressed day', () => {
      const onPick = renderPicker();

      fireEvent.click(getDay('Friday, October 23, 2026'));

      expect(onPick.mock.calls).toEqual([['2026-10-23']]);
    });

    it('shows one picked day', () => {
      renderPicker({ firstDay: '2026-10-23', lastDay: '2026-10-23' });

      expect(getSelectedDays()).toEqual(['23']);
      expect(screen.getByRole('status').textContent).toBe(
        'Friday, October 23, 2026, one day.'
      );
    });

    it('selects every day of a run', () => {
      renderPicker({ firstDay: '2026-10-23', lastDay: '2026-10-26' });

      expect(getSelectedDays()).toEqual(['23', '24', '25', '26']);
      expect(screen.getByRole('status').textContent).toBe(
        'From Friday, October 23, 2026 through Monday, October 26, 2026.'
      );
    });

    it('picks a day of the next month before showing that month', () => {
      const onPick = renderPicker({ today: '2026-11-10' });
      const nextMonthDay = getDay('Tuesday, December 1, 2026');

      fireEvent.focus(nextMonthDay);
      expect(screen.getByRole('grid', { name: 'November 2026' })).toBeTruthy();

      fireEvent.click(nextMonthDay);
      expect(onPick.mock.calls).toEqual([['2026-12-01']]);
      expect(screen.getByRole('grid', { name: 'December 2026' })).toBeTruthy();
    });
  });

  describe('earliest and latest day', () => {
    it('refuses days outside the bounds and accepts the bounds themselves', () => {
      const onPick = renderPicker({
        minDay: '2026-10-10',
        maxDay: '2026-10-25',
      });

      fireEvent.click(getDay('Friday, October 9, 2026'));
      fireEvent.click(getDay('Monday, October 26, 2026'));
      expect(onPick).not.toHaveBeenCalled();

      fireEvent.click(getDay('Saturday, October 10, 2026'));
      fireEvent.click(getDay('Sunday, October 25, 2026'));
      expect(onPick.mock.calls).toEqual([['2026-10-10'], ['2026-10-25']]);
    });

    it('opens on the latest day when today is past it', () => {
      renderPicker({ maxDay: '2026-09-15' });

      expect(screen.getByRole('grid', { name: 'September 2026' })).toBeTruthy();
      expect(getTabStops()).toEqual(['Tuesday, September 15, 2026']);
    });

    it('stops keyboard movement at the bounds', () => {
      renderPicker({ minDay: '2026-10-19', maxDay: '2026-10-23' });
      getDay('Wednesday, October 21, 2026').focus();

      pressKey('ArrowUp');
      expect(getFocusedName()).toBe('Monday, October 19, 2026');

      pressKey('PageDown');
      expect(getFocusedName()).toBe('Friday, October 23, 2026');
    });
  });

  describe('changing month with the buttons', () => {
    it('moves a month at a time and stops at the earliest and latest month', () => {
      renderPicker({ minDay: '2026-09-25', maxDay: '2026-11-05' });
      const previous = screen.getByRole('button', { name: 'Previous month' });
      const next = screen.getByRole('button', { name: 'Next month' });

      fireEvent.click(next);
      expect(screen.getByRole('grid', { name: 'November 2026' })).toBeTruthy();
      expect(getTabStops()).toEqual(['Thursday, November 5, 2026']);
      expect(next.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(next);
      expect(screen.getByRole('grid', { name: 'November 2026' })).toBeTruthy();

      fireEvent.click(previous);
      fireEvent.click(previous);
      expect(screen.getByRole('grid', { name: 'September 2026' })).toBeTruthy();
      expect(getTabStops()).toEqual(['Friday, September 25, 2026']);
      expect(previous.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(previous);
      expect(screen.getByRole('grid', { name: 'September 2026' })).toBeTruthy();
    });
  });

  describe('keyboard', () => {
    it.each([
      ['ArrowLeft', 'Tuesday, October 20, 2026'],
      ['ArrowRight', 'Thursday, October 22, 2026'],
      ['ArrowUp', 'Wednesday, October 14, 2026'],
      ['ArrowDown', 'Wednesday, October 28, 2026'],
      ['Home', 'Sunday, October 18, 2026'],
      ['End', 'Saturday, October 24, 2026'],
      ['PageUp', 'Monday, September 21, 2026'],
      ['PageDown', 'Saturday, November 21, 2026'],
    ])('moves focus and the only tab stop with %s', (key, reached) => {
      renderPicker();
      getDay('Wednesday, October 21, 2026').focus();

      pressKey(key);

      expect(getFocusedName()).toBe(reached);
      expect(getTabStops()).toEqual([reached]);
    });

    it('moves a year with Shift and Page Up or Page Down', () => {
      renderPicker({ minDay: '2025-01-01', maxDay: '2027-12-31' });
      getDay('Wednesday, October 21, 2026').focus();

      pressKey('PageDown', { shiftKey: true });
      expect(getFocusedName()).toBe('Thursday, October 21, 2027');

      pressKey('PageUp', { shiftKey: true });
      expect(getFocusedName()).toBe('Wednesday, October 21, 2026');
    });

    it('lands on the last day of a shorter month', () => {
      renderPicker({ firstDay: '2026-10-31', lastDay: '2026-10-31' });
      getDay('Saturday, October 31, 2026').focus();

      pressKey('PageDown');

      expect(getFocusedName()).toBe('Monday, November 30, 2026');
    });

    it('moves focus without picking', () => {
      const onPick = renderPicker();
      getDay('Wednesday, October 21, 2026').focus();

      pressKey('ArrowRight');

      expect(onPick).not.toHaveBeenCalled();
    });
  });
});
