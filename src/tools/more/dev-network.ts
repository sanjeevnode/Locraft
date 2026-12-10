// Batch: developer network and inspect tools. IP addresses and subnets, cron, SemVer, chmod, user agents,
// browser details, a keyboard tester, MIME types and GitHub links.
// Each row: name, one-line description, formats ('' for no file), tile code, runner, own "How it works" steps.
// Like the other developer tools, formats are short badges (IPv4, CRON); they also link related tools.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'dev', group: 'Network', rows: [
    ['IP Address Converter', 'Turn an IPv4 address into decimal, hex, binary, octal and reverse DNS forms.', 'IPv4', 'cv', 'text'],
    ['Subnet Calculator', 'Find the network, broadcast, host range and mask of any IPv4 subnet.', 'IPv4,CIDR', 'cat', 'text'],
    ['Subnet Splitter', 'Split an IPv4 network into equal smaller subnets, listed in a table.', 'IPv4,CIDR', 'sp', 'text'],
    ['IP Range to CIDR', 'Turn a start and end address into the fewest CIDR blocks that cover it.', 'IPv4,IPv6,CIDR', 'cv', 'text'],
    ['IPv6 Calculator', 'Compress or expand IPv6 addresses and work out the range of a prefix.', 'IPv6,CIDR', 'cat', 'text'],
  ] },
  { category: 'dev', group: 'Inspect', rows: [
    ['chmod Calculator', 'Work out Unix file permissions as octal, symbolic and a chmod command.', '', 'cat', 'text', [
      ['Tick the permissions', 'Or type a mode such as 755 or rwxr-xr-x to read it.'],
      ['See every form at once', 'The octal and symbolic modes and the command update as you go.'],
      ['Copy the command', 'Each line has a copy button. Nothing you enter leaves this tab.'],
    ]],
    ['Cron Expression Helper', 'Read a cron schedule in plain English and see its next run times.', 'CRON', 'cat', 'text'],
    ['SemVer Parser', 'Split a version number into its parts and check it against SemVer 2.0.0.', 'SEMVER', 'cat', 'text'],
    ['SemVer Calculator', 'Compare versions, bump them, and test them against npm-style ranges.', 'SEMVER', 'cat', 'text'],
    ['User Agent Parser', 'Read the browser, engine, system and device type from a user agent.', '', 'cat', 'text'],
    ['Browser Info', 'See what this browser reports about itself, your screen and its features.', '', 'cat', 'text', [
      ['Open the page', 'Your browser details show straight away.'],
      ['Pick a view', 'Switch between device details, feature support and a text report.'],
      ['Nothing is sent', 'Everything is read in this tab and shown only to you.'],
    ]],
    ['Keyboard Tester', 'Press keys to check each one works and see the codes it sends.', '', 'cat', 'custom', [
      ['Click the test area', 'Or start typing anywhere on the page.'],
      ['Press every key', 'Each key lights up on the keyboard once it has worked.'],
      ['Read the details', 'See the key, code, location and modifiers of every press.'],
    ]],
    ['MIME Type Lookup', 'Find the MIME type of a file extension, or the extensions of a type.', 'MIME', 'cat', 'text'],
    ['GitHub URL Parser', 'Split a GitHub link into its parts, with raw, clone and API links.', 'URL', 'cat', 'text'],
  ] },
];
