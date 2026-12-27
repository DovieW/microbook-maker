import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
  rectangle,
  clip,
  endPath,
  drawObject,
  type PDFPage,
} from 'pdf-lib';

function numbers(dict: PDFDict, key: string, count: number): number[] | undefined {
  const array = dict.lookup(PDFName.of(key));
  if (!(array instanceof PDFArray) || array.size() !== count) return;
  const values = Array.from({ length: count }, (_, i) => array.lookup(i));
  if (!values.every((value) => value instanceof PDFNumber)) return;
  const result = values.map((value) => (value as PDFNumber).asNumber());
  return result.every(Number.isFinite) ? result : undefined;
}

/** Paint printable annotation appearances into a working copy before page embedding.
 * Appearance placement follows ISO 32000-1, 12.5.5 (transformed BBox to Rect).
 * The XObject retains its resources, vector content and transparency.
 */
export function flattenPrintableAnnotations(page: PDFPage): number {
  const annotations = page.node.Annots();
  if (!annotations) return 0;
  const context = page.doc.context;
  let missing = 0;
  for (let i = 0; i < annotations.size(); i++) {
    const annotation = annotations.lookup(i);
    if (!(annotation instanceof PDFDict)) continue;
    const flag = annotation.lookup(PDFName.of('F'));
    const flags = flag instanceof PDFNumber ? flag.asNumber() : 0;
    // Print flag; hidden/invisible annotations must not become printed content.
    if (!(flags & 4) || flags & 3) continue;
    const appearances = annotation.lookup(PDFName.of('AP'));
    let appearance = appearances instanceof PDFDict ? appearances.get(PDFName.of('N')) : undefined;
    const normal = context.lookup(appearance);
    if (normal instanceof PDFDict) {
      const state = annotation.lookup(PDFName.of('AS'));
      appearance = state instanceof PDFName ? normal.get(state) : undefined;
    }
    const stream = context.lookup(appearance);
    const rect = numbers(annotation, 'Rect', 4);
    const box = stream instanceof PDFStream ? numbers(stream.dict, 'BBox', 4) : undefined;
    if (!(stream instanceof PDFStream) || !rect || !box) {
      missing++;
      continue;
    }
    const matrix = numbers(stream.dict, 'Matrix', 6) || [1, 0, 0, 1, 0, 0];
    const [a, b, c, d, e, f] = matrix;
    const points = [
      [box[0], box[1]],
      [box[0], box[3]],
      [box[2], box[1]],
      [box[2], box[3]],
    ].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
    const left = Math.min(...points.map((p) => p[0]));
    const bottom = Math.min(...points.map((p) => p[1]));
    const width = Math.max(...points.map((p) => p[0])) - left;
    const height = Math.max(...points.map((p) => p[1])) - bottom;
    const x = Math.min(rect[0], rect[2]),
      y = Math.min(rect[1], rect[3]);
    const w = Math.abs(rect[2] - rect[0]),
      h = Math.abs(rect[3] - rect[1]);
    if (width <= 0 || height <= 0 || w <= 0 || h <= 0) {
      missing++;
      continue;
    }
    const reference = appearance instanceof PDFRef ? appearance : context.register(stream);
    const object = page.node.newXObject('PrintedAnnotation', reference);
    const sx = w / width,
      sy = h / height;
    page.pushOperators(
      pushGraphicsState(),
      rectangle(x, y, w, h),
      clip(),
      endPath(),
      concatTransformationMatrix(sx, 0, 0, sy, x - left * sx, y - bottom * sy),
      drawObject(object),
      popGraphicsState(),
    );
  }
  // Embedding paints page contents only; do not leave active annotations on the copy.
  page.node.delete(PDFName.of('Annots'));
  return missing;
}
