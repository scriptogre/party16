"""Generate source-relative instructions from two local games folders. Requires bsdiff."""
import base64
import bz2
import gzip
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import zlib


def expand(data):
    return data[:8] + zlib.decompress(data[8:]) if data.startswith(b'CWS') else data


def make_recipe(old, new):
    # Use bsdiff only to align the streams. Convert inserts to differences too.
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        (root/'old').write_bytes(old)
        (root/'new').write_bytes(new)
        subprocess.run(['bsdiff', 'old', 'new', 'delta'], cwd=root, check=True)
        delta = (root/'delta').read_bytes()
    assert delta[:8] == b'BSDIFF40'
    size = int.from_bytes(delta[8:16], 'little')
    control = bz2.decompress(delta[32:32+size])
    recipe = []
    source = target = 0
    for copied, inserted, jump in struct.iter_unpack('<QQQ', control):
        for start, count in [(source, copied), (target + copied, inserted)]:
            if not count:
                continue
            start = max(0, min(start, len(old) - count))
            before, after = old[start:start+count], new[target:target+count]
            assert len(before) == len(after) == count
            step = [start, count]
            if before != after:
                changes = bytes((b-a) % 256 for a, b in zip(before, after))
                skip = count - len(changes.lstrip(b'\0'))
                step.extend([skip, base64.b64encode(changes[skip:].rstrip(b'\0')).decode()])
            recipe.append(step)
            target += count
        source += copied + (jump if jump < 2**63 else 2**63 - jump)
    assert target == len(new)
    return recipe


def get_names():
    for game, layouts in [('MicGame', 'background gameplay lobby postgame'),
                          ('YouRuinedIt', 'lobby postgame round scoreboard winner writing')]:
        yield f'{game}/{game}.swf'
        yield f'{game}/settings.json'
        for layout in layouts.split():
            yield f'{game}/swf/{game.lower()}_{layout}.swf'


def build_changes(originals, patched):
    changes = []
    for name in get_names():
        original = (originals/name).read_bytes()
        output = expand((patched/name).read_bytes())
        instructions = make_recipe(expand(original), output)
        packed = gzip.compress(json.dumps(instructions, separators=(',', ':')).encode(), mtime=0)
        changes.append(dict(name=name, before=hashlib.sha256(original).hexdigest(),
                            after=hashlib.sha256(output).hexdigest(), size=len(output),
                            steps=base64.b64encode(packed).decode()))
    print(json.dumps(changes, indent=2))


if __name__ == '__main__':
    build_changes(Path(sys.argv[1]), Path(sys.argv[2]))
