#!/usr/bin/env python3
"""Tests the site by using it in a real, hidden copy of Chrome.

    python3 tests/run.py          test the files in this folder
    python3 tests/run.py _site    test the compiled copy (GitHub does this before publishing)

Needs only Python and Chrome. The tests are in tests.js. Exits with an error if any of them fail.

Nothing here can reach the live database or send an email:
  1. The Firebase and EmailJS libraries are never loaded. fakes.js takes their place.
  2. Chrome is started unable to find any website except the one that serves React.
"""
import http.server
import json
import mimetypes
import os
import queue
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from urllib.parse import unquote, urlsplit

TESTS = Path(__file__).resolve().parent
SITE = (Path(sys.argv[1]) if len(sys.argv) > 1 else TESTS.parent).resolve()
CDN = 'cdnjs.cloudflare.com'  # React, and Babel when testing the uncompiled files
TIMEOUT = 180  # seconds without any news from Chrome
ON_GITHUB = os.environ.get('GITHUB_ACTIONS') == 'true'
CHROMES = [os.environ.get('CHROME'), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
           'google-chrome', 'google-chrome-stable', 'chromium']

SCRIPT = re.compile(r'<script[^>]*\ssrc="(https?:[^"]+)"[^>]*></script>')
REPLACED = ('firebase-app-check', 'firebase-app-compat', 'firebase-firestore', 'firebase-auth', '@emailjs/browser')


def app_page():
    """index.html with fakes.js in place of Firebase and EmailJS."""
    html = (SITE / 'index.html').read_text('utf-8')
    replaced = []

    def swap(match):
        url = match[1]
        if urlsplit(url).hostname == CDN:
            return match[0]
        name = next((r for r in REPLACED if r in url), None)
        if not name:
            sys.exit(f'index.html loads {url}, which the tests do not know. Add it to tests/run.py, with a fake if it can save or send anything.')
        replaced.append(name)
        return '' if len(replaced) > 1 else '<script src="/tests/fakes.js"></script>'

    html = SCRIPT.sub(swap, html)
    if sorted(replaced) != sorted(REPLACED):
        sys.exit(f'index.html no longer loads Firebase and EmailJS the way tests/run.py expects. Found: {replaced}')
    return html.encode()


def make_handler(page, news):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            path = unquote(urlsplit(self.path).path)
            if path == '/app':
                return self.reply(page, 'text/html; charset=utf-8')
            folder, name = (TESTS, path[7:]) if path.startswith('/tests/') else (SITE, path[1:])
            file = (folder / name).resolve()
            if folder not in file.parents or not file.is_file():
                return self.send_error(404)
            kind = mimetypes.guess_type(file.name)[0] or 'application/octet-stream'
            self.reply(file.read_bytes(), kind + ('; charset=utf-8' if kind.startswith('text/') else ''))

        def do_POST(self):
            news.put(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
            self.reply(b'', 'text/plain')

        def reply(self, body, kind):
            self.send_response(200)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass
    return Handler


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128  # the usual 5 is too few for a page's files all at once, and Chrome gets refused


def show(result):
    print(('PASS  ' if result['ok'] else 'FAIL  ') + result['name'], flush=True)
    if not result['ok']:
        print('      ' + result['error'].replace('\n', '\n      '), flush=True)
        if ON_GITHUB:
            print(f"::error title=Not published::{result['name']}: {result['error'].splitlines()[0]}", flush=True)


def main():
    page = app_page()
    chrome = next((found for c in CHROMES if c and (found := shutil.which(c))), None)
    if not chrome:
        sys.exit('Chrome was not found. Set CHROME to where it is.')
    news = queue.Queue()
    server = Server(('127.0.0.1', 0), make_handler(page, news))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    profile = tempfile.mkdtemp(prefix='swim-tests-')
    # GitHub's computers run on UTC, which hides mistakes with dates, so use the pool's timezone.
    browser = subprocess.Popen([
        chrome, '--headless=new', f'--user-data-dir={profile}', '--no-first-run', '--no-default-browser-check',
        '--disable-background-networking', '--disable-gpu', '--window-size=1280,1000', '--no-proxy-server',
        f'--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE {CDN}',
        *(['--no-sandbox'] if ON_GITHUB else []),
        f'http://127.0.0.1:{server.server_port}/tests/index.html'
    ], env={**os.environ, 'TZ': 'America/New_York'}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    results = []
    try:
        while True:
            item = news.get(timeout=TIMEOUT)
            if item.get('done'):
                break
            results.append(item)
            show(item)
    except queue.Empty:
        results.append({'ok': False, 'name': 'Finishing the tests', 'error': f'Chrome said nothing for {TIMEOUT} seconds.'})
        show(results[-1])
    finally:
        browser.terminate()
        try:
            browser.wait(10)
        except subprocess.TimeoutExpired:
            browser.kill()
            browser.wait()
        server.shutdown()
        shutil.rmtree(profile, ignore_errors=True)
    failed = sum(not r['ok'] for r in results)
    print(f'\n{len(results) - failed} passed, {failed} failed ({SITE.name})')
    sys.exit(1 if failed or not results else 0)


main()
