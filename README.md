# MicroBook

Turn an EPUB, PDF, Markdown file or text file into a pocket book. Fold the sheets as you read, or cut them into pieces and sew a tiny book.

[Try the hosted beta](https://microbook.dovieweinstock.workers.dev/) · [Sample PDF](samples/flatland-microbook.pdf) · [Self-hosting](#run-it-yourself) · [CLI and API](docs/AGENT_API.md)

![Flatland open in MicroBook, with layout controls beside the print preview](docs/images/workspace.png)

*Flatland by Edwin A. Abbott, from [Standard Ebooks](https://standardebooks.org/ebooks/edwin-a-abbott/flatland). [Sample settings and credits](samples/README.md)*

## Make a book

1. Open a file. For an EPUB, Markdown or text, start in **Rich → Layouts**. Try *Pocket novel* for dense text, *Essay collection* for articles with pictures, or *Talk notes* for a single duplex sheet.
2. Choose **Folded sheet** or [**Bound booklet**](docs/BOUND_BOOKLET.md). You can give a Rich book a sheet limit and a minimum type size. If the text needs more paper, MicroBook keeps the extra pages.
3. In **Content**, choose sections, change the order and review illustrations in groups. New Rich books start with recognized notes and printed link destinations off. To keep notes with their essays, choose **Layout → Links & notes → After section**.
4. Select **Apply**, then **Print check**. Jump to empty areas, small pictures or potential print problems before using any paper. Keep a version in History to return to that exact PDF.

![Print check for a sheet of Flatland](docs/images/print-check.png)

PDFs keep their original typesetting. Try larger pages, rotation and padding if the print is too small. **Basic** uses the original text layout. The [layout guide](docs/BOOK_STUDIO.md) covers grids, fold spacing, illustrations and other Rich controls.

## Printing

Print on portrait US Letter paper at **100% / actual size**. Set the printer to **one PDF page per side**. Try one duplex sheet first and check the folds and readability. For a bound booklet, flip on the long edge, cut on the solid guides and fold on the dashed lines.

## Run it yourself

```sh
git clone https://github.com/DovieW/microbook-maker.git
cd microbook-maker
docker compose -f docker-compose.production.yml up --build -d
```

Open [localhost:7777](http://localhost:7777). Docker builds for Linux x86-64 or ARM64. Keep both Docker volumes when upgrading. The self-hosted app has one shared library. Use an authenticated proxy for access from another device. See [deployment and backups](DEPLOYMENT.md).

The [hosted beta](docs/PUBLIC_HOSTING.md) keeps History in your browser. Clearing site data removes those books. The beta and the latest self-hosted release can differ.

To create a proof from a script, use Node 24 or newer with the local server running.

```sh
node tools/book.mjs make talk.md --preset notes --sheets 1 --out proof.pdf
```

The [JSON client and API](docs/AGENT_API.md) let a script compare proofs without changing the editor's current version. Nothing is sent to a printer.

## Development

```sh
npm run mb -- setup
npm run mb -- dev --no-build
npm run mb -- check --suite full
```

For native development, run `npm ci --ignore-scripts`, `npm run build` and `npm run dev`. Set `PUPPETEER_EXECUTABLE_PATH` to a local Chrome or Chromium executable if needed.

[Architecture](docs/ARCHITECTURE.md) · [Verification](docs/VERIFICATION.md) · [Image output](docs/IMAGE_OUTPUT.md) · [Changelog](CHANGELOG.md)

## License

MicroBook is licensed under [GPL-3.0](LICENSE). Books and artwork retain their own licenses. The Flatland sample is public domain in the United States. See its [source and attribution](samples/README.md). DRM-protected books aren’t supported.

Bundled print fonts include [IBM Plex Sans Condensed](apps/web/public/licenses/ibm-plex-sans-condensed.txt), [Literata](apps/web/public/licenses/literata.txt) and [Noto Emoji](apps/web/public/licenses/noto-emoji.txt).
