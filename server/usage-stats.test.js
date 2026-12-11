const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createUsageStatsStore } = require('./usage-stats.js');

test('stores daily unique clients, sessions, and estimated visible time without exposing IDs', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'shogtec-stats-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  const store = createUsageStatsStore(path.join(directory, 'stats.json'));
  const clientId = 'c0a80123-4567-4abc-8def-0123456789ab';
  const start = Date.parse('2026-12-11T12:00:00.000Z');

  await store.initialize(start);
  await store.recordHeartbeat({ clientId, device: 'mobile', now: start });
  await store.recordHeartbeat({ clientId, device: 'mobile', now: start + 60_000 });
  const summary = await store.getSummary(start + 60_000);

  assert.deepEqual(summary.daily[0].uniqueClients, {
    mobile: 1,
    desktop: 0,
    unknown: 0
  });
  assert.deepEqual(summary.daily[0].sessions, {
    mobile: 1,
    desktop: 0,
    unknown: 0
  });
  assert.equal(summary.daily[0].estimatedVisibleMinutes.mobile, 1);
  assert.equal(summary.daily[0].heartbeats, 2);
  assert.equal(JSON.stringify(summary).includes(clientId), false);
});

test('retains daily aggregates and client activity for no more than 90 days', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'shogtec-stats-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  const store = createUsageStatsStore(path.join(directory, 'stats.json'));
  const clientId = 'c0a80123-4567-4abc-8def-0123456789ab';
  const firstSeen = Date.parse('2026-09-01T12:00:00.000Z');
  const now = Date.parse('2026-12-11T12:00:00.000Z');

  await store.initialize(firstSeen);
  await store.recordHeartbeat({ clientId, device: 'desktop', now: firstSeen });
  await store.recordHeartbeat({ clientId, device: 'desktop', now });
  const summary = await store.getSummary(now);

  assert.deepEqual(summary.daily.map(day => day.date), ['2026-12-11']);
  assert.equal(summary.activeClients.last30Days.desktop, 1);
});
