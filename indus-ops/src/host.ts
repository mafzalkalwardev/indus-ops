import { readFileSync, statfsSync } from 'node:fs';
import os from 'node:os';

export function parseMeminfo(text: string): { totalMb: number; availableMb: number } | null {
  const total = /MemTotal:\s+(\d+)/.exec(text);
  const available = /MemAvailable:\s+(\d+)/.exec(text);
  if (!total || !available) return null;
  return { totalMb: Math.round(Number(total[1]) / 1024), availableMb: Math.round(Number(available[1]) / 1024) };
}

export function diskUsage(blocks: number, bavail: number, bsize: number): { totalGb: number; freeGb: number; usedPercent: number } {
  const total = blocks * bsize;
  const free = bavail * bsize;
  if (total <= 0) return { totalGb: 0, freeGb: 0, usedPercent: 0 };
  return {
    totalGb: Math.round(total / 1e9),
    freeGb: Math.round(free / 1e9),
    usedPercent: Math.round(((total - free) / total) * 100),
  };
}

export function hostSample(): { cpuCount: number; load: number[]; memory: { totalMb: number; availableMb: number } | null; disk: { totalGb: number; freeGb: number; usedPercent: number } | null } {
  let memory: { totalMb: number; availableMb: number } | null = null;
  let disk: { totalGb: number; freeGb: number; usedPercent: number } | null = null;
  try { memory = parseMeminfo(readFileSync('/proc/meminfo', 'utf8')); } catch { memory = null; }
  try {
    const stats = statfsSync('/');
    disk = diskUsage(stats.blocks, stats.bavail, stats.bsize);
  } catch { disk = null; }
  return { cpuCount: os.cpus().length, load: os.loadavg().map((value) => Math.round(value * 100) / 100), memory, disk };
}
