const STORAGE_KEY_PREFIX = 'naomie_exam_progress_v1_';
const AUTH_SESSION_KEY = 'naomie_auth_session_v1';
const TEST_MODE_KEY = 'naomie_tutor_test_mode_v1';

export const LEVEL_ORDER = ['debutant', 'intermediaire', 'avance'];
export const RETRY_COOLDOWN_MS = 24 * 60 * 60 * 1000;

let activeUserId = 'guest';
let storagePersistEnabled = true;

function getStorageKey() {
  return `${STORAGE_KEY_PREFIX}${activeUserId || 'guest'}`;
}

export function setActiveStorageUser(userId) {
  activeUserId = userId || 'guest';
}

export function setStoragePersist(enabled) {
  storagePersistEnabled = Boolean(enabled);
}

export function saveAuthSession(token, user) {
  localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify({ token, user }));
}

export function loadAuthSession() {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.token || !parsed.user?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearAuthSession() {
  localStorage.removeItem(AUTH_SESSION_KEY);
}

export function loadTestModeState() {
  try {
    const raw = sessionStorage.getItem(TEST_MODE_KEY);
    if (!raw) return { active: false, unlockAll: true };
    const parsed = JSON.parse(raw);
    return {
      active: Boolean(parsed?.active),
      unlockAll: parsed?.unlockAll !== false
    };
  } catch {
    return { active: false, unlockAll: true };
  }
}

export function saveTestModeState(state) {
  if (!state || !state.active) {
    sessionStorage.removeItem(TEST_MODE_KEY);
    return;
  }
  sessionStorage.setItem(TEST_MODE_KEY, JSON.stringify({
    active: true,
    unlockAll: Boolean(state.unlockAll)
  }));
}

export function createEmptyAdminOverrides() {
  return {
    restrictedTopics: [],
    unlockedLevels: {},
    unlockTransversal: false,
    bypassCooldownAll: false,
    cooldownClearedAt: {}
  };
}

export function normalizeAdminOverrides(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const restrictedTopics = Array.isArray(src.restrictedTopics)
    ? [...new Set(src.restrictedTopics.map((id) => String(id).trim()).filter(Boolean))]
    : [];

  const unlockedLevels = {};
  if (src.unlockedLevels && typeof src.unlockedLevels === 'object') {
    for (const [topicId, levels] of Object.entries(src.unlockedLevels)) {
      if (!Array.isArray(levels)) continue;
      const valid = [...new Set(
        levels
          .map((k) => String(k).trim())
          .filter((k) => LEVEL_ORDER.includes(k))
      )];
      if (valid.length > 0) {
        unlockedLevels[String(topicId)] = valid;
      }
    }
  }

  const cooldownClearedAt = {};
  if (src.cooldownClearedAt && typeof src.cooldownClearedAt === 'object') {
    for (const [key, val] of Object.entries(src.cooldownClearedAt)) {
      if (typeof val === 'string' && val.trim()) {
        cooldownClearedAt[String(key)] = val.trim();
      }
    }
  }

  return {
    restrictedTopics,
    unlockedLevels,
    unlockTransversal: Boolean(src.unlockTransversal),
    bypassCooldownAll: Boolean(src.bypassCooldownAll),
    cooldownClearedAt
  };
}

export function createEmptyProgress() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    examMode: 'libre',
    results: {},
    adminOverrides: createEmptyAdminOverrides()
  };
}

export function normalizeProgress(rawObj) {
  if (!rawObj || typeof rawObj !== 'object' || typeof rawObj.results !== 'object') {
    return createEmptyProgress();
  }
  return {
    version: 1,
    updatedAt: rawObj.updatedAt || new Date().toISOString(),
    examMode: rawObj.examMode === 'chronometre' ? 'chronometre' : 'libre',
    results: rawObj.results,
    adminOverrides: normalizeAdminOverrides(rawObj.adminOverrides)
  };
}

export function loadProgress() {
  try {
    const raw = localStorage.getItem(getStorageKey());
    if (!raw) return createEmptyProgress();
    return normalizeProgress(JSON.parse(raw));
  } catch {
    return createEmptyProgress();
  }
}

export function saveProgress(progress) {
  progress.updatedAt = new Date().toISOString();
  if (!storagePersistEnabled) return;
  localStorage.setItem(getStorageKey(), JSON.stringify(progress));
}

export function resetProgress() {
  const empty = createEmptyProgress();
  saveProgress(empty);
  return empty;
}

export function setExamMode(progress, mode) {
  progress.examMode = mode === 'chronometre' ? 'chronometre' : 'libre';
  saveProgress(progress);
}

export function getLevelState(progress, topicId, levelKey) {
  const topicData = progress.results?.[topicId] || {};
  return topicData[levelKey] || {
    passed: false,
    bestScore: null,
    attempts: 0,
    lastAttemptAt: null,
    retryAvailableAt: null
  };
}

export function isTopicAllowed(progress, topicId) {
  const restricted = progress?.adminOverrides?.restrictedTopics;
  if (!Array.isArray(restricted)) return true;
  return !restricted.includes(topicId);
}

export function isLevelManuallyUnlocked(progress, topicId, levelKey) {
  const list = progress?.adminOverrides?.unlockedLevels?.[topicId];
  return Array.isArray(list) && list.includes(levelKey);
}

export function getRetryCooldown(progress, topicId, levelKey) {
  if (progress?.adminOverrides?.bypassCooldownAll) {
    return { active: false, remainingMs: 0, availableAt: null };
  }
  const state = getLevelState(progress, topicId, levelKey);
  if (state.passed || !state.retryAvailableAt) {
    return { active: false, remainingMs: 0, availableAt: null };
  }
  const clearedIso = progress?.adminOverrides?.cooldownClearedAt?.[`${topicId}:${levelKey}`];
  if (clearedIso) {
    const clearedMs = new Date(clearedIso).getTime();
    const lastAttemptMs = state.lastAttemptAt ? new Date(state.lastAttemptAt).getTime() : 0;
    if (Number.isFinite(clearedMs) && (!lastAttemptMs || clearedMs >= lastAttemptMs)) {
      return { active: false, remainingMs: 0, availableAt: null };
    }
  }
  const availableMs = new Date(state.retryAvailableAt).getTime();
  if (!Number.isFinite(availableMs)) {
    return { active: false, remainingMs: 0, availableAt: null };
  }
  const remainingMs = availableMs - Date.now();
  if (remainingMs <= 0) {
    return { active: false, remainingMs: 0, availableAt: null };
  }
  return { active: true, remainingMs, availableAt: new Date(availableMs) };
}

export function listActiveCooldowns(progress, topics = []) {
  const active = [];
  const topicList = Array.isArray(topics) ? topics : [];

  for (const topic of topicList) {
    for (const levelKey of LEVEL_ORDER) {
      const cd = getRetryCooldown(progress, topic.id, levelKey);
      if (cd.active) {
        const levelLabel = topic.levels?.[levelKey]?.label || levelKey;
        active.push({
          key: `${topic.id}:${levelKey}`,
          topicId: topic.id,
          topicTitle: topic.title,
          levelKey,
          levelLabel,
          remainingMs: cd.remainingMs,
          availableAt: cd.availableAt
        });
      }
    }
  }

  const transCd = getRetryCooldown(progress, 'transversal', 'transversal');
  if (transCd.active) {
    active.push({
      key: 'transversal:transversal',
      topicId: 'transversal',
      topicTitle: 'Examen blanc transversal',
      levelKey: 'transversal',
      levelLabel: 'Transversal',
      remainingMs: transCd.remainingMs,
      availableAt: transCd.availableAt
    });
  }

  return active;
}

export function formatCooldownRemaining(remainingMs) {
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours} h ${String(minutes).padStart(2, '0')} min` : `${hours} h`;
  }
  return `${minutes} min`;
}

export function isLevelUnlocked(progress, topicId, levelKey) {
  if (!isTopicAllowed(progress, topicId)) return false;
  if (isLevelManuallyUnlocked(progress, topicId, levelKey)) return true;
  if (levelKey === 'debutant') return true;
  if (levelKey === 'intermediaire') {
    return Boolean(getLevelState(progress, topicId, 'debutant').passed);
  }
  if (levelKey === 'avance') {
    return Boolean(getLevelState(progress, topicId, 'intermediaire').passed);
  }
  return false;
}

export function isTransversalUnlocked(progress, topics) {
  if (progress?.adminOverrides?.unlockTransversal) return true;
  if (!topics || topics.length === 0) return false;
  return topics.every(
    (t) =>
      Boolean(getLevelState(progress, t.id, 'debutant').passed) &&
      Boolean(getLevelState(progress, t.id, 'intermediaire').passed)
  );
}

export function getTransversalProgress(progress, topics) {
  if (!topics || topics.length === 0) return { completed: 0, required: 0 };
  let completed = 0;
  const required = topics.length * 2;
  for (const t of topics) {
    if (getLevelState(progress, t.id, 'debutant').passed) completed += 1;
    if (getLevelState(progress, t.id, 'intermediaire').passed) completed += 1;
  }
  return { completed, required };
}

export function recordAttempt(progress, topicId, levelKey, scorePercent, passThreshold) {
  if (!progress.results[topicId]) {
    progress.results[topicId] = {};
  }

  const prev = getLevelState(progress, topicId, levelKey);
  const wasPassed = Boolean(prev.passed);
  const passedNow = scorePercent >= passThreshold;

  const nowMs = Date.now();
  progress.results[topicId][levelKey] = {
    passed: wasPassed || passedNow,
    bestScore: prev.bestScore === null ? scorePercent : Math.max(prev.bestScore, scorePercent),
    attempts: (prev.attempts || 0) + 1,
    lastAttemptAt: new Date(nowMs).toISOString(),
    retryAvailableAt: (wasPassed || passedNow) ? null : new Date(nowMs + RETRY_COOLDOWN_MS).toISOString()
  };

  saveProgress(progress);

  let newlyUnlockedLevel = null;
  if (!wasPassed && passedNow) {
    if (levelKey === 'debutant') newlyUnlockedLevel = 'intermediaire';
    if (levelKey === 'intermediaire') newlyUnlockedLevel = 'avance';
  }

  return { passedNow, newlyUnlockedLevel };
}

export function computeGlobalStats(progress, topics) {
  let passedCount = 0;
  const totalLevels = topics.length * LEVEL_ORDER.length;

  for (const topic of topics) {
    for (const levelKey of LEVEL_ORDER) {
      if (getLevelState(progress, topic.id, levelKey).passed) {
        passedCount += 1;
      }
    }
  }

  const percent = totalLevels === 0 ? 0 : Math.round((passedCount / totalLevels) * 100);
  return { passedCount, totalLevels, percent };
}

export function exportProgressJson(progress) {
  const blob = new Blob([JSON.stringify(progress, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `naomie-progression-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function importProgressJson(rawText) {
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== 'object' || typeof parsed.results !== 'object') {
    throw new Error('Format de sauvegarde invalide.');
  }
  const normalized = {
    version: 1,
    updatedAt: new Date().toISOString(),
    examMode: parsed.examMode === 'chronometre' ? 'chronometre' : 'libre',
    results: parsed.results,
    adminOverrides: normalizeAdminOverrides(parsed.adminOverrides)
  };
  saveProgress(normalized);
  return normalized;
}
