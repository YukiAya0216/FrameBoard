"""Populate the Swift app with a portable runtime and the same application files as Windows."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import zipfile
from build_windows import APP, BASE, fetch


def populate(resources):
    cache=BASE/'.cache'
    cache.mkdir(exist_ok=True)
    site=resources/'python/lib/python3.13/site-packages'
    for url, expected in json.loads((BASE/'mac/deps.lock').read_text(encoding='utf-8')):
        package=fetch(url,expected,cache)
        if package.name.endswith('.tar.gz'):
            subprocess.run(['tar','-xzf',str(package),'-C',str(resources)],check=True)
        else:
            with zipfile.ZipFile(package) as z:
                z.extractall(site)
    for ff in (site/'imageio_ffmpeg/binaries').glob('ffmpeg-*'):
        ff.chmod(0o755)
    board=resources/'Board'
    (board/'web').mkdir(parents=True)
    (board/'extension').mkdir()
    for item in APP:
        if item not in ('Start.cmd','launch.py','deps.lock'):
            shutil.copyfile(BASE/item, board/item)
    for item in ['deps.lock','reminders.py']:
        shutil.copyfile(BASE/'mac'/item, board/item)


if __name__=='__main__':
    populate(Path(sys.argv[1]))
