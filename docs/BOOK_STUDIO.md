# Fitting a book to paper

In **Layout**, choose **Rich → Layouts** for an EPUB, Markdown file or plain text. A layout changes the draft. Check the settings and choose **Apply** to see the result. Undo and Redo work across layout, metadata and content-selection edits in the current session. Use Ctrl or Cmd with Z to undo and Shift+Z to redo. Ctrl+Y works too.

| Start with | Paper and type | Good for |
| --- | --- | --- |
| Pocket novel | 4 × 4, 6 px, continuous paragraphs | Dense prose |
| Essay collection | 4 × 4, a little more leading, three lines kept with a heading where possible | Short pieces with figures |
| Talk notes | 3 × 3, IBM Plex Sans Condensed, one duplex sheet | A handout to read while speaking |
| Easy reading | 2 × 3, larger Literata type | More space between lines |
| Sewn booklet | 16 small pages per full signature | [Cutting and binding](BOUND_BOOKLET.md) |

Use **Save current layout** to reuse draft settings with another book. A saved layout leaves out the book text, section order and selection, custom heading patterns, and individual image choices. Give it a print note and mark it Trial, Tested or Avoid. Keep a version in History when you want to preserve a specific PDF.

## Fit a sheet limit

Choose a minimum and maximum text size. A sheet has two sides. A 3 × 3 grid fits 18 cells on one duplex sheet. MicroBook tries the largest size first and searches in quarter-pixel steps. The minimum is a hard floor. If the text needs another sheet, the preview keeps it and reports that the target was exceeded.

For a short talk, try the one-sheet preset. For a long book, first render at a comfortable fixed size. Use the resulting sheet count to pick a realistic target. Fitting can take several layout passes.

## Keep folds clear

- Set **Page margins** for the outside edge. A fresh Rich layout starts with 3 mm. Increase it for printers that clip the edges.
- **Space at folds** splits the gap across a crease. A 4 mm gap reserves at least 2 mm on each side. **Reading folds** follows the reading order. **Every crease** protects every internal division. You can also protect just the rows or columns.
- **Column gap** sets a minimum between columns. The larger clearance wins when both rules apply. A narrow safety inset stays even with spacing off.
- **Fold lines** only changes the marks. A line can be hidden without changing line breaks. Use **Actual size**, portrait Letter, one PDF page per side, duplex on the long edge. Check one physical sheet before a long run.

## Keep the right notes

New Rich imports omit recognized notes, their callout numbers, and added print destinations. To read footnotes with individual essays, open **Links & notes** and choose **After section**. This uses the source sections. If several essays are a single section, try **After referring paragraph**. Plain bibliographies and source credits can be ordinary prose. Check **Content** for these. [How references are detected](RICH_EPUB_FEATURES.md)

## Review a group of images

Open **Content → Review images**. Filter by shape, repetition, low resolution, individual edits or exclusion. **Select shown** affects the filtered set. Selections persist across filters until you clear them. Change size, orientation or visibility, then **Update draft**. One Undo reverses the group. Apply to render.

![Choosing three illustrations from Flatland to edit together](images/image-review.png)

**Fit by shape** takes the grid and source resolution into account. **Save space** puts images in the text. **Large illustrations** favors wide spreads. **Fixed layout** uses your chosen layout. A specific edit takes priority. **Use book default** removes that override.

**Text first** can move nearby prose into space before a picture. **Keep source order** can leave gaps where a spread needs the next row. A two-cell or four-cell choice always keeps its size on folded sheets. Booklet pictures fit a single page.

## Check the proof

![Front and back of the first sheet of Flatland with the Essay collection preset](images/print-check.png)

**Print check** maps each side, including spans and binding blanks. Shading shows height used, including reserved illustration space. It does not count individual ink pixels. A sparse cell uses less than a fifth of the available height. The final reading cell, continuation cells and intentional signature padding are exempt. Print check flags low-resolution raster images below 120 pixels per inch. These are review prompts, and you can still print.

Choose a cell to open it in the preview. Suggested changes go into the draft. The report always refers to the applied PDF. Its JSON download contains counts, geometry, timings, suggestions and locations without prose or page images. Feedback is saved in the self-hosted library. In the hosted edition you can download the note and decide where to send it.

The illustrations here come from the [Flatland sample edition](../samples/README.md). This example includes all illustrations and uses different settings from the three-sheet sample.

For automated proofing, see the [command line and API](AGENT_API.md).
