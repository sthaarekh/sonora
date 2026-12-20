"""Run manually on the backend for a single permitted public video."""
from pathlib import Path
import argparse
import re
import shutil
import yt_dlp

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('video_id')
args = parser.parse_args()
if not re.fullmatch(r'[a-zA-Z0-9_-]{11}', args.video_id):
    parser.error('Expected a YouTube video ID')
folder = root / '.data' / 'downloads'
folder.mkdir(mode=0o700, parents=True, exist_ok=True)
options = {
    'noplaylist': True,
    'outtmpl': str(folder / '%(id)s.%(ext)s'),
    'format': 'bv[ext=mp4][vcodec^=avc1]+ba[ext=m4a]/b[ext=mp4]/b',
    'merge_output_format': 'mp4',
    'ffmpeg_location': shutil.which('ffmpeg') or str(root / 'node_modules/ffmpeg-static/ffmpeg'),
    'overwrites': False,
    'max_filesize': 536870912,
    'noprogress': True,
    'retries': 1,
}
with yt_dlp.YoutubeDL(options) as client:
    result = client.download(['https://www.youtube.com/watch?v=' + args.video_id])
    raise SystemExit(result)
