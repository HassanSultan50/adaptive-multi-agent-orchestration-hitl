# Facts: the single source of truth

Agents may state only what this file supports (Rule 1). To use a new fact, add it here first;
in a real project the human confirms each fact before it lands. The validator checks every
claim term of `hitl.config.json` against this file, and the reviewer agent checks meaning.

This example describes a fictional product, Example Widget, so the quick start has something
to write about.

## Example Widget 2.1

- Example Widget is a command-line tool that turns spreadsheets into HTML reports.
- Version 2.1 adds CSV export, so a report's tables open in any spreadsheet tool.
- Version 2.1 adds a dark mode to the HTML report.
- It runs on Linux and macOS.
- It is free software under the MIT license.
