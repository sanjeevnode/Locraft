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
    ['World Clock', 'Keep the current time in the cities you choose on one page.', '', 'cat', 'custom', [
      ['Add your cities', 'Search for a city or time zone and add it to the list.'],
      ['See every time at once', 'The clocks keep ticking while this tab is open.'],
      ['Come back later', 'Your cities are remembered on this device.'],
    ]],
    ['Countdown to a Date', 'Count down the days, hours and minutes to a date, and share the link.', '', 'cat', 'custom', [
      ['Pick the date', 'Choose the day and time, and give the countdown a name.'],
      ['Watch it count', 'It updates every second while this tab is open.'],
      ['Share the link', 'The date is in the link itself. Nothing is stored online.'],
    ]],
    ['Online Timer', 'Count down minutes and seconds, with a beep when the time is up.', '', 'cat', 'custom', [
      ['Set the time', 'Type the minutes and seconds, or pick a preset.'],
      ['Press Start', 'Keep this tab open. Space starts and pauses it.'],
      ['Hear the beep', 'It beeps when the time is up. You can turn the sound off.'],
    ]],
    ['Stopwatch', 'Time anything to a hundredth of a second, with laps you can copy.', '', 'cat', 'custom', [
      ['Press Start', 'Or press Space. Keep this tab open while it runs.'],
      ['Mark laps', 'Each lap shows its own time and the total so far.'],
      ['Copy the laps', 'Paste them into a note or a spreadsheet.'],
    ]],
    ['Pomodoro Timer', 'Work in focused sessions with short and long breaks in between.', '', 'cat', 'custom', [
      ['Choose the lengths', 'The usual 25 minutes of work and 5 of rest work well.'],
      ['Press Start', 'A beep marks the end of each session and break.'],
      ['Keep this tab open', 'Your lengths are remembered on this device.'],
    ]],
  ] },
];
