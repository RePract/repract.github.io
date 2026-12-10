#!/usr/bin/env python3
"""Local preview server for the site.

Same as `python3 -m http.server`, except every reply tells the browser to check
with the server before reusing its copy. Without that, a browser keeps old
scripts and styles after the files change, and new parts of the page do not
appear until a hard refresh.

    python3 tools/serve.py            # http://127.0.0.1:8765
    python3 tools/serve.py 9000
"""
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(ROOT)))
    print(f"http://127.0.0.1:{port}  (serving {ROOT})", flush=True)
    server.serve_forever()
