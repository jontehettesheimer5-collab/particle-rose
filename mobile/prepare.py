"""Prepare the original app icon, and read the single release version source."""
import json
import pathlib
import re
import shutil
import subprocess

root = pathlib.Path(__file__).parent
version = (root / 'VERSION').read_text().strip()
assert re.fullmatch(r'\d+\.\d+\.\d+', version), 'VERSION must contain major.minor.patch'
assets = root / 'Sources' / 'Assets.xcassets'
icon = assets / 'AppIcon.appiconset'
brand = assets / 'BrandMark.imageset'
icon.mkdir(parents=True, exist_ok=True)
brand.mkdir(parents=True, exist_ok=True)
subprocess.run(['sips', '-s', 'format', 'png', str(root / 'BrandIcon.jpg'), '--out', str(icon / 'AppIcon.png')], check=True)
shutil.copyfile(root / 'BrandIcon.jpg', brand / 'BrandIcon.jpg')
info = {'author': 'xcode', 'version': 1}
(assets / 'Contents.json').write_text(json.dumps({'info': info}))
(icon / 'Contents.json').write_text(json.dumps({'info': info, 'images': [{'filename': 'AppIcon.png', 'idiom': 'universal', 'platform': 'ios', 'size': '1024x1024'}]}))
(brand / 'Contents.json').write_text(json.dumps({'info': info, 'images': [{'filename': 'BrandIcon.jpg', 'idiom': 'universal'}]}))
print('Preparing 32e4 code ' + version)
