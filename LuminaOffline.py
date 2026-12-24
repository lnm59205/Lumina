"""Optional local-only bridge for Lumina Translate Live 2.0."""
import json
import re
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "LuminaTranslate"))
import offline_engine

offline_engine.offline_models_dir = lambda: ROOT / "lumina_models"
engine = offline_engine.OfflineTranslator()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        if (self.path != "/translate" or self.headers.get("Host") != "127.0.0.1:18761"
                or not re.fullmatch(r"chrome-extension://[a-p]{32}", self.headers.get("Origin", ""))
                or self.headers.get("X-Lumina") != "2"
                or self.headers.get_content_type() != "application/json"):
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 32768:
                raise ValueError
            texts = json.loads(self.rfile.read(size))["texts"]
            if not isinstance(texts, list) or not 0 < len(texts) <= 16 or not all(
                isinstance(t, str) and 0 < len(t) <= 3000 for t in texts
            ):
                raise ValueError
        except (ValueError, TypeError, KeyError):
            return self.send_error(400)
        results = engine.translate_batch(texts, "en", "vi")
        if not results:
            return self.send_error(503)
        body = json.dumps({"translations": results}, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    if not engine.has_pair("en", "vi"):
        sys.exit("Missing en_vi model in lumina_models.")
    with HTTPServer(("127.0.0.1", 18761), Handler) as server:
        server.timeout = 5
        print("Lumina Offline EN -> VI | 127.0.0.1:18761 | Ctrl+C to stop", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
