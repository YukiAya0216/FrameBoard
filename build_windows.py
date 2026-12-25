"""Build the x64 ZIP from an explicit application file list and hash-locked upstream files."""
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import time
import urllib.request
import zipfile

BASE = Path(__file__).resolve().parent
APP = ['Start.cmd', 'launch.py', 'review.py', 'dispatch.py', 'feedback.py', 'media.py', 'platform_support.py',
       'web/board.js', 'web/workspace.js', 'extension/appearance.js', 'extension/appearance.css', 'web/style.css', 'web/index.html', 'web/logo.svg',
       'README.md', 'NOTICE.md', 'deps.lock']
OUTPUT = BASE/'dist'


def checksum(path):
    with path.open('rb') as f:
        h = hashlib.sha256()
        for part in iter(lambda: f.read(1024*1024), b''):
            h.update(part)
        return h.hexdigest()


def fetch(url, expected, cache):
    target = cache/url.split('/')[-1]
    if target.exists() and checksum(target) == expected:
        return target
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=120) as src, target.open('wb') as dst:
                shutil.copyfileobj(src, dst)
            if checksum(target) != expected:
                raise ValueError('Checksum mismatch for '+target.name)
            return target
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2)


def build():
    cache = BASE/'.cache'
    cache.mkdir(exist_ok=True)
    OUTPUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUTPUT) as tmp:
        root = Path(tmp)/'FrameBoard'
        runtime = root/'runtime'
        runtime.mkdir(parents=True)
        for url, expected in json.loads((BASE/'deps.lock').read_text(encoding='utf-8')):
            package = fetch(url, expected, cache)
            with zipfile.ZipFile(package) as z:
                if any('.data/' in name for name in z.namelist()):
                    raise ValueError('Wheel requires installation: '+package.name)
                z.extractall(runtime)
        (runtime/'python313._pth').write_bytes(b'python313.zip\r\n.\r\n..\r\n')
        for item in APP:
            path = root/item
            path.parent.mkdir(exist_ok=True)
            shutil.copyfile(BASE/item, path)
        (root/'Start.cmd').write_bytes((root/'Start.cmd').read_bytes().replace(b'\r\n',b'\n').replace(b'\n',b'\r\n'))
        archive = OUTPUT/'FrameBoard-Windows-x64.zip'
        with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED, compresslevel=5) as z:
            for path in sorted(root.rglob('*')):
                if path.is_file():
                    z.write(path, path.relative_to(tmp).as_posix())
        digest = checksum(archive)+'  '+archive.name+'\n'
        archive.with_suffix('.zip.sha256').write_bytes(digest.encode('ascii'))
        print(digest)


if __name__ == '__main__':
    build()
