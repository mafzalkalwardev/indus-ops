import { expect, it } from 'vitest';
import { allowedFromCatalog, catalogFor, catalogMenu, eventIdFor, reactionsFor, screenEvent } from '../src/catalog';

it('hides public work from the menu the commander may order', () => {
  const allowed = allowedFromCatalog(['monitor', 'inquiries', 'security']);
  expect(allowed.monitor).toContain('check');
  expect(allowed.inquiries).not.toContain('send');
  expect(allowed.security).toEqual(['audit', 'instruct']);
  expect(catalogMenu(['monitor'])).toContain('monitor: check (read)');
});

it('turns a disk event into a read-only workflow', () => {
  const plan = reactionsFor('disk.high');
  expect(plan?.workflow).toBe('disk-pressure');
  expect(plan?.steps.map((step) => `${step.botId}:${step.task}`)).toEqual(['security:audit', 'backup:drill']);
  expect(reactionsFor('publish.now')).toBeNull();
  expect(reactionsFor('inquiry.received')?.steps.some((step) => step.task === 'digest')).toBe(false);
  expect(catalogFor('reports').find((item) => item.task === 'digest')?.risk).toBe('external');
});

it('keeps only the fields an event is allowed to carry', () => {
  const now = new Date('2026-12-11T12:00:00.000Z');
  const screened = screenEvent({ name: 'disk.high', botId: 'monitor', payload: { disk: 91.24, token: 'secret' }, now });
  expect(screened.ok).toBe(true);
  if (!screened.ok) return;
  expect(screened.payload).toEqual({ disk: 91.2 });
  expect(screenEvent({ name: 'disk.high', botId: 'leads', payload: { disk: 91 }, now }).ok).toBe(false);
  expect(screenEvent({ name: 'publish.now', botId: 'monitor', payload: {}, now }).status).toBe(400);
  const again = eventIdFor('monitor', 'disk.high', { disk: 91.2 }, now);
  expect(screened.eventId).toBe(again);
  const later = screenEvent({ name: 'disk.high', botId: 'monitor', payload: { disk: 91.24 }, eventId: 'not-the-real-id', now });
  expect(later.ok && later.eventId).toBe(again);
  const first = screenEvent({ name: 'inquiry.received', botId: 'inquiries', payload: { count: 2 }, now });
  expect(first.ok).toBe(true);
  if (!first.ok) return;
  const retriedAt = new Date(now.getTime() + 30 * 60_000);
  const retried = screenEvent({ name: 'inquiry.received', botId: 'inquiries', payload: { count: 2 }, eventId: first.eventId, now: retriedAt });
  expect(retried.ok && retried.eventId).toBe(first.eventId);
  const staleAt = new Date(now.getTime() + 80 * 60_000);
  const stale = screenEvent({ name: 'inquiry.received', botId: 'inquiries', payload: { count: 2 }, eventId: first.eventId, now: staleAt });
  expect(stale.ok && stale.eventId).toBe(eventIdFor('inquiries', 'inquiry.received', { count: 2 }, staleAt));
});
