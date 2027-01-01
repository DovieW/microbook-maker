# Rich EPUB features

Rich mode can preserve EPUB navigation and semantics while adding references that work on paper. These controls apply to reflowed content. See [Fitting a book to paper](BOOK_STUDIO.md) for physical layout options.

## Defaults and controls

New Rich books start with compact generated contents, PDF bookmarks, clickable links and semantic passages. Recognized notes and added printed link destinations start off. Existing saved settings keep their choices. The compatibility setting **Existing layout** uses the book's previous note placement.

| Group | Settings | New-book default |
| --- | --- | --- |
| Navigation & references | Printed contents: compact / publisher / none; parts and chapters / all sections | Compact; parts and chapters |
| Navigation & references | PDF bookmarks and bookmark depth | On; parts and chapters |
| Navigation & references | Chapter names in position headers | Off |
| Navigation & references | Original page references: off / mini headers / source boundaries | Off |
| Links & notes | Printed URLs after text, as a chapter list, as a book list or hidden | Hidden |
| Links & notes | Clickable PDF links and printed internal destinations | Links on, destinations off |
| Links & notes | Notes after a section, chapter or paragraph, at the end, at source or off | Off |
| Special passages | Quotes, epigraphs, letters, poetry, asides; spacing and indentation | Enabled, 0.25 em gap and 0.5 em quote/aside indent |
| Headings | MicroBook / available publisher heading font | MicroBook |
| Headings | Chapter drop caps, two or three lines | Off; two lines |
| Content → Defaults | Preserve vector SVG / raster compatibility | Preserve vector |

Settings remain per-document drafts until Apply. Revert, retained versions, mode caches, source navigation, and output cancellation retain their existing behavior. Outdated completed PDFs are offered an explicit **Update layout** action; opening a document does not silently replace its PDF.

## Printable and clickable references

Compact contents and internal-link references use final locations such as **Sheet 3 · Back · Cell 6**. Cells count left to right, top to bottom on each printed side. The layout reserves location space before pagination and fills it from final destinations afterward, avoiding a pagination feedback loop. PDF bookmarks and links target the actual content block, not the generated contents entry.

A link's visible words remain part of the book. Choose **Printed URLs** to append addresses or list them by chapter or book. An address already visible as link text is printed once. The renderer never fetches a link destination.

When clickable links are on, the picture itself carries the link. Requesting a printed URL places its label with the caption. Hiding printed URLs removes the extra label and leaves the publisher's caption alone.

With notes off, MicroBook omits recognized footnotes and endnotes along with their numbered callouts. A fresh EPUB can also start with standalone sections named *Bibliography*, *References*, *Works cited* and similar titles deselected when there is other prose. Re-enable these under **Content**. Unmarked references embedded in ordinary prose may still appear.

With notes on, multi-paragraph notes stay together in the source model. A repeated reference gets one note at the first included reference. **After section** uses EPUB sections or level-one and level-two Markdown headings. Use **After referring paragraph** when one section contains many essays. The first word of a note can link back in the PDF. Recognized return links add no navigation text on paper.

Generated contents, printed URLs, and navigation labels are excluded from source reading offsets and word counts. The renderer verifies source character coverage separately from generated display text.

## Source-dependent features and limits

- Semantic passage formatting relies on EPUB markup and existing line breaks. It does not guess that ordinary prose is poetry or invent stanza divisions.
- Page references use EPUB pagebreak markers or page-list navigation. Books without either cannot acquire authentic original page numbers. Header references require position headers to be enabled.
- Compact contents replaces publisher contents explicitly identified by semantic markup, EPUB guide references, or navigation landmarks; ambiguous unmarked front matter is preserved to avoid deleting prose.
- Publisher fonts are optional and limited to headings. Local TTF, OTF, WOFF, and WOFF2 fonts are validated with Fontkit. Standard IDPF/Adobe font obfuscation is supported; DRM remains unsupported. Missing, damaged, restricted, or oversized fonts fall back to MicroBook typography with a diagnostic. Arbitrary publisher CSS/page geometry is not adopted.
- Drop caps apply to Latin chapter-opening prose. Notes, special passages, and non-Latin openings keep their normal typography.
- SVG is preserved as vector by default. Raster compatibility rasterizes only SVG images after placement, at up to 600 dpi with a 40-megapixel cap; body text remains vector text. This is a compatibility option, not a guarantee of improved printer output.
- Audio/video, scripting, fixed-layout EPUB reconstruction, MathML conversion, and true cell-bottom footnotes are outside this implementation.

## Implementation and verification

Import revision 5 recognizes linked EPUB notes, including common endnote roles, and Markdown footnotes. The renderer works on a derived sequence so changing note placement leaves the original source alone. Keep a version to preserve a particular PDF.

Tests cover legacy defaults, immutable imported source, note deduplication and excluded note containers, linked captions/tables, navigation-only page markers, damaged fonts, and IDPF/Adobe font obfuscation. Browser checks inspect actual PDF outlines, link annotations, URL text, note occurrence, optional typography, and layout coverage, alongside the existing Basic and workspace suites.
