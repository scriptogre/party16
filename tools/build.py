"""Bundle the offline HTML. No game installation or dependencies needed."""
from pathlib import Path
import json
import sys

src = Path(__file__).resolve().parents[1] / 'src'
html = (src/'page.html').read_text(encoding='utf-8')
script = (src/'patcher.js').read_text(encoding='utf-8')
files = json.loads((src/'changes.json').read_text(encoding='utf-8'))
assert len({f['name'] for f in files}) == len(files) == 14
assert '</script' not in script.lower() and '<' not in json.dumps(files)
html = html.replace('/* PATCHER */', script).replace('/* CHANGES */', json.dumps(files))
Path(sys.argv[1] if len(sys.argv) > 1 else 'Party16.html').write_bytes(html.encode())
