# 0004: Rich text editor that still stores Markdown

Requested by Sarthak, 2026-12-30.

**Decision.** Notes open in a rich text editor (Tiptap) with a toolbar. The stored format stays Markdown, and a button
switches to editing the Markdown directly.

**Why.** The GitHub copies stay readable, existing notes need no conversion, and leaving Tiptap later costs nothing.

**Safeguards.**

- Before opening a note, the app checks that the rich editor would keep its meaning. Notes with raw HTML or footnotes
  open as Markdown instead, with an explanation.
- Opening a note never changes it. The first real edit may tidy its Markdown, for example by padding table columns.
- Typed text such as `# apt update` is escaped, so it does not turn into a heading.

**Alternatives.** Storing HTML or the editor's own format would keep more formatting, but make the GitHub copies hard to
read and edit.

**Consequences.** Only what Markdown supports is available, so no underline, colours or font sizes. The browser app grew
from about 120 KB to 290 KB compressed.
