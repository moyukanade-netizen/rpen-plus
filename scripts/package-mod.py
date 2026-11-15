"""Portable .rpenmod builder: Python standard library only; no host required."""
from pathlib import Path
import argparse, hashlib, json, re, zipfile
ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', type=Path)
args = parser.parse_args()
source = ROOT / 'mod/rpen-plus'
manifest = json.loads((source/'mod.json').read_text(encoding='utf-8'))
files = ['mod.json', 'cover.png'] + sorted(p.relative_to(source).as_posix() for p in source.rglob('*.mjs')) + sorted(p.relative_to(source).as_posix() for p in (source/'assets').rglob('*') if p.is_file())
assert len(files) == len(set(files)) and len(files) <= 2048
assert not {'numeric-choice.mjs','compiled-easing.mjs','easing-table.mjs'} & set(files)
assert manifest['id'] == 'rpen-plus' and manifest['entry'] in files
for name in files:
    p = source/name
    assert not p.is_symlink() and p.stat().st_size <= 32*1024*1024
    if name.endswith('.mjs'):
        assert p.stat().st_size <= 4*1024*1024
        for dep in re.findall(r'''(?:from\s*|import\s*)['"](\.[^'"]+)['"]''', p.read_text(encoding='utf-8')):
            target = p.parent.joinpath(dep).resolve()
            assert target.is_relative_to(source.resolve()) and target.relative_to(source.resolve()).as_posix() in files, (name, dep)
assert sum((source/n).stat().st_size for n in files) <= 128*1024*1024
output = args.output or ROOT/'dist'/('RPEN++-'+manifest['version']+'.rpenmod')
output.parent.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED, allowZip64=False) as z:
    for name in files:
        info = zipfile.ZipInfo(name, (2026,1,1,0,0,0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o644 << 16
        z.writestr(info, (source/name).read_bytes())
with zipfile.ZipFile(output) as z:
    assert z.testzip() is None and z.namelist() == files
    for name in files: assert z.read(name) == (source/name).read_bytes(), name
print(json.dumps({'version':manifest['version'],'files':len(files),'zipReadback':'all bytes equal','sha256':hashlib.sha256(output.read_bytes()).hexdigest()},ensure_ascii=True))
