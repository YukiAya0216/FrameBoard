"""Package only the browser extension source files and validate its permissions."""
from pathlib import Path
import base64
import hashlib
import json
import os
import re
import zipfile

ROOT = Path(__file__).resolve().parent
FILES = ('manifest.json','appearance.js','appearance.css','worker.js','panel.html','panel.css','panel.js','sound.js','updates.js','composer.js','icon.png','使用说明.md')

def build():
    manifest = json.loads((ROOT/'extension/manifest.json').read_text(encoding='utf-8'))
    assert sorted(manifest['permissions']) == ['activeTab','scripting','sidePanel']
    assert not any(manifest.get(k) for k in ('content_scripts','host_permissions','externally_connectable'))
    assert manifest['optional_host_permissions']==['http://127.0.0.1/*']
    version=manifest['version']
    release=manifest['version_name']
    assert re.fullmatch(re.escape(version)+r'(?:-preview\.\d+)?',release)
    assert f'<key>CFBundleShortVersionString</key><string>{version}</string>' in (ROOT/'mac/build.sh').read_text()
    if os.getenv('GITHUB_REF_TYPE')=='tag':
        assert os.environ['GITHUB_REF_NAME']=='v'+release
    public_key = base64.b64decode(manifest['key'])
    extension_id = ''.join(chr(97+int(c,16)) for c in hashlib.sha256(public_key).hexdigest()[:32])
    assert 'chrome-extension://'+extension_id in (ROOT/'review.py').read_text(encoding='utf-8')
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
