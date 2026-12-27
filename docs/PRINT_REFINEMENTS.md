# Physical-print refinements

Rich uses continuous paragraphs and an inline image layout for new books. See [image output](IMAGE_OUTPUT.md) for color and toner settings.

- In **Content → Defaults**, choose an image layout and orientation for the book. Folded sheets offer Flourish, Inline, Full cell, Full two cells, and Full four cells. Booklets offer Flourish, Inline, and Full page.
- A two-cell image reserves two neighboring cells on the same row. A four-cell image reserves a quadrant. When a spread cannot start in the current cell, it moves to a compatible position.
- The first cell has no position header, including both halves of an opening two-cell illustration. Later row position headers remain optional.
- **Advanced → Source page numbers** is off by default. These are the tiny original-edition page labels imported from EPUB, not note references. Actual notes and their references remain present.
- **Advanced → Paragraphs → Blank line** adds one body-line-height gap between paragraphs. Continuous remains the default. New line and the adjustable paragraph-gap control are available for finer spacing.
- Part and chapter headings have independent size, spacing, and upright/italic controls. Parts default to upright; chapters default to italic. Changing these controls does not change the physical body-text size.
- Generated PDF text and rules are pure black, including Basic Markdown links/quotes and Rich position labels. Images retain original colors and resolution. The PDF audit checks actual vector text colors and permits source image lettering inside recorded image regions.

The Classic reference test still requires identical original text, cells, geometry, and reference pixels after removing the intentional justification and black-ink styling corrections. Basic's imported content and pagination algorithm are unchanged.

## Verification

The synthetic `two-cell-images.epub` exercises 18 captioned, asymmetric illustrations across multiple rows and printed sides. PDF extraction checks every caption and intervening text; browser geometry checks centering, orientation, aspect ratio and complete-sheet preview. In particular, bottom-row illustrations must survive actual PDF printing: rotating a tall HTML container can cause Chromium to fragment it before transforming it. The renderer instead rotates the atomic image and short caption/label boxes within a physical-size container.

Run `npm run mb -- check --suite full` for the reference, application, boundary and public-book checks. Every render report includes a PDF text-color audit. Generated reports and private inputs remain outside tracked fixtures.

Physical validation still requires a duplex print at actual size, using the established duplex edge setting, then turning and folding the paper. Software checks cannot verify the printer's margins, feed direction, toner or readability.

## Fold lines and text clipping

**Fold lines** controls the marks on paper. **Space at folds** controls extra space around folds. With fold lines set to **None**, Rich leaves a small inset around the text before pagination. Tight line spacing reserves additional room for taller letters at cell edges. Use **Update layout** to regenerate an older PDF.

The borderless regression in `tests/browser/fold-lines.spec.ts` compares print-media screenshots with cell clipping enabled and disabled. Matching images show that the cell edge removes no ink for the test fixture. To investigate a discrepancy on paper, start with the affected settings and the downloaded PDF. See [open verification work](VERIFICATION.md#open-verification-work).

## Brother HL-L6200DW

Keep **Toner Save off** for these small-print books; Brother says it makes print lighter and does not recommend it for photos or grayscale images. On the printer: General Setup → Ecology → Toner Save → Off.

The model supports up to **1200 × 1200 dpi**. Try the highest available resolution for the fine text and illustrations, accepting slower printing. Brother's Windows driver also provides Improve Gray Printing and Improve Thin Line; availability and wording depend on the installed driver, particularly on Linux. These are driver choices, not filters baked into the exported image, so the same PDF retains its colors for a future color printer.

Sources: [Brother Toner Save guidance](https://support.brother.com/g/b/faqend.aspx?c=us&faqid=faq00000020_500&lang=en&prod=hll6200dw_us_as), [Brother user guide, printed pages 66 and 353](https://download.brother.com/welcome/doc100494/cv_hll5000d_use_oug_b.pdf).

## Choosing individual illustrations

Open an image in **Content** to preview it and change its layout or orientation. Uncheck the row, then Apply to omit that occurrence and its caption. Recheck it to restore it. The source file and original image assets remain available.

Image choices are saved per document. Separate occurrences of the same asset can have different settings. Chapter artwork represented by a text heading stays with that heading.

Repeated import notes are grouped by code and message with an occurrence count. The original detailed diagnostic records remain available in render reports.

Image selection verification checks that omitting an illustration removes its caption, keeps subsequent text in order, and leaves other occurrences of the same asset available. Browser checks cover draft edits, reload, Apply, cached output, and isolation between documents.

### Per-image layout

Choose **Use book default** in the image's layout control to inherit the book-wide setting. Older settings files can use `imageCellSpans`; the current layout control reads those overrides. Excluding an image retains its layout for when it is restored.

Mixed layouts are verified with both book defaults. The checks cover caption placement, rotation, and printed bounds.
