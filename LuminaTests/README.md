# Lumina 2.2.0 tests

Run from the parent directory on Windows with Node.js 26. Set TEST_CHROME to a Chrome for Testing executable supporting unpacked extensions. The browser tests use a new temporary profile. The offline tests require the LuminaTranslate Python environment and en_vi pack. Stop any existing bridge on port 18761 before running those suites one at a time.

- node LuminaTests/regression.cjs tests the worker, errors, queue, caching and caption timing with simulated responses.
- node LuminaTests/browser.cjs tests the unpacked extension against a local website and the real offline bridge.
- For PDF tests, install reportlab, pypdf and Pillow in a test Python environment, then run python LuminaTests/pdf_sample.py and node LuminaTests/pdf.cjs. These tests send synthetic examples to Google. They use the local OCR files, local bridge and Chrome print rendering. The resulting files are in tmp/pdfs. Tests open local file URLs and a local HTTP fixture directly in Chrome. They check mouse selection, keyboard events, in-place translation, bilingual mode, returning to the browser viewer and the print preview tab.
- node LuminaTests/sites.cjs and node LuminaTests/youtube.cjs are optional public website smoke tests. Public sites may require login or block automation. The tests use markers for page text, with a small allowlist of public labels eligible for online translation.

The 2.2.0 run passed 31 PDF checks, 36 browser checks and 5 regression groups. Public site tests are separate from these counts.
