"""Launch the packaged server with an isolated library and run browser playback tests."""
import os
from pathlib import Path
import subprocess
import tempfile
import threading

with tempfile.TemporaryDirectory() as tmp:
    base=Path(tmp)
    os.environ['FRAME_DATA']=str(base/'data')
    import media
    import review
    sample=base/'review.mp4'
    subprocess.run([media.FF,'-v','error','-f','lavfi','-i','testsrc2=size=640x360:rate=24',
                    '-frames:v','48','-c:v','libx264','-pix_fmt','yuv420p',str(sample)],check=True)
    with review.Server(('127.0.0.1',0),review.Handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            subprocess.run(['node','test_playback.cjs',str(server.server_port),str(sample)],check=True,timeout=120)
        finally:
            server.shutdown()
