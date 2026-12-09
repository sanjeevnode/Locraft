// Batch: everyday time. Date and time calculators (text runner) and live timers (hands-on, src/components/custom/more/).
// Each row: name, one-line description, formats ('' for no file), tile code, runner.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'everyday', group: 'Date and time', rows: [
    ['Date Difference Calculator', 'Count the days, weeks, months and working days between two dates.', '', 'cat', 'text'],
    ['Add or Subtract Days', 'Find the date a number of days, weeks, months or years away.', '', 'cat', 'text'],
    ['Working Days Calculator', 'Count working days between two dates, leaving out weekends and holidays.', '', 'cat', 'text'],
    ['Week Number Calculator', 'Find the ISO week number of a date, or the dates in a week.', '', 'cat', 'text'],
    ['Duration Calculator', 'Add up lengths of time such as 1h 30m and 2:20:00.', '', 'cat', 'text'],
    ['Time Calculator', 'Add time to a clock time, or find the time between two times.', '', 'cat', 'text'],
    ['Time Zone Converter', 'See a date and time from one time zone in up to six others.', '', 'cat', 'text'],
  ] },
  { category: 'everyday', group: 'Timers', rows: [
    ['World Clock', 'Keep the current time in the cities you choose on one page.', '', 'cat', 'custom'],
    ['Countdown to a Date', 'Count down the days, hours and minutes to a date, and share the link.', '', 'cat', 'custom'],
    ['Online Timer', 'Count down minutes and seconds, with a beep when the time is up.', '', 'cat', 'custom'],
    ['Stopwatch', 'Time anything to a hundredth of a second, with laps you can copy.', '', 'cat', 'custom'],
    ['Pomodoro Timer', 'Work in focused sessions with short and long breaks in between.', '', 'cat', 'custom'],
  ] },
];
