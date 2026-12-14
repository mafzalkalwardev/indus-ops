#!/usr/bin/env python3
"""Run isolated INDUS acceptance for an exact commit and retain the evidence."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import time


INPUTS = {
    'Finalization Order 001': '2b09deee2bf9f686fcf6aee2f2010b40eaf5c0a1',
    'PR 22': '7e3e8a7748075e467ad3658bb0c897256358fe29',
    'PR 23': '4ed3fbff7aed152fbe082cbdf21176d500000c68',
    'PR 24': '18749fbe0c96c478721e513a4779964ff8e86b7c',
    'PR 25': 'ea7063044fcae88f7d7bad90d53173eb33404fe2',
    'PR 26': '56aecaddb9790b3a9c664f4f9c7bb3a692b8b491',
}

PRODUCTION_GATES = {
    'production_source': 'Recover and reconcile RC6 and the installed Fleet and Kokoro source.',
    'later_orders': 'Verify the exact Fleet conversations and real voice/LLM handoffs.',
    'fleet_conversations': 'Verify durable coordination, speech consent and emergency interruption.',
    'native_arm64': 'Verify native Ubuntu ARM64, all systemd units, service identities, disk and RAM.',
    'privileged_placement': 'Run the ownership and mount checks on an authorized disposable host with sudo.',
    'real_models': 'Run approved ASR, TTS and LLM benchmarks with an asset and license manifest.',
    'production_data_copy': 'Rehearse migrations and rollback with a private database copy and matching keys.',
    'offsite_restore': 'Verify a fresh owner-controlled offsite backup and isolated restore.',
    'production_http': 'Verify the production-facing HTTP layer in an isolated equivalent.',
    'load_and_accessibility': 'Complete bounded target-host soak and manual browser acceptance.',
    'owner_approval': 'Obtain separate authorization for the specific production cutover.',
}


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sha', help='Full checked-out commit SHA')
    parser.add_argument('output', type=Path, help='New evidence directory outside the checkout')
    args = parser.parse_args()
    if os.geteuid() == 0:
        parser.error('Run as an unprivileged user.')

    env = {name: os.environ[name] for name in
           ('PATH', 'HOME', 'LANG', 'LC_ALL', 'CHROMIUM', 'npm_config_cache',
            'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE')
           if name in os.environ}
    env.update(CI='1', NO_COLOR='1', INDUS_HOLD_JOBS='1', PYTHONDONTWRITEBYTECODE='1')

    def git(*argv):
        return subprocess.check_output(['git', *argv], env=env, text=True).strip()

    root = Path(git('rev-parse', '--show-toplevel')).resolve()
    os.chdir(root)
    if not re.fullmatch(r'[0-9a-f]{40}', args.sha) or git('rev-parse', 'HEAD') != args.sha:
        parser.error('Pass the full SHA of the checked-out commit.')
    if git('status', '--porcelain=v1', '--untracked-files=all'):
        parser.error('Use a clean checkout.')
    output = args.output.resolve()
    if output.is_relative_to(root):
        parser.error('Keep all evidence outside the source checkout.')
    output.mkdir(mode=0o700)
    env['HQ_SCREENSHOTS'] = str(output / 'screenshots')
    report = {
        'source_sha': args.sha,
        'architecture': platform.machine(),
        'kernel': platform.release(),
        'python': platform.python_version(),
        'node': subprocess.check_output(['node', '--version'], env=env, text=True).strip(),
        'disk_free_bytes': shutil.disk_usage(output).free,
        'steps': {},
        'production_gates': {name: {'status': 'unverified', 'reason': reason}
                             for name, reason in PRODUCTION_GATES.items()},
        'production_status': 'blocked',
        'isolated_status': 'running',
    }

    def save():
        partial = output / '.report.json'
        partial.write_text(json.dumps(report, indent=2) + '\n')
        partial.replace(output / 'report.json')

    def step(name, argv, cwd=root, destination=None, seconds=120):
        print(name, flush=True)
        started = time.monotonic()
        log = output / f'{name}.log'
        with log.open('wb') as stream:
            status = subprocess.run(['timeout', '--kill-after=20s', f'{seconds}s', *argv],
                                    cwd=cwd, env=env, stdout=destination or stream,
                                    stderr=stream, check=False).returncode
        report['steps'][name] = {'exit_code': status, 'log': log.name,
                                 'seconds': round(time.monotonic() - started, 2)}
        save()
        return status == 0

    save()
    isolated_ok = False
    try:
        if not report['node'].startswith('v22.') or sys.version_info < (3, 12):
            raise RuntimeError('Use Node.js 22 and Python 3.12 or later.')
        if not step('source-integrity', ['git', 'fsck', '--connectivity-only', '--no-dangling']):
            raise RuntimeError('Git connectivity check failed.')
        for name, sha in INPUTS.items():
            subprocess.run(['git', 'merge-base', '--is-ancestor', sha, args.sha], env=env, check=True)
        report['verified_ancestors'] = INPUTS
        if not step('source-whitespace', ['git', 'diff', '--check', INPUTS['Finalization Order 001'], args.sha]):
            raise RuntimeError('Changed source contains whitespace errors.')
        if not step('shell-syntax', ['bash', '-c', 'for script in scripts/*.sh deploy/*.sh; do bash -n "$script" || exit; done']):
            raise RuntimeError('Shell syntax check failed.')
        artifact = output / 'indus-source.tar.gz'
        with artifact.open('wb') as stream:
            if not step('source-archive', ['git', 'archive', '--format=tar.gz', args.sha], destination=stream):
                raise RuntimeError('Source archive creation failed.')
        with tempfile.TemporaryDirectory() as temporary:
            copy = Path(temporary) / artifact.name
            with copy.open('wb') as stream:
                rebuilt = step('rebuild-archive', ['git', 'archive', '--format=tar.gz', args.sha], destination=stream)
            if not rebuilt or digest(artifact) != digest(copy):
                raise RuntimeError('The archive digest changed on rebuild.')
            report['artifact'] = {'file': artifact.name, 'sha256': digest(artifact), 'bytes': artifact.stat().st_size}
            (output / 'SHA256SUMS').write_text(f'{report["artifact"]["sha256"]}  {artifact.name}\n')
            if not step('check-archive', ['sha256sum', '--check', 'SHA256SUMS'], cwd=output):
                raise RuntimeError('Archive checksum verification failed.')
            lockdir = Path(temporary) / 'audit'
            lockdir.mkdir()
            if not step('extract-audit-tree', ['tar', '-xzf', str(artifact), '-C', str(lockdir)]):
                raise RuntimeError('Audit tree extraction failed.')
            # Keep development advisories visible without conflating them with shipped dependencies.
            audit = ['npm', 'audit', '--workspaces', '--include-workspace-root', '--package-lock-only', '--json']
            dev_audit_ok = step('dependency-audit-all', audit, cwd=lockdir)
            audit_ok = step('dependency-audit-runtime', [*audit, '--omit=dev'], cwd=lockdir)
        suite_ok = step('isolated-suite', ['bash', 'scripts/check-final.sh'], seconds=900)
        isolated_ok = dev_audit_ok and audit_ok and suite_ok
    except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
        report['error'] = str(error)
        print(error, file=sys.stderr)
    finally:
        report['isolated_status'] = 'passed' if isolated_ok else 'failed'
        save()
    return 0 if isolated_ok else 1


if __name__ == '__main__':
    sys.exit(main())
