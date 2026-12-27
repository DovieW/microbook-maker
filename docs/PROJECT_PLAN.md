# MicroBook project plan

## 1. Establish the project record

Use the existing [MicroBook repository](https://github.com/DovieW/microbook-maker) and its release history. This page records the current product requirements, decisions, and next questions. Keep detailed designs in the linked docs and track implementation and acceptance criteria in the existing GitHub issues. Update this page when a decision changes priorities, scope, or a release requirement.

The latest release when this plan was recorded is [v2.5.3](https://github.com/DovieW/microbook-maker/releases/tag/v2.5.3). ARM64 Docker support shipped in v2.5.1, the borderless clipping fix in v2.5.2, and History retry and recovery in v2.5.3. The clipping fix was verified with tight line spacing. The original report of text appearing outside a cell still needs a matching PDF and settings for a conclusive comparison.

## Requirements and design

- Turn EPUB, PDF, Markdown, and text files into a previewable, printable PDF. Preserve the selected content and keep text readable at cell and fold edges.
- Support folded sheets and bound booklets. Preserve the original page layout for PDF inputs while allowing page selection, rotation, and placement.
- Keep editing in a draft until Apply. Print and Download use the displayed PDF. Failed work should leave the last usable preview and the draft available. A kept version preserves a named PDF and its settings.
- Keep ordinary changes easy to find and expose advanced print controls when needed. Diagnose print problems in terms of the sheet, side, and cell the reader can inspect.

See the [workspace design](WORKSPACE_REDESIGN.md), [print refinements](PRINT_REFINEMENTS.md), and [booklet guide](BOUND_BOOKLET.md) for existing design decisions.

## Architecture and integrations

The shared document model and print settings live in `packages/core`. Basic preserves its established print geometry. The Rich renderer measures and paginates selected content, and the preview uses the resulting cell map to navigate the actual PDF. See [architecture](ARCHITECTURE.md) and [verification](VERIFICATION.md).

Self-hosted installs use Docker on Linux x86-64 or ARM64 and retain the library in persistent storage. The hosted edition stores history in the browser. It lays out EPUB and text locally and uses Cloudflare Browser Run to produce their PDFs. Imported PDFs are arranged in the browser. Optional metadata lookup uses Open Library. See [public hosting](PUBLIC_HOSTING.md) and [deployment](../DEPLOYMENT.md).

## Proposed order of work

1. **Make print problems reproducible.** Compare the original and regenerated PDFs at the same cell with the original layout settings. Capture recurring failures in synthetic fixtures and build on the fold bounds checks in [#67](https://github.com/DovieW/microbook-maker/issues/67). Use those checks to inform print readiness in [#68](https://github.com/DovieW/microbook-maker/issues/68).
2. **Shorten the Apply loop.** Measure import, pagination, image processing, PDF generation, and preview loading for representative books. Start by investigating safe pagination reuse for metadata changes that leave geometry intact, as scoped in [#81](https://github.com/DovieW/microbook-maker/issues/81). Use those measurements to prioritize broader caching and progressive previews in [#77](https://github.com/DovieW/microbook-maker/issues/77).
3. **Make work easier to resume.** Verify that drafts and previews recover through reloads and failed renders ([#76](https://github.com/DovieW/microbook-maker/issues/76)). Then scope portable projects ([#74](https://github.com/DovieW/microbook-maker/issues/74)) and keyboard access ([#78](https://github.com/DovieW/microbook-maker/issues/78)) against the existing workflow.

## Open questions

- Which source, settings, browser, and printed cell reproduce the remaining spill report? Does it appear in the downloaded PDF or only on paper?
- Which Apply phase costs the most in hosted and self-hosted use? Which metadata changes can prove that the header and body geometry stay stable?
- Which print findings should block output, and which should be advisory?

Review changes against the relevant existing tests and [release checklist](RELEASE_CHECKLIST.md). Use public-domain or synthetic material for shared fixtures. Keep private test files and credentials out of this public repository.
