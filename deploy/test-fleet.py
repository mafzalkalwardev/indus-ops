"""Boot the actual hub and bots on ephemeral loopback ports with fresh state."""
import argparse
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


def soak(ports, home, seconds):
    """Sample the held fleet without introducing business traffic."""
    pids = ','.join(str(proc.pid) for proc, _ in ports.values())

    def measure():
        result = subprocess.check_output(['ps', '-o', 'rss=,cputimes=', '-p', pids], text=True)
        rows = [tuple(map(int, line.split())) for line in result.splitlines()]
        assert len(rows) == len(ports)
        return sum(rss for rss, _ in rows), sum(cpu for _, cpu in rows)

    def state_size():
        return sum(file.stat().st_size for file in home.rglob('*') if file.is_file())

    disk_start = state_size()
    peak_rss, cpu_start = measure()
    requests = 0
    start = time.monotonic()
    while time.monotonic() - start < seconds:
        for unit, (proc, url) in ports.items():
            assert proc.poll() is None, f'{unit} stopped during soak'
            expected = unit if unit == 'indus-ops' else unit[6:-4]
            with http.open(url + '/healthz', timeout=2) as response:
                result = json.load(response)
            assert result['ok'] is True and result['service'] == expected, unit
            requests += 1
        rss, _ = measure()
        peak_rss = max(peak_rss, rss)
        time.sleep(1)
    _, cpu_end = measure()
    print('Held-fleet soak:', json.dumps({'seconds': round(time.monotonic() - start, 2),
          'health_requests': requests, 'peak_total_rss_kib': peak_rss,
          'cpu_seconds': cpu_end - cpu_start, 'state_growth_bytes': state_size() - disk_start}))


def check(root, home, browser=False, soak_seconds=0):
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
        if browser:
            subprocess.run(['node', 'scripts/check-fleet-dashboards.mjs', ports['indus-ops'][1],
                            *[unit[6:-4] for unit in units[1:]]], cwd=root, check=True, timeout=180)
        if soak_seconds:
            soak(ports, home, soak_seconds)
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
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('--browser', action='store_true')
    parser.add_argument('--soak-seconds', type=int, default=0)
    args = parser.parse_args()
    if not 0 <= args.soak_seconds <= 300:
        parser.error('--soak-seconds must be between 0 and 300')
    with tempfile.TemporaryDirectory() as directory:
        check(args.root.resolve(), Path(directory), browser=args.browser, soak_seconds=args.soak_seconds)
