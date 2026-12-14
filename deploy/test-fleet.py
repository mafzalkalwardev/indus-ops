"""Boot the actual hub and bots on ephemeral loopback ports with fresh state."""
import json
import os
from pathlib import Path
import secrets
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from urllib.request import build_opener, ProxyHandler

http = build_opener(ProxyHandler({}))


def check(root, home):
    folders = json.loads((root / 'package.json').read_text())['workspaces']
    units = ['indus-ops', 'indus-scheduler-bot'] + sorted(
        f for f in folders if f.endswith('-bot') and f != 'indus-scheduler-bot')
    assert len(set(units)) == len(units) == 20
    processes = []
    ports = {}
    env = dict(PATH=os.environ['PATH'], HOME=str(home), HOST='127.0.0.1',
               INDUS_SHARED_DIR=str(home / 'shared'), INDUS_HOLD_JOBS='1',
               INDUS_LLM_PROVIDER='mock', INDUS_BOT_TOKEN=secrets.token_hex(32),
               INDUS_SSO_SECRET=secrets.token_hex(32), WEBHOOK_SECRET=secrets.token_hex(32))

    def ready(unit):
        proc, url = ports[unit]
        expected = unit if unit == 'indus-ops' else unit[6:-4]
        for _ in range(300):
            if proc.poll() is not None:
                raise RuntimeError(f'{unit} exited {proc.returncode}')
            try:
                with http.open(url + '/healthz', timeout=1) as response:
                    result = json.load(response)
                assert result['ok'] is True and result['service'] == expected, unit
                return
            except OSError:
                time.sleep(.1)
        raise RuntimeError(f'{unit} health timeout')

    try:
        for i, unit in enumerate(units):
            with socket.socket() as sock:
                sock.bind(('127.0.0.1', 0))
                port = sock.getsockname()[1]
            url = f'http://127.0.0.1:{port}'
            with (home / (unit + '.log')).open('wb') as log:
                proc = subprocess.Popen(['node', '--import', 'tsx', 'src/index.ts'],
                    cwd=root / unit, stdout=log, stderr=log,
                    env=dict(env, PORT=str(port), DATA_DIR=str(home / unit)))
            processes.append(proc)
            ports[unit] = proc, url
            if i < 2:
                ready(unit)
                env[['HUB_URL', 'SCHEDULER_URL'][i]] = url
            elif i % 4 == 1:
                ready(unit)
        for unit in units:
            ready(unit)
            subprocess.run([sys.executable, str(Path(__file__).with_name('check-health.py')),
                            unit, str(ports[unit][1].rsplit(':', 1)[1])], check=True)
            print(unit, 'healthy')
        wrong_service_port = ports['indus-scheduler-bot'][1].rsplit(':', 1)[1]
        wrong_service = subprocess.run([sys.executable, str(Path(__file__).with_name('check-health.py')),
                                        'indus-ops', wrong_service_port], check=False)
        assert wrong_service.returncode == 1, 'Wrong service passed the release health probe'
        with sqlite3.connect(home / 'indus-ops/hub.sqlite') as db:
            for _ in range(50):
                registered = dict(db.execute('SELECT id,base_url FROM registry'))
                if len(registered) == 19:
                    break
                time.sleep(.1)
            assert registered == {u[6:-4]: ports[u][1] for u in units[1:]}, list(registered)
            print('19 verified hub registrations')
    finally:
        for proc in reversed(processes):
            proc.terminate()
        for proc in processes:
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as directory:
        check(Path(sys.argv[1]).resolve(), Path(directory))
