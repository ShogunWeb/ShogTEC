const assert = require('node:assert/strict');
const { constants } = require('node:fs');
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

  const storage = await store.initialize(start);
  assert.equal(storage.writable, true);
  assert.ok(storage.lastSuccessfulWriteAt);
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
  assert.equal(summary.storage.writable, true);
  assert.ok(summary.storage.lastSuccessfulWriteAt);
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

test('reports disk write failures in the stats summary', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'shogtec-stats-'));
  t.after(async () => {
    await fs.chmod(directory, 0o700);
    await fs.rm(directory, { recursive: true, force: true });
  });

  const store = createUsageStatsStore(path.join(directory, 'stats.json'));
  const now = Date.parse('2026-12-11T12:00:00.000Z');
  await store.initialize(now);
  await fs.chmod(directory, 0o500);

  try {
    await fs.access(directory, constants.W_OK);
  } catch {
    await assert.rejects(
      store.recordHeartbeat({
        clientId: 'c0a80123-4567-4abc-8def-0123456789ab',
        device: 'desktop',
        now
      }),
      error => error.code === 'EACCES'
    );

    const summary = await store.getSummary(now);
    assert.equal(summary.storage.writable, false);
    assert.equal(summary.storage.lastErrorCode, 'EACCES');
    return;
  }

  await fs.chmod(directory, 0o700);
  t.skip('the test process can write to a read-only directory');
});
