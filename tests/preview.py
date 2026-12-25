"""Exercise the progressive encoder with synthetic tones, without network access."""
import os
import runpy
import subprocess
import tempfile
import time
from pathlib import Path

root = Path(__file__).resolve().parents[1]
os.environ['PATH'] = str(root / 'node_modules/ffmpeg-static') + os.pathsep + os.environ['PATH']
Preview = runpy.run_path(str(root / 'scripts/sandbox-preview.py'))['Preview']
with tempfile.TemporaryDirectory() as tmp:
    os.chdir(tmp)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i',
                    'sine=duration=40', '-c:a', 'aac', '-movflags', '+faststart', 'tone.m4a'], check=True)
    preview = Preview()
    data = Path('tone.m4a').read_bytes()
    path = Path('tone.part')
    path.write_bytes(data[:len(data)//2])
    event = dict(tmpfilename=str(path), filename='tone.m4a',
                 info_dict=dict(ext='m4a', vcodec='none'))
    preview.feed(dict(event, status='downloading'))
    for _ in range(100):
        if Path('preview-0').exists():
            break
        time.sleep(.02)
    assert Path('preview-0').stat().st_size == 16384
    assert not Path('preview-done').exists()
    preview.feed(dict(event, status='finished'))
    assert Path('preview-done').exists()
    assert Path('preview-1').exists()
    print('First audio block published before the second half of the input arrived.')
