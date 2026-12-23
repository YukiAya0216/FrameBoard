"""Package only the browser extension source files and validate its permissions."""
from pathlib import Path
import hashlib
import json
import zipfile

ROOT = Path(__file__).resolve().parent
FILES = ('manifest.json','worker.js','panel.html','panel.css','panel.js','composer.js','icon.png','使用说明.md')

def build():
    manifest = json.loads((ROOT/'extension/manifest.json').read_text(encoding='utf-8'))
    assert sorted(manifest['permissions']) == ['activeTab','scripting','sidePanel']
    assert not any(manifest.get(k) for k in ('content_scripts','host_permissions','externally_connectable'))
    archive = ROOT/'dist/FrameBoard-ChatGPT-Chrome.zip'
    archive.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as z:
        for name in FILES:
            z.write(ROOT/'extension'/name,'FrameBoard-ChatGPT/'+name)
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()+'  '+archive.name+'\n'
    archive.with_suffix('.zip.sha256').write_bytes(digest.encode('ascii'))
    print(digest)

if __name__=='__main__':
    build()
