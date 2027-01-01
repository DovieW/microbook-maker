// Keep the selected faces inside the print document, including in the hosted renderer.
import emoji from '@fontsource/noto-emoji/files/noto-emoji-emoji-400-normal.woff2';
import plex400normal from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-400-normal.woff2';
import plex400italic from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-400-italic.woff2';
import plex500normal from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-500-normal.woff2';
import plex500italic from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-500-italic.woff2';
import plex700normal from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-700-normal.woff2';
import plex700italic from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-700-italic.woff2';
import literata400normal from '@fontsource/literata/files/literata-latin-400-normal.woff2';
import literata400italic from '@fontsource/literata/files/literata-latin-400-italic.woff2';
import literata500normal from '@fontsource/literata/files/literata-latin-500-normal.woff2';
import literata500italic from '@fontsource/literata/files/literata-latin-500-italic.woff2';
import literata700normal from '@fontsource/literata/files/literata-latin-700-normal.woff2';
import literata700italic from '@fontsource/literata/files/literata-latin-700-italic.woff2';
const families: Record<string, { family: string; faces: { weight: number; style: string; url: string }[] }> =
  {
    'plex-condensed': {
      family: 'IBM Plex Sans Condensed',
      faces: [
        { weight: 400, style: 'normal', url: plex400normal },
        { weight: 400, style: 'italic', url: plex400italic },
        { weight: 500, style: 'normal', url: plex500normal },
        { weight: 500, style: 'italic', url: plex500italic },
        { weight: 700, style: 'normal', url: plex700normal },
        { weight: 700, style: 'italic', url: plex700italic },
      ],
    },
    literata: {
      family: 'Literata',
      faces: [
        { weight: 400, style: 'normal', url: literata400normal },
        { weight: 400, style: 'italic', url: literata400italic },
        { weight: 500, style: 'normal', url: literata500normal },
        { weight: 500, style: 'italic', url: literata500italic },
        { weight: 700, style: 'normal', url: literata700normal },
        { weight: 700, style: 'italic', url: literata700italic },
      ],
    },
  };
// A monochrome outline glyph can be embedded and selected as text in
// Chromium PDFs. Some container images have no system emoji font at all.
export async function installSymbols() {
  // Keep the face in the HTML snapshot used to print the hosted edition.
  const style = document.createElement('style');
  style.textContent = `@font-face{font-family:"MicroBook Symbols";src:url("${emoji}") format("woff2");unicode-range:U+1F000-1FAFF}`;
  document.head.append(style);
  await document.fonts.load('12px "MicroBook Symbols"', '💰');
}
export async function installType(font: string, medium: boolean) {
  const selected = families[font];
  if (!selected) return;
  const faces = selected.faces.filter((f) => f.weight !== 500 || medium);
  const style = document.createElement('style');
  style.textContent = faces
    .map(
      (f) =>
        `@font-face{font-family:"${selected.family}";font-weight:${f.weight};font-style:${f.style};src:url("${f.url}") format("woff2")}`,
    )
    .join('\n');
  document.head.append(style);
  await Promise.all(
    faces.map((f) => document.fonts.load(`${f.style} ${f.weight} 12px "${selected.family}"`)),
  );
}
