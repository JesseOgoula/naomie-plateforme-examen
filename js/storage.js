const STORAGE_KEY = 'naomie_exam_progress_v1';

export const LEVEL_ORDER = ['debutant', 'intermediaire', 'avance'];

/**
 * Retourne l'état initial vide de progression.
 */
function createEmptyProgress() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    results: {}
  };
}

/**
 * Charge la progression depuis localStorage.
 */
export function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyProgress();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.results !== 'object') {
      return createEmptyProgress();
    }
    return parsed;
  } catch {
    return createEmptyProgress();
  }
}

/**
 * Enregistre la progression dans localStorage.
 */
export function saveProgress(progress) {
  progress.updatedAt = new Date().toISOString();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
}

/**
 * Réinitialise la progression.
 */
export function resetProgress() {
  const empty = createEmptyProgress();
  saveProgress(empty);
  return empty;
}

/**
 * Retourne les statistiques d'un niveau pour une thématique donnée.
 */
export function getLevelState(progress, topicId, levelKey) {
  const topicData = progress.results?.[topicId] || {};
  return topicData[levelKey] || {
    passed: false,
    bestScore: null,
    attempts: 0,
    lastAttemptAt: null
  };
}

/**
 * Indique si un niveau est débloqué selon la règle stricte :
 * - Débutant : toujours débloqué
 * - Intermédiaire : débloqué uniquement si Débutant est réussi
 * - Avancé : débloqué uniquement si Intermédiaire est réussi
 */
export function isLevelUnlocked(progress, topicId, levelKey) {
  if (levelKey === 'debutant') return true;
  if (levelKey === 'intermediaire') {
    return Boolean(getLevelState(progress, topicId, 'debutant').passed);
  }
  if (levelKey === 'avance') {
    return Boolean(getLevelState(progress, topicId, 'intermediaire').passed);
  }
  return false;
}

/**
 * Enregistre le résultat d'une tentative d'examen et retourne
 * si un niveau suivant vient d'être nouvellement débloqué.
 */
export function recordAttempt(progress, topicId, levelKey, scorePercent, passThreshold) {
  if (!progress.results[topicId]) {
    progress.results[topicId] = {};
  }

  const prev = getLevelState(progress, topicId, levelKey);
  const wasPassed = Boolean(prev.passed);
  const passedNow = scorePercent >= passThreshold;

  progress.results[topicId][levelKey] = {
    passed: wasPassed || passedNow,
    bestScore: prev.bestScore === null ? scorePercent : Math.max(prev.bestScore, scorePercent),
    attempts: (prev.attempts || 0) + 1,
    lastAttemptAt: new Date().toISOString()
  };

  saveProgress(progress);

  let newlyUnlockedLevel = null;
  if (!wasPassed && passedNow) {
    if (levelKey === 'debutant') newlyUnlockedLevel = 'intermediaire';
    if (levelKey === 'intermediaire') newlyUnlockedLevel = 'avance';
  }

  return { passedNow, newlyUnlockedLevel };
}

/**
 * Compte le nombre total de niveaux validés sur l'ensemble des thématiques chargées.
 */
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

/**
 * Exporte la progression sous forme de fichier JSON téléchargeable.
 */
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

/**
 * Valide et importe un objet JSON de progression.
 */
export function importProgressJson(rawText) {
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== 'object' || typeof parsed.results !== 'object') {
    throw new Error('Format de sauvegarde invalide.');
  }
  const normalized = {
    version: 1,
    updatedAt: new Date().toISOString(),
    results: parsed.results
  };
  saveProgress(normalized);
  return normalized;
}
