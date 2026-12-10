# AGIBOT Training Hub (page code only)

This repository holds only the design and page code of the Agitech training hub. **It contains no content.** All questions, answers, links and notes live in a private Google Sheet, and the page is served by an Apps Script web app attached to that sheet, behind Google sign-in. Only people the sheet is shared with can open it.

Do not commit content, contacts or credentials here. `index.html` only redirects to the web app, which requires Google sign-in.

## How it fits together

- `gas/Code.gs` and `gas/Index.html` are pasted once into the sheet's Apps Script project (Extensions, Apps Script) and deployed as a web app with "Execute as: User accessing the web app" and "Who has access: Anyone with Google account".
- `gas/Index.html` is a small shell that loads `assets/style.css`, `assets/marked.min.js` and `assets/hub.js` from this repository's GitHub Pages. A push here changes the page for everyone, with no re-deploy.
- `assets/hub.js` reads every tab through `getData()` and saves edits through `saveEntry()`.
- A change to `gas/Code.gs` must be pasted into Apps Script again and published with Deploy, Manage deployments, Edit, Version: New version. That keeps the same web app link.

## Sheet layout

- **Entries**: one row per card. Columns: Group, Question / Title, Status, Priority, Details, Answer, Links / Videos, Model, From, Tags, Notes, Updated.
- **Groups**: Title, Section, Intro. Row order is menu order.
- **Settings**: Key, Value (Title, Eyebrow, Lead).
- Any other tab named exactly like a group is shown as a table at the top of that group (for example "Support channels").

## Files

- `assets/marked.min.js`: Markdown renderer (MIT licence, see `assets/marked.LICENSE.md`).
