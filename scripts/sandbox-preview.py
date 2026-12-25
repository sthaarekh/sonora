"""Publish incremental listening audio from the existing job's input.
A preview failure must never interrupt the normal library export.
"""
import subprocess
from pathlib import Path
from threading import Thread

class Preview:
    def __init__(self):
        self.offset = 0
        self.process = None
        self.disabled = False

    def publish(self):
        with self.process.stdout as source:
            index = 0
            while True:
                # Deliver a short initial buffer and ramp up to fewer transfers.
                size = (16384, 65536, 131072)
                block = source.read(size[index] if index < len(size) else 524288)
                if not block:
                    break
                tmp = Path('preview.tmp')
                tmp.write_bytes(block)
                tmp.replace('preview-%d' % index)
                index += 1

    def feed(self, event):
        if self.disabled:
            return
        done = event['status'] == 'finished'
        info = event.get('info_dict', {})
        if info.get('vcodec') != 'none' or info.get('ext') not in ('webm', 'm4a'):
            return
        try:
            path = Path(event['filename'] if done else event['tmpfilename'])
            if not path.is_file():
                return
            if self.process is None:
                self.process = subprocess.Popen([
                    'ffmpeg', '-loglevel', 'error', '-nostdin',
                    '-protocol_whitelist', 'pipe', '-format_whitelist', 'mov,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm',
                    '-probesize', '65536', '-analyzeduration', '200000',
                    '-i', 'pipe:0',
                    '-map', '0:a:0', '-vn', '-map_metadata', '-1',
                    '-c:a', 'libmp3lame', '-b:a', '192k', '-write_xing', '0',
                    '-id3v2_version', '0', '-f', 'mp3', 'pipe:1',
                ], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
                self.writer = Thread(target=self.publish, daemon=True)
                self.writer.start()
            with path.open('rb') as data:
                data.seek(self.offset)
                while block := data.read(65536):
                    self.process.stdin.write(block)
                    self.offset += len(block)
            if done:
                self.process.stdin.close()
                self.writer.join()
                if self.process.wait() == 0 and self.offset:
                    Path('preview-done').write_text('ok')
                self.disabled = True
        except (OSError, KeyError, ValueError):
            self.disabled = True
            if self.process is not None:
                self.process.kill()
                self.process.wait()
