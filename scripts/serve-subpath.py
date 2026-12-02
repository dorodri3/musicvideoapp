#!/usr/bin/env python3
"""Serve the app under /musicvideoapp/ (GitHub Pages project-site layout).
Usage: python3 scripts/serve-subpath.py [port=8766] [bind=127.0.0.1]
"""
import functools, os, sys
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREFIX = '/musicvideoapp'
NO_CACHE = ('.js', '.mjs', '.html', '.htm', '.css')

class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        raw = self.path
        path = raw.split('?', 1)[0].split('#', 1)[0]
        rest = raw[len(path):]
        if path == PREFIX:
            self.send_response(301)
            self.send_header('Location', PREFIX + '/' + rest)
            self.end_headers()
            return
        if path == PREFIX + '/':
            self.path = '/' + rest
            return super().do_GET()
        if path.startswith(PREFIX + '/'):
            self.path = path[len(PREFIX):] + rest
            return super().do_GET()
        self.send_error(404, 'This test server mounts the app at ' + PREFIX + '/')

    def do_HEAD(self):
        self.do_GET()

    def end_headers(self):
        path = self.path.split('?', 1)[0].split('#', 1)[0]
        if path.endswith('/') or path.lower().endswith(NO_CACHE):
            self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

class Server(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
    bind = sys.argv[2] if len(sys.argv) > 2 else '127.0.0.1'
    print(f'serving {ROOT} at http://{bind}:{port}{PREFIX}/', flush=True)
    Server((bind, port), functools.partial(Handler, directory=ROOT)).serve_forever()
