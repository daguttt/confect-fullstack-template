// A month grid that shows one day or a run of days between an earliest and a
// latest day. The caller owns the picked days: `onPick` reports each pressed
// day, and `firstDay` and `lastDay` say what to show. Days are `YYYY-MM-DD`.
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { ChevronLeft, ChevronRight } from 'lucide-react';

import { Button } from '#components/ui/button';
import { cn } from '#lib/utils';

/** The day `days` after `day`, or before it when negative. */
const shiftDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

const WEEKDAYS = [
  { short: 'Su', name: 'Sunday' },
  { short: 'Mo', name: 'Monday' },
  { short: 'Tu', name: 'Tuesday' },
  { short: 'We', name: 'Wednesday' },
  { short: 'Th', name: 'Thursday' },
  { short: 'Fr', name: 'Friday' },
  { short: 'Sa', name: 'Saturday' },
];
const MONTH_TITLE_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
});
const DAY_NAME_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  dateStyle: 'full',
});
const DAYS_IN_WEEK = 7;
const GRID_DAYS = 42;
const FIVE_WEEKS = 35;

/** The same day `count` months on, clamped to that month's last day. */
const shiftMonths = (day: string, count: number) => {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7)) - 1 + count;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const shifted = new Date(
    Date.UTC(year, month, Math.min(Number(day.slice(8)), daysInMonth))
  );
  return shifted.toISOString().slice(0, 10);
};

/** Keyboard navigation moves focus with the date grid's single tab stop. */
export function DayPicker({
  today,
  minDay,
  maxDay,
  firstDay,
  lastDay,
  onPick,
  footer,
}: {
  today: string;
  minDay: string;
  maxDay: string;
  firstDay: string | null;
  lastDay: string | null;
  onPick: (day: string) => void;
  footer: ReactNode;
}) {
  const captionId = useId();
  const helpId = useId();
  const gridRef = useRef<HTMLTableElement>(null);
  const movesFocusRef = useRef(false);
  const clamp = (day: string) => {
    if (day < minDay) return minDay;
    return day > maxDay ? maxDay : day;
  };
  const [focusedDay, setFocusedDay] = useState(() =>
    clamp(lastDay ?? firstDay ?? today)
  );
  // Midnight can move the bounds past it, and a disabled day is never the tab stop.
  const tabDay = clamp(focusedDay);
  const shownMonth = `${tabDay.slice(0, 7)}-01`;
  const canGoBack = shownMonth.slice(0, 7) > minDay.slice(0, 7);
  const canGoForward = shownMonth.slice(0, 7) < maxDay.slice(0, 7);
  const moveFocusTo = (day: string) => setFocusedDay(clamp(day));

  const focusDayButton = (day: string) =>
    gridRef.current
      ?.querySelector<HTMLButtonElement>(`button[data-day="${day}"]`)
      ?.focus();

  useEffect(() => {
    if (!movesFocusRef.current) return;
    movesFocusRef.current = false;
    focusDayButton(tabDay);
  }, [tabDay]);

  const onGridKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const focusedButton =
      event.target instanceof HTMLElement
        ? event.target.closest<HTMLButtonElement>('button[data-day]')
        : null;
    const from = focusedButton?.dataset.day ?? tabDay;
    const weekday = new Date(`${from}T00:00:00Z`).getUTCDay();
    const target = (() => {
      if (event.key === 'ArrowLeft') return shiftDays(from, -1);
      if (event.key === 'ArrowRight') return shiftDays(from, 1);
      if (event.key === 'ArrowUp') return shiftDays(from, -DAYS_IN_WEEK);
      if (event.key === 'ArrowDown') return shiftDays(from, DAYS_IN_WEEK);
      if (event.key === 'Home') return shiftDays(from, -weekday);
      if (event.key === 'End')
        return shiftDays(from, DAYS_IN_WEEK - 1 - weekday);
      const months = event.shiftKey ? 12 : 1;
      if (event.key === 'PageUp') return shiftMonths(from, -months);
      if (event.key === 'PageDown') return shiftMonths(from, months);
      return null;
    })();
    if (target === null) return;
    event.preventDefault();
    const reached = clamp(target);
    if (reached === from) return;
    if (reached === tabDay) {
      focusDayButton(reached);
      return;
    }
    movesFocusRef.current = true;
    setFocusedDay(reached);
  };

  const monthTitle = MONTH_TITLE_FORMAT.format(
    Date.parse(`${shownMonth}T00:00:00Z`)
  );
  const nameDay = (day: string) =>
    DAY_NAME_FORMAT.format(Date.parse(`${day}T00:00:00Z`));
  const pickedDays = (() => {
    if (firstDay === null) return 'No days picked.';
    const last = lastDay ?? firstDay;
    if (last === firstDay) return `${nameDay(firstDay)}, one day.`;
    return `From ${nameDay(firstDay)} through ${nameDay(last)}.`;
  })();
  const startWeekday = new Date(`${shownMonth}T00:00:00Z`).getUTCDay();
  const gridStart = shiftDays(shownMonth, -startWeekday);
  const days = Array.from({ length: GRID_DAYS }, (_, index) =>
    shiftDays(gridStart, index)
  );
  const isInShownMonth = (day: string) =>
    day.slice(0, 7) === shownMonth.slice(0, 7);
  const isSixthWeekEmpty = !isInShownMonth(days[FIVE_WEEKS] ?? shownMonth);
  const weeks = Array.from({ length: isSixthWeekEmpty ? 5 : 6 }, (_, week) =>
    days.slice(week * DAYS_IN_WEEK, (week + 1) * DAYS_IN_WEEK)
  );
  const isRun = lastDay !== null && lastDay !== firstDay;

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex w-full flex-col gap-2">
        <div className="flex items-center justify-between">
          {/* Stays focusable at either end, so a press there keeps focus. */}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Previous month"
            aria-disabled={!canGoBack}
            className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
            onClick={() => {
              if (canGoBack) moveFocusTo(shiftMonths(tabDay, -1));
            }}
          >
            <ChevronLeft />
          </Button>
          <span
            id={captionId}
            className="text-sm font-medium"
            aria-live="polite"
          >
            {monthTitle}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Next month"
            aria-disabled={!canGoForward}
            className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
            onClick={() => {
              if (canGoForward) moveFocusTo(shiftMonths(tabDay, 1));
            }}
          >
            <ChevronRight />
          </Button>
        </div>
        <p id={helpId} className="sr-only">
          Use the arrow keys to move between days, Page Up and Page Down to
          change month, and Enter to pick a day.
        </p>
        <p className="sr-only" role="status" aria-live="polite" aria-atomic>
          {pickedDays}
        </p>
        <table
          ref={gridRef}
          role="grid"
          aria-labelledby={captionId}
          aria-describedby={helpId}
          aria-multiselectable
          onKeyDown={onGridKeyDown}
          className="w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-1"
        >
          <thead>
            <tr>
              {WEEKDAYS.map((weekday) => (
                <th
                  key={weekday.name}
                  scope="col"
                  abbr={weekday.name}
                  className="py-1 text-center text-[0.7rem] font-normal text-muted-foreground"
                >
                  {weekday.short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0]}>
                {week.map((day) => {
                  const isDisabled = day < minDay || day > maxDay;
                  const isFirst = day === firstDay;
                  const isLast = day === lastDay;
                  const isEdge = isFirst || isLast;
                  const isInRange =
                    firstDay !== null &&
                    lastDay !== null &&
                    day > firstDay &&
                    day < lastDay;
                  const isSelected = isEdge || isInRange;
                  // An unavailable day states no selection unless it is part of the run.
                  const statesNoSelection = isDisabled && !isSelected;
                  const selection = statesNoSelection ? undefined : isSelected;
                  return (
                    <td key={day} role="gridcell" aria-selected={selection}>
                      {/* Forced-colors mode needs outlines and system colors for visible focus and selection. */}
                      <button
                        type="button"
                        data-day={day}
                        tabIndex={day === tabDay ? 0 : -1}
                        disabled={isDisabled}
                        aria-label={nameDay(day)}
                        aria-current={day === today ? 'date' : undefined}
                        // Pick adjacent-month days before changing months, or the button moves before click.
                        onFocus={() => {
                          if (isInShownMonth(day)) setFocusedDay(day);
                        }}
                        onClick={() => {
                          onPick(day);
                          setFocusedDay(day);
                        }}
                        className={cn(
                          'group/day relative flex h-10 w-full items-center justify-center text-sm tabular-nums outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-transparent focus-visible:outline-solid',
                          !isInShownMonth(day) && 'text-muted-foreground/60',
                          isDisabled &&
                            'cursor-not-allowed text-muted-foreground/40',
                          isDisabled &&
                            !isSelected &&
                            'line-through decoration-muted-foreground/30',
                          !isDisabled &&
                            !isEdge &&
                            'rounded-md hover:bg-accent',
                          isInRange &&
                            'rounded-none bg-accent forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:forced-color-adjust-none',
                          isFirst && isRun && 'rounded-l-md bg-accent',
                          isLast && isRun && 'rounded-r-md bg-accent'
                        )}
                      >
                        <span
                          className={cn(
                            'flex size-10 items-center justify-center rounded-md group-focus-visible/day:ring-2 group-focus-visible/day:ring-primary group-focus-visible/day:ring-offset-2 group-focus-visible/day:ring-offset-background',
                            isEdge &&
                              'bg-primary font-medium text-primary-foreground forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:forced-color-adjust-none',
                            day === today &&
                              !isEdge &&
                              'ring-1 ring-primary/50 ring-inset'
                          )}
                        >
                          {Number(day.slice(8))}
                        </span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="border-t pt-3">{footer}</div>
    </div>
  );
}
