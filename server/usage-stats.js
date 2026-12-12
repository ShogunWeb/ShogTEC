const fs = require('node:fs/promises');
const path = require('node:path');

const RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_GAP_MS = 30 * 60 * 1000;
const MAX_ACTIVE_GAP_MS = 90 * 1000;
const DEVICE_TYPES = ['mobile', 'desktop', 'unknown'];
const CLIENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function emptyDeviceCounts() {
  return { mobile: 0, desktop: 0, unknown: 0 };
}

function createDailyStats() {
  return {
    uniqueClients: emptyDeviceCounts(),
    sessions: emptyDeviceCounts(),
    estimatedVisibleSeconds: emptyDeviceCounts(),
    heartbeats: 0
  };
}

function createEmptyState() {
  return { version: 1, clients: {}, daily: {} };
}

function validateState(state) {
  if (
    !state ||
    state.version !== 1 ||
    !state.clients ||
    Array.isArray(state.clients) ||
    !state.daily ||
    Array.isArray(state.daily)
  ) {
    throw new Error('Usage stats file has an invalid format.');
  }
  return state;
}

function pruneState(state, now) {
  const cutoffTime = now - RETENTION_DAYS * DAY_MS;
  const cutoffDate = new Date(cutoffTime).toISOString().slice(0, 10);
  let changed = false;

  for (const [clientId, client] of Object.entries(state.clients)) {
    if (!client || Date.parse(client.lastSeen) < cutoffTime) {
      delete state.clients[clientId];
      changed = true;
    }
  }

  for (const date of Object.keys(state.daily)) {
    if (date < cutoffDate) {
      delete state.daily[date];
      changed = true;
    }
  }

  return changed;
}

function countClientsSince(clients, cutoffTime) {
  const counts = emptyDeviceCounts();

  for (const client of Object.values(clients)) {
    if (Date.parse(client.lastSeen) >= cutoffTime) {
      counts[client.device] += 1;
    }
  }

  return { total: Object.values(counts).reduce((sum, count) => sum + count, 0), ...counts };
}

function createUsageStatsStore(filePath) {
  const resolvedFilePath = path.resolve(filePath);
  let state = null;
  let writeQueue = Promise.resolve();
  const storageHealth = {
    writable: false,
    lastWriteAttemptAt: null,
    lastSuccessfulWriteAt: null,
    lastErrorAt: null,
    lastErrorCode: null
  };

  async function persist() {
    const temporaryPath = `${resolvedFilePath}.${process.pid}.tmp`;
    storageHealth.lastWriteAttemptAt = new Date().toISOString();
    try {
      await fs.mkdir(path.dirname(resolvedFilePath), { recursive: true });
      await fs.writeFile(temporaryPath, JSON.stringify(state), { mode: 0o600 });
      await fs.rename(temporaryPath, resolvedFilePath);
      storageHealth.writable = true;
      storageHealth.lastSuccessfulWriteAt = new Date().toISOString();
    } catch (error) {
      storageHealth.writable = false;
      storageHealth.lastErrorAt = new Date().toISOString();
      storageHealth.lastErrorCode = error.code || 'UNKNOWN';
      throw error;
    }
  }

  function getStorageHealth() {
    return { ...storageHealth };
  }

  function enqueue(operation) {
    const result = writeQueue.then(operation);
    writeQueue = result.catch(() => {});
    return result;
  }

  async function initialize(now = Date.now()) {
    return enqueue(async () => {
      try {
        const contents = await fs.readFile(resolvedFilePath, 'utf8');
        state = validateState(JSON.parse(contents));
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error;
        }
        state = createEmptyState();
      }

      pruneState(state, now);
      try {
        await persist();
      } catch {
        return getStorageHealth();
      }
      return getStorageHealth();
    });
  }

  async function recordHeartbeat({ clientId, device, now = Date.now() }) {
    if (!CLIENT_ID_PATTERN.test(clientId) || !DEVICE_TYPES.includes(device)) {
      throw new TypeError('Invalid usage heartbeat.');
    }

    return enqueue(async () => {
      if (!state) {
        throw new Error('Usage stats store has not been initialized.');
      }

      pruneState(state, now);
      const timestamp = new Date(now).toISOString();
      const date = timestamp.slice(0, 10);
      const previous = state.clients[clientId];
      const previousTime = previous ? Date.parse(previous.lastSeen) : null;
      if (previousTime !== null && now - previousTime < 30_000) {
        return;
      }

      const daily = state.daily[date] || (state.daily[date] = createDailyStats());
      const startsSession = !previous || now - previousTime >= SESSION_GAP_MS;

      if (!previous || previous.lastSeenDate !== date) {
        daily.uniqueClients[device] += 1;
      }
      if (startsSession) {
        daily.sessions[device] += 1;
      }
      if (previousTime !== null && now - previousTime <= MAX_ACTIVE_GAP_MS) {
        daily.estimatedVisibleSeconds[device] += Math.min(
          60,
          Math.floor((now - previousTime) / 1000)
        );
      }
      daily.heartbeats += 1;

      state.clients[clientId] = {
        device,
        firstSeen: previous?.firstSeen || timestamp,
        lastSeen: timestamp,
        lastSeenDate: date
      };

      await persist();
    });
  }

  async function getSummary(now = Date.now()) {
    return enqueue(async () => {
      if (!state) {
        throw new Error('Usage stats store has not been initialized.');
      }

      if (pruneState(state, now)) {
        try {
          await persist();
        } catch {
          // The storage health is included in the response for diagnosis.
        }
      }

      const daily = Object.entries(state.daily)
        .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
        .map(([date, stats]) => ({
          date,
          uniqueClients: stats.uniqueClients,
          sessions: stats.sessions,
          estimatedVisibleMinutes: Object.fromEntries(
            DEVICE_TYPES.map(device => [
              device,
              Math.round(stats.estimatedVisibleSeconds[device] / 60)
            ])
          ),
          heartbeats: stats.heartbeats
        }));

      return {
        generatedAt: new Date(now).toISOString(),
        retentionDays: RETENTION_DAYS,
        storage: getStorageHealth(),
        activeClients: {
          last15Minutes: countClientsSince(state.clients, now - 15 * 60 * 1000),
          last24Hours: countClientsSince(state.clients, now - DAY_MS),
          last30Days: countClientsSince(state.clients, now - 30 * DAY_MS)
        },
        daily
      };
    });
  }

  async function pruneExpired(now = Date.now()) {
    return enqueue(async () => {
      if (!state) {
        throw new Error('Usage stats store has not been initialized.');
      }
      if (pruneState(state, now)) {
        await persist();
      }
    });
  }

  return { initialize, recordHeartbeat, getSummary, pruneExpired };
}

module.exports = {
  CLIENT_ID_PATTERN,
  DEVICE_TYPES,
  RETENTION_DAYS,
  createUsageStatsStore
};
