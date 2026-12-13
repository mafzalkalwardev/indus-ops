"""Run the real hub and all 19 bots as an isolated staging fleet.

Staging only: loopback ports, a fresh synthetic DATA root, held jobs, mock
inference and random secrets. Nothing here reads production credentials or
starts a schedule, so a bot cannot send mail, publish or call out.

Usage: python3 deploy/staging-fleet.py ROOT STATE_DIR [BASE_PORT]

Writes STATE_DIR/fleet.json (ports and hub URL) once all 20 services answer
/healthz with their own identity and the hub has registered all 19 bots,
then stays up until SIGTERM or SIGINT and stops every child it started.
"""
import json
import os
from pathlib import Path
import secrets
import signal
import sqlite3
import subprocess
import sys
import time
from urllib.request import build_opener, ProxyHandler

http = build_opener(ProxyHandler({}))


def units_of(root):
    folders = json.loads((root / 'package.json').read_text())['workspaces']
    units = ['indus-ops', 'indus-scheduler-bot'] + sorted(
        f for f in folders if f.endswith('-bot') and f != 'indus-scheduler-bot')
    assert len(set(units)) == len(units) == 20, units
    return units


def wait_healthy(unit, proc, url):
    expected = unit if unit == 'indus-ops' else unit[6:-4]
    deadline = time.monotonic() + 180  # Slow or emulated hosts start Node much later.
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f'{unit} exited {proc.returncode}')
        try:
            with http.open(url + '/healthz', timeout=1) as response:
                body = json.load(response)
            if body.get('ok') is True and body.get('service') == expected:
                return
        except OSError:
            pass
        time.sleep(.1)
    raise RuntimeError(f'{unit} health timeout')


def main():
    root = Path(sys.argv[1]).resolve()
    state = Path(sys.argv[2]).resolve()
    base = int(sys.argv[3]) if len(sys.argv) > 3 else 42731
    state.mkdir(parents=True, exist_ok=True)
    units = units_of(root)
    env = dict(PATH=os.environ['PATH'], HOME=str(state), HOST='127.0.0.1',
               INDUS_SHARED_DIR=str(state / 'shared'), INDUS_HOLD_JOBS='1',
               INDUS_LLM_PROVIDER='mock', COOKIE_SECURE='0',
               INDUS_BOT_TOKEN=secrets.token_hex(32),
               INDUS_SSO_SECRET=secrets.token_hex(32),
               WEBHOOK_SECRET=secrets.token_hex(32))
    processes = []
    ports = {}

    def cleanup():
        for proc in reversed(processes):
            if proc.poll() is None:
                proc.terminate()
        for proc in processes:
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()

    def stop(*_):
        cleanup()
        sys.exit(0)

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    try:
        for i, unit in enumerate(units):
            port = base + i
            url = f'http://127.0.0.1:{port}'
            log = (state / f'{unit}.log').open('ab')
            proc = subprocess.Popen(['node', '--import', 'tsx', 'src/index.ts'],
                cwd=root / unit, stdout=log, stderr=log,
                env=dict(env, PORT=str(port), DATA_DIR=str(state / unit)))
            processes.append(proc)
            ports[unit] = url
            if i < 2:
                wait_healthy(unit, proc, url)
                env[['HUB_URL', 'SCHEDULER_URL'][i]] = url
        for unit, proc in zip(units, processes):
            wait_healthy(unit, proc, ports[unit])
        with sqlite3.connect(state / 'indus-ops' / 'hub.sqlite') as db:
            for _ in range(100):
                registered = dict(db.execute('SELECT id, base_url FROM registry'))
                if len(registered) == 19:
                    break
                time.sleep(.1)
        expected = {u[6:-4]: ports[u] for u in units[1:]}
        if registered != expected:
            raise RuntimeError(f'registry mismatch: {sorted(registered)}')
        (state / 'fleet.json').write_text(json.dumps(
            {'hub': ports['indus-ops'], 'ports': ports, 'pids': [p.pid for p in processes]}, indent=2))
        print('staging fleet ready:', ports['indus-ops'], flush=True)
        while True:
            for unit, proc in zip(units, processes):
                if proc.poll() is not None:
                    print(f'{unit} exited {proc.returncode}', flush=True)
            time.sleep(2)
    except BaseException:
        # A failed start must exit non-zero with its reason, after stopping every child.
        if not isinstance(sys.exc_info()[1], SystemExit):
            cleanup()
        raise


if __name__ == '__main__':
    main()
