"""Download a single public, non-live item to an isolated job directory."""
from pathlib import Path
import argparse
import json
import re
import shutil
import yt_dlp

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('video_id')
parser.add_argument('--folder', type=Path, default=root / '.data' / 'downloads')
parser.add_argument('--format', choices=['mp3', 'mp4'], default='mp4')
args = parser.parse_args()
if args.video_id == '-':
    args.video_id = input().strip()
if not re.fullmatch(r'[a-zA-Z0-9_-]{11}', args.video_id):
    parser.error('Expected a YouTube video ID')
folder = args.folder
folder.mkdir(mode=0o700, parents=True, exist_ok=True)
limit = 512 * 1024 * 1024


def check(info, *, incomplete=False):
    if info.get('is_live') or info.get('live_status') in ('is_upcoming', 'post_live'):
        return 'Live video unavailable'
    if info.get('has_drm') or info.get('availability') in ('private', 'premium_only', 'subscriber_only', 'needs_auth'):
        return 'Restricted video'
    if (info.get('duration') or 0) > 14400:
        return 'Over four hours'


def progress(event):
    if event['status'] != 'downloading':
        return
    total = sum(p.stat().st_size for p in folder.glob(args.video_id + '.*') if p.is_file())
    if total > limit:
        raise ValueError('Download too large')


options = {
    'noplaylist': True,
    'js_runtimes': {'node': {}},
    'outtmpl': str(folder / (args.video_id + '.%(ext)s')),
    'format': ('ba[ext=m4a]/ba/b' if args.format == 'mp3' else
               'bv[ext=mp4][vcodec^=avc1]+ba[ext=m4a]/b[ext=mp4]/bv[ext=mp4]+ba[ext=m4a]'),
    'merge_output_format': 'mp4',
    'ffmpeg_location': shutil.which('ffmpeg') or str(root / 'node_modules/ffmpeg-static/ffmpeg'),
    'overwrites': False,
    'max_filesize': limit,
    'match_filter': check,
    'progress_hooks': [progress],
    'quiet': True,
    'noprogress': True,
    'socket_timeout': 25,
    'retries': 1,
}
if (root / "preview-enabled").exists() and args.format == "mp3":
    import runpy
    preview = runpy.run_path(str(root / 'scripts/sandbox-preview.py'))['Preview']()
    options['progress_hooks'].append(preview.feed)

with yt_dlp.YoutubeDL(options) as client:
    result = client.extract_info('https://www.youtube.com/watch?v=' + args.video_id, download=True)
    if not result or check(result):
        raise SystemExit('Unavailable video')
    ext = result['ext']
    if ext not in ('m4a', 'mp4', 'webm', 'ogg', 'opus', 'mp3'):
        raise SystemExit('Unsupported media')
    path = folder / (args.video_id + '.' + ext)
    if not path.is_file() or not 0 < path.stat().st_size <= limit:
        raise SystemExit('Download unavailable or too large')
    (folder / 'metadata.json').write_text(json.dumps({
        'ext': ext, 'title': result.get('track') or result.get('title'),
        'artist': result.get('artist') or result.get('uploader'),
        'album': result.get('album'), 'date': result.get('release_year'),
    }))
