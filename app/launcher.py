"""Desktop launcher for the Taskmenedger PWA bundle.

The launcher starts a local HTTP server in a background thread that serves
``index.html`` plus the ``css``/``js`` folders shipped next to the executable,
and opens the app in a native window via pywebview.

The web app stores tasks via the File System Access API directly into a vault
folder chosen by the user, so no data ever leaves the machine.
"""

from __future__ import annotations

import http.server
import socket
import socketserver
import sys
import threading
from functools import partial
from pathlib import Path

import webview


WINDOW_TITLE = "Taskmenedger · Планировщик"
WINDOW_WIDTH = 1280
WINDOW_HEIGHT = 820


def resource_root() -> Path:
    """Folder where the web bundle lives.

    When packaged by PyInstaller, the executable sits next to ``index.html``
    in the install directory, so we use the executable folder. In development
    we use the repository root.
    """
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parents[1]


def pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):  # noqa: A002 - signature from stdlib
        return


def start_server(root: Path, port: int) -> socketserver.TCPServer:
    handler = partial(QuietHandler, directory=str(root))
    server = socketserver.ThreadingTCPServer(("127.0.0.1", port), handler)
    server.daemon_threads = True
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server


def main() -> None:
    root = resource_root()
    if not (root / "index.html").exists():
        # Fail early with a clear message instead of an empty webview.
        sys.stderr.write(
            f"Web bundle not found in {root}. Make sure index.html, css/ and js/ "
            "live next to the executable.\n"
        )
        raise SystemExit(2)

    port = pick_free_port()
    server = start_server(root, port)
    url = f"http://127.0.0.1:{port}/index.html"

    try:
        webview.create_window(
            WINDOW_TITLE,
            url,
            width=WINDOW_WIDTH,
            height=WINDOW_HEIGHT,
            min_size=(900, 600),
            confirm_close=False,
        )
        webview.start()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
