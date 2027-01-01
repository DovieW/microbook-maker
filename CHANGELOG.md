# Changelog

## [3.0.0](https://github.com/DovieW/microbook-maker/releases/tag/v3.0.0) · 2027-01-01

### Layout and printing

- Added reusable layouts, independent grid dimensions from two to four rows and columns, a sheet budget with a minimum text size, and controls for typography and headings.
- Aligned Rich fold spacing and guides to the physical sheet. Guides can be hidden without changing pagination. Added separate clearance for neighboring columns.
- Improved text flow near full-cell pictures. Manual spreads keep their chosen size. Added illustration review, bulk edits and automatic sizing by shape.
- Turned recognized references and printed link destinations off for new Rich imports. Notes can follow the referring paragraph or source section. Removed redundant return labels from printed notes.
- Added a print check with navigation to flagged cells, a downloadable layout report and print feedback.

### Editing and automation

- Added draft undo and redo. Reduced work when jumping through the preview and reopening History. The self-hosted renderer reuses compatible folded layouts for some header and guide edits.
- Added the [self-hosted CLI and API](docs/AGENT_API.md) with a machine-readable schema, retry-safe submissions, revision checks, proof inspection and saved layouts.

### Upgrades

- Kept the Basic engine and existing PDF files. New Rich layouts can change sheet counts. Saved choices take precedence over new defaults.
- Changed Compose publishing to loopback. Container builds and hosted deployments run on demand. See [self-hosting and upgrades](DEPLOYMENT.md).

## [2.5.3](https://github.com/DovieW/microbook-maker/releases/tag/v2.5.3)

- Retried temporary History failures and recovered the book list when the browser came back online.

[Earlier releases](https://github.com/DovieW/microbook-maker/releases)
