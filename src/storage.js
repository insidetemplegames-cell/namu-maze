// localStorage によるシード値×難易度ごとのローカルベストタイム保存

const STORAGE_KEY = 'namu_maze_local_records_v1';

function loadAllRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function saveAllRecords(records) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // 容量制限やプライベートモードでは無視
  }
}

export function makeRecordKey(seedString, difficultyId) {
  const s = String(seedString ?? '').trim() || 'namu';
  return `${difficultyId}::${s}`;
}

export function getBestRecord(seedString, difficultyId) {
  const records = loadAllRecords();
  return records[makeRecordKey(seedString, difficultyId)] || null;
}

export function saveClearRecord(seedString, difficultyId, timeSec, meta = {}) {
  const records = loadAllRecords();
  const key = makeRecordKey(seedString, difficultyId);
  const prev = records[key];
  const isNewBest = !prev || timeSec < prev.bestTimeSec;

  records[key] = {
    seedString: String(seedString ?? '').trim() || 'namu',
    difficultyId,
    bestTimeSec: isNewBest ? timeSec : prev.bestTimeSec,
    lastTimeSec: timeSec,
    clearCount: (prev?.clearCount || 0) + 1,
    isDaikyokan: !!meta.isDaikyokan,
    isDaishonetsu: !!meta.isDaishonetsu,
    updatedAt: new Date().toISOString(),
  };

  saveAllRecords(records);
  return { record: records[key], isNewBest };
}

export function listRecentRecords(limit = 8) {
  const records = loadAllRecords();
  return Object.values(records)
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .slice(0, limit);
}

export function formatTime(sec) {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return '--:--.--';
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const mins = Math.floor(totalMs / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const cs = Math.floor((totalMs % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}
