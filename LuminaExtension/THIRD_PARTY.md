# PDF reader dependencies

The browser extension includes these local dependencies. No scripts, OCR models or fonts are loaded from a CDN at runtime.

- [PDF.js](https://github.com/mozilla/pdf.js) via pdfjs-dist 5.4.624. Apache-2.0, see vendor/pdf/LICENSE. The file textLayer.css contains the text layer portion of the upstream viewer stylesheet. Font, CMap, ICC and WebAssembly notices are included in their respective subdirectories.
- [Tesseract.js](https://github.com/naptha/tesseract.js) 6.0.1 and [Tesseract.js-core](https://github.com/naptha/tesseract.js-core) 6.1.2. Apache-2.0, see vendor/ocr/LICENSE.md and vendor/ocr/LICENSE. Additional bundled notices are adjacent to the scripts.
- [Tesseract OCR language data](https://github.com/naptha/tessdata) via @tesseract.js-data/eng and @tesseract.js-data/vie, version 1.0.0, 4.0.0_best_int. The npm packaging is MIT. Trained data are from the Tesseract project under Apache-2.0.
