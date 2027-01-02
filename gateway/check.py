"""Verify the isolated digiRunner UI and the public snapshot independently."""
import http.client
import json
from pathlib import Path
import time
import urllib.request
from urllib.parse import urljoin, urlsplit

BASE = 'http://localhost:31080'
LOGIN = '/dgrv4/login'


def check_ui(path):
    # Only follow local application redirects. Never print page contents or cookies.
    for _ in range(4):
        conn = http.client.HTTPConnection('127.0.0.1', 31080, timeout=5)
        try:
            conn.request('GET', path, headers={'Host': 'localhost:31080', 'Accept': 'text/html'})
            response = conn.getresponse()
            status = response.status
            if status in (301, 302, 303, 307, 308):
                target = urlsplit(urljoin(BASE + path, response.getheader('Location', '')))
                if target.scheme != 'http' or target.hostname not in ('localhost', '127.0.0.1') or target.port not in (18080, 31080):
                    return False, 'non-local redirect'
                path = target.path
                continue
            body = response.read(512 * 1024).lower()
            html = b'<html' in body and b'<script' in body and (b'digirunner' in body or b'dgrv4' in body or b'<app-root' in body)
            return status == 200 and html, f'HTTP {status}, app shell={html}'
        finally:
            conn.close()
    return False, 'too many redirects'


def main():
    for attempt in range(48):
        checks = {}
        ready = False
        for path in (LOGIN, '/dgrv4/index.html', '/dgrv4/'):
            try:
                ready, checks[path] = check_ui(path)
            except (OSError, http.client.HTTPException) as exc:
                checks[path] = type(exc).__name__
                break
            if ready:
                print('digiRunner UI verified', path, checks[path], flush=True)
                break
        if ready:
            break
        if attempt % 5 == 0:
            print('Waiting for digiRunner', checks, flush=True)
        time.sleep(5)
    else:
        raise RuntimeError('digiRunner UI unavailable')
    spec = json.loads(Path(__file__).with_name('openapi.json').read_text())
    url = spec['servers'][0]['url'] + '/snapshot.json'
    assert url == 'https://chessmanbry.github.io/cb-radar-2.0/snapshot.json'
    with urllib.request.urlopen(url, timeout=40) as response:
        data = json.load(response)
    assert len(data['stocks']) > 1000
    assert data['calendar'] and data['day'] and 'events' in data
    print('Direct upstream snapshot verified:', data['day'], len(data['stocks']))


if __name__ == '__main__':
    main()
