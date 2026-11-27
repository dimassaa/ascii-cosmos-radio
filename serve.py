#!/usr/bin/env python3
"""Static server for local development.

`python3 -m http.server` sends no Cache-Control header, so Chrome happily
serves stale JS after an edit. This version marks everything no-store, which
makes reloads reliable while iterating.

Usage: python3 serve.py [port]
"""
import http.server
import socketserver
import sys


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("", port), Handler) as httpd:
        print("ASCII Cosmos Radio -> http://localhost:%d" % port)
        httpd.serve_forever()


if __name__ == "__main__":
    main()
