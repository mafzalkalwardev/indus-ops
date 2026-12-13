import express from 'express';
import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { dailyPlan, registerDaily, validPreferences } from '../src/daily';

it('previews daily work in the selected time zone without enabling a schedule', () => {
  const db = new Database(':memory:');
  registerDaily(express(), db, (_req, _res, next) => next());
  const settings = { time: '07:00', timeZone: 'Asia/Karachi', priority: 5, notifyAfterFailures: 3, permission: 'preview' };
  expect(validPreferences(settings)).toBe(true);
  for (const change of [{ time: '25:00' }, { timeZone: 'invalid' }, { permission: 'live' }, { url: 'x' }]) {
    expect(validPreferences({ ...settings, ...change })).toBe(false);
  }
  db.prepare('INSERT INTO daily_preferences VALUES (?, ?, ?)').run('agency', 'briefing', JSON.stringify(settings));
  const now = new Date('2026-12-13T02:00:00Z');
  const plan = dailyPlan(db, 'agency', now)!;
  expect(plan).toHaveLength(14);
  expect(plan[0]).toMatchObject({ id: 'briefing', matchesMinute: true, active: false });
  expect(dailyPlan(db, 'personal', now)?.every(item => item.permission === 'disabled')).toBe(true);
  expect(dailyPlan(db, 'unknown')).toBeNull();
});
