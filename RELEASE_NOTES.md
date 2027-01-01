# MicroBook 3.0.0

Start with a layout for a novel, an essay collection, a one-sheet talk, larger type or a sewn booklet. Set how many sheets you want to carry and the smallest type you can read. If the book still needs another sheet, MicroBook shows you how much paper it needs and keeps the whole text.

- **Check before printing.** The new sheet map takes you to empty cells, sparse areas and low-resolution pictures. Select a group of illustrations to resize, turn or exclude in one edit. Undo and redo work across draft changes.
- **Fold with consistent clearances.** Rich layouts place creases on the Letter grid. Control outside margins, column spacing and clearance at each fold separately. Turning the guides off leaves the text in place.
- **Choose which notes to print.** New Rich books omit recognized footnotes, endnotes, reference sections and printed link destinations by default. Restore notes after the referring paragraph or section without printing the ebook's return links. Review unmarked bibliographies in Content.
- **Make another proof faster.** Compatible header and guide edits reuse the last folded layout on the self-hosted server. The preview prioritizes the sheets around your current position.
- **Work from a script or an agent.** The self-hosted JSON CLI and versioned API can create a proof, inspect its layout, save print feedback and keep a chosen version. No AI account is required.

[Layout guide](https://github.com/DovieW/microbook-maker/blob/v3.0.0/docs/BOOK_STUDIO.md) · [CLI and API](https://github.com/DovieW/microbook-maker/blob/v3.0.0/docs/AGENT_API.md) · [Upgrade instructions](https://github.com/DovieW/microbook-maker/blob/v3.0.0/DEPLOYMENT.md)

## Upgrading

This is a source release. Build the tagged revision with Docker Compose. Back up both storage volumes first. Existing PDFs and saved selections remain available. A new Rich render can paginate differently. Keep a version before changing a layout.

Compose now binds to loopback. Anyone who can reach the server has access to the library. Put all routes behind authentication before allowing remote access. Publishing this tag leaves existing installations and the hosted demo unchanged.

The release was tested on Linux x86-64. ARM64 and physical print alignment still need checks. Try one sheet at actual size before a large print run.
