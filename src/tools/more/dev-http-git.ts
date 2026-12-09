// Batch: developer tools for web requests, git and quick references.
// Each row: name, one-line description, formats ('' for no file), tile code, runner, and own "How it works"
// steps for the live forms and references (the usual calculator steps talk about numbers).
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'dev', group: 'Web requests', rows: [
    ['cURL Generator', 'Build a ready-to-run curl command from a method, URL, headers and body.', 'CURL,HTTP', 'cat', 'text', [
      ['Describe the request', 'Pick the method, enter the URL and add headers or a body.'],
      ['Choose the options', 'Add auth, redirects or a timeout. The command updates as you type.'],
      ['Copy and run it', 'Paste it into bash or zsh, Git Bash or WSL. Nothing you type leaves this tab.'],
    ]],
    ['cURL Converter', 'Turn a curl command into fetch, Axios, Python, Go, PHP or Node.js code.', 'CURL', 'cv', 'text'],
    ['Fetch Code Generator', 'Write JavaScript fetch code with async/await, JSON handling and error checks.', 'JS,HTTP', 'cat', 'text', [
      ['Describe the request', 'Pick the method, enter the URL and add headers or a body.'],
      ['Pick the code style', 'Top-level await or a function, and how to read the response.'],
      ['Copy the code', 'It checks the status for you. Nothing you type leaves this tab.'],
    ]],
    ['Axios Code Generator', 'Write Axios request code with headers, a body, auth and error handling.', 'JS,HTTP', 'cat', 'text', [
      ['Describe the request', 'Pick the method, enter the URL and add headers or a body.'],
      ['Pick the code style', 'Choose import or require, and how to call Axios.'],
      ['Copy the code', 'It tells server errors from network errors. Nothing you type leaves this tab.'],
    ]],
    ['HTTPie Command Generator', 'Build an HTTPie command from a method, URL, headers and body.', 'HTTPIE,HTTP', 'cat', 'text', [
      ['Describe the request', 'Pick the method, enter the URL and add headers or a body.'],
      ['Choose the options', 'Add auth, redirects or a timeout. The command updates as you type.'],
      ['Copy and run it', 'Paste it into a terminal with HTTPie installed. Nothing you type leaves this tab.'],
    ]],
    ['Query String Builder', 'Build an encoded query string from key=value lines, or read one back.', 'URL', 'cat', 'text'],
    ['URL Cleaner', 'Strip tracking tags such as utm_source and fbclid from your links.', 'URL,TXT', 'cat', 'text'],
  ] },
  { category: 'dev', group: 'Git', rows: [
    ['Gitignore Generator', 'Make a .gitignore file for your languages, frameworks, systems and editors.', 'GITIGNORE,GIT', 'cat', 'text', [
      ['Choose what you use', 'Turn on your languages, tools, operating systems and editors.'],
      ['Add your own lines', 'They go at the end, under their own heading.'],
      ['Save it as .gitignore', 'Put it in the top folder of your repository. If the download is called gitignore.txt, rename it.'],
    ]],
    ['Conventional Commit Builder', 'Write a Conventional Commits message and the git commit command for it.', 'GIT', 'cat', 'text', [
      ['Fill in the parts', 'Pick a type, then write a short description as a command.'],
      ['Fix what it flags', 'It checks the length, the case and the full stop as you type.'],
      ['Copy the command', 'Run the git commit command in bash or zsh, or copy the message itself.'],
    ]],
    ['Git Branch Name Generator', 'Make a short, valid git branch name from a ticket and a description.', 'GIT', 'cat', 'text', [
      ['Pick a type', 'Then add the ticket ID and a few words about the work.'],
      ['Check the name', 'It follows git\'s naming rules and fits the length you set.'],
      ['Create the branch', 'Copy the git switch command and run it.'],
    ]],
  ] },
  { category: 'dev', group: 'References', rows: [
    ['HTTP Status Codes', 'Every HTTP status code with its meaning and when you see it.', 'HTTP', 'cat', 'text', [
      ['Search or filter', 'Type a code, a name or a word such as redirect.'],
      ['Read the table', 'Each code says what it means and when it usually shows up.'],
      ['Copy what you need', 'Copy or download the table as tab-separated text.'],
    ]],
    ['HTTP Headers Reference', 'Common request and response headers, what they do, with examples.', 'HTTP', 'cat', 'text', [
      ['Search or filter', 'Type a header name or a word such as cache or cookie.'],
      ['Read the table', 'Each header says who sends it, what it is for and an example.'],
      ['Copy what you need', 'Copy or download the table as tab-separated text.'],
    ]],
    ['Git Command Reference', 'Everyday git commands by topic, with safe ways to undo mistakes.', 'GIT', 'cat', 'text', [
      ['Pick a topic', 'Or search for a word such as undo, stash or tag.'],
      ['Read the warnings', 'Commands that rewrite history or delete work say so.'],
      ['Copy the command', 'Copy or download the table as tab-separated text.'],
    ]],
  ] },
];
