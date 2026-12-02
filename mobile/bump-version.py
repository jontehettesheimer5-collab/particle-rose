"""Run before shipping each subsequent update: python3 mobile/bump-version.py."""
from pathlib import Path
path = Path(__file__).with_name('VERSION')
major, minor, patch = map(int, path.read_text().strip().split('.'))
version = f'{major}.{minor}.{patch + 1}'
path.write_text(version + '\n')
print(version)
