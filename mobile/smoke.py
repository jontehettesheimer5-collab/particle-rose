"""Launch the actual compiled app in both device families, without credentials."""
import json
import pathlib
import subprocess
import time
import os

def sim(*args):
    return subprocess.check_output(['xcrun', 'simctl', *args], text=True, timeout=330)

devices = [d for group in json.loads(sim('list', 'devices', 'available', '--json'))['devices'].values() for d in group if d.get('isAvailable')]
pathlib.Path('screenshots').mkdir(exist_ok=True)
selected = [(family, next(d for d in devices if d['name'].startswith(family))) for family in ('iPhone', 'iPad')]
for family, device in selected:
    if device['state'] != 'Booted':
        sim('boot', device['udid'])
for family, device in selected:
    udid = device['udid']
    sim('bootstatus', udid, '-b')
    sim('ui', udid, 'appearance', 'dark')
    sim('install', udid, 'simulator-build/Build/Products/Release-iphonesimulator/Code32e4.app')
    os.environ['SIMCTL_CHILD_CI_LAYOUT_PREVIEW'] = '1'
    print(sim('launch', udid, 'xyz.code32e4.mobile'))
    time.sleep(3)
    sim('io', udid, 'screenshot', 'screenshots/' + family + '.png')
    sim('terminate', udid, 'xyz.code32e4.mobile')
    sim('shutdown', udid)
print('Launched and captured actual iPhone and iPad app screens.')
