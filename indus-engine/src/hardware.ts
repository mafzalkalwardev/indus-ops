import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statfsSync } from 'node:fs';
import os from 'node:os';

export type EnginePlatform = 'linux-x64' | 'linux-arm64' | 'windows-x64' | 'unsupported';
export type Acceleration = 'nvidia' | 'cpu';

export type EngineHardware = {
  os: 'linux' | 'windows' | 'other';
  arch: 'x64' | 'arm64' | 'other';
  platformId: EnginePlatform;
  cpuCount: number;
  availableRamBytes: number | null;
  dedicatedVramBytes: number | null;
  sharedGpu: boolean;
  storageFreeBytes: number | null;
  acceleration: Acceleration;
  nvidia: boolean;
};

export type HardwareProbe = {
  platform?: NodeJS.Platform;
  arch?: string;
  cpuCount?: number;
  meminfo?: string;
  availKb?: number | null;
  nvidiaPresent?: boolean;
  nvidiaSmiMb?: number | null;
  storageFreeBytes?: number | null;
};

function osName(platform: NodeJS.Platform): EngineHardware['os'] {
  if (platform === 'linux') return 'linux';
  if (platform === 'win32') return 'windows';
  return 'other';
}

function archName(arch: string): EngineHardware['arch'] {
  if (arch === 'x64' || arch === 'x86_64') return 'x64';
  if (arch === 'arm64' || arch === 'aarch64') return 'arm64';
  return 'other';
}

function platformId(osName: EngineHardware['os'], arch: EngineHardware['arch']): EnginePlatform {
  if (osName === 'linux' && arch === 'x64') return 'linux-x64';
  if (osName === 'linux' && arch === 'arm64') return 'linux-arm64';
  if (osName === 'windows' && arch === 'x64') return 'windows-x64';
  return 'unsupported';
}

function linuxAvailableBytes(meminfo: string): number | null {
  const match = /MemAvailable:\s+(\d+)/.exec(meminfo);
  if (!match) return null;
  return Number(match[1]) * 1024;
}

function readNvidiaMb(): number | null {
  try {
    const text = execFileSync('nvidia-smi', ['--query-gpu=memory.total', '--format=csv,noheader,nounits'], {
      encoding: 'utf8',
      timeout: 2000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const first = Number(text.split(/\r?\n/)[0]);
    return Number.isFinite(first) && first > 0 ? first : null;
  } catch {
    return null;
  }
}

export function readEngineHardware(probe: HardwareProbe = {}): EngineHardware {
  const platform = probe.platform ?? process.platform;
  const namedOs = osName(platform);
  const arch = archName(probe.arch ?? process.arch);
  const nvidiaPresent = probe.nvidiaPresent ?? (namedOs === 'linux' && existsSync('/proc/driver/nvidia/version'));
  const smiMb = probe.nvidiaSmiMb === undefined && nvidiaPresent ? readNvidiaMb() : probe.nvidiaSmiMb ?? null;
  const dedicated = smiMb == null ? null : smiMb * 1024 * 1024;
  let available = probe.availKb === undefined ? null : probe.availKb == null ? null : probe.availKb * 1024;
  if (probe.meminfo !== undefined) available = linuxAvailableBytes(probe.meminfo);
  else if (probe.availKb === undefined && namedOs === 'linux') {
    try { available = linuxAvailableBytes(readFileSync('/proc/meminfo', 'utf8')); } catch { available = null; }
  }
  if (available == null && namedOs !== 'linux' && probe.availKb === undefined) available = os.freemem();
  let storage = probe.storageFreeBytes === undefined ? null : probe.storageFreeBytes;
  if (probe.storageFreeBytes === undefined) {
    try {
      const stats = statfsSync(process.cwd());
      storage = stats.bavail * stats.bsize;
    } catch {
      storage = null;
    }
  }
  return {
    os: namedOs,
    arch,
    platformId: platformId(namedOs, arch),
    cpuCount: probe.cpuCount ?? (os.cpus().length || 1),
    availableRamBytes: available,
    dedicatedVramBytes: nvidiaPresent ? dedicated : null,
    sharedGpu: nvidiaPresent && dedicated == null,
    storageFreeBytes: storage,
    nvidia: nvidiaPresent,
    acceleration: nvidiaPresent && dedicated != null ? 'nvidia' : 'cpu',
  };
}
