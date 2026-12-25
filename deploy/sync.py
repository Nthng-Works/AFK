"""Deploy validated AFK GitHub commits; preserve data and roll back failed releases."""
import fcntl
import os
from pathlib import Path
import subprocess
import sqlite3
import time

BASE = Path('/opt/nthng-afk')
REPO = BASE / 'repo'
REMOTE = 'https://github.com/Nthng-Works/AFK.git'

def run(*args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)

def git(*args):
    return run('git', '-C', str(REPO), *args, capture_output=True, text=True, env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'}).stdout.strip()

def compose(release, commit, *args):
    return run('docker', 'compose', '--project-name', 'nthng-afk', '--env-file', str(BASE / '.env'), '-f', str(release / 'compose.yaml'), *args, env={**os.environ, 'APP_COMMIT': commit})

def healthy(commit):
    for attempt in range(24):
        result = subprocess.run(['docker', 'exec', 'nthng-afk', 'node', '-e', "fetch('http://127.0.0.1:4175/healthz').then(r=>r.json()).then(j=>process.exit(j.commit===process.argv[1]?0:1)).catch(()=>process.exit(1))", commit], capture_output=True)
        if result.returncode == 0:
            return True
        time.sleep(2)
    return False

def main():
    BASE.mkdir(parents=True, exist_ok=True)
    with (BASE / 'deploy.lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if not REPO.exists():
            run('git', 'clone', '--no-checkout', REMOTE, str(REPO))
        git('fetch', '--prune', 'origin', 'main')
        commit = git('rev-parse', 'origin/main')
        if len(commit) != 40 or any(c not in '0123456789abcdef' for c in commit):
            raise RuntimeError('Invalid commit')
        marker = BASE / 'deployed-commit'
        previous = marker.read_text().strip() if marker.exists() else None
        if commit == previous and healthy(commit):
            print('Already deployed ' + commit)
            return
        release = BASE / 'releases' / commit
        release.mkdir(parents=True, exist_ok=True)
        archive = BASE / 'release.tar'
        run('git', '-C', str(REPO), 'archive', '--format=tar', '-o', str(archive), commit)
        run('tar', '--no-same-owner', '-xf', str(archive), '-C', str(release))
        env_link = release / '.env'
        if not env_link.exists():
            env_link.symlink_to(BASE / '.env')
        compose(release, commit, 'config', '--quiet')
        run('docker', 'build', '--tag', 'nthng-afk:' + commit, str(release))
        # Backups use SQLite online backup, not a copy of an active WAL database.
        if (BASE / 'data' / 'afk.sqlite').exists():
            (BASE / 'backups').mkdir(mode=0o700, exist_ok=True)
            target = BASE / 'backups' / (str(int(time.time())) + '.sqlite')
            with sqlite3.connect(str(BASE / 'data' / 'afk.sqlite')) as source, sqlite3.connect(str(target)) as destination:
                source.backup(destination)
            target.chmod(0o600)
        try:
            compose(release, commit, 'up', '-d', '--no-build')
            if not healthy(commit):
                raise RuntimeError('New AFK release failed health check')
        except Exception:
            if previous:
                compose(BASE / 'releases' / previous, previous, 'up', '-d', '--no-build')
                if not healthy(previous):
                    raise RuntimeError('AFK rollback also failed; operator intervention required')
            raise
        marker.write_text(commit + '\n')
        # Keep deployment database snapshots for 30 days. Off-host object lifecycle is configured at the bucket.
        for snapshot in (BASE / 'backups').glob('*.sqlite'):
            if snapshot.stat().st_mtime < time.time() - 30 * 86400:
                snapshot.unlink()
        print('Deployed ' + commit)

if __name__ == '__main__':
    main()
