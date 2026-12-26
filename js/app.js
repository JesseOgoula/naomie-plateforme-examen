import {
  loadProgress,
  createEmptyProgress,
  createEmptyAdminOverrides,
  normalizeProgress,
  saveProgress,
  resetProgress,
  setExamMode,
  setActiveStorageUser,
  setStoragePersist,
  saveAuthSession,
  loadAuthSession,
  clearAuthSession,
  loadTestModeState,
  saveTestModeState,
  getRetryCooldown,
  formatCooldownRemaining,
  isTopicAllowed,
  isLevelUnlocked,
  isTransversalUnlocked,
  recordAttempt,
  exportProgressJson,
  importProgressJson
} from './storage.js';
import {
  renderAuthView,
  renderDashboard,
  renderExam,
  renderResults,
  renderRemediation,
  renderTutorDashboard,
  formatTimer,
  isQuestionAnswered,
  isQuestionCorrect,
  escapeHtml
} from './ui.js';

const appRoot = document.getElementById('app-root');
const headerActions = document.getElementById('header-actions');
const headerUserBadge = document.getElementById('header-user-badge');
const btnExport = document.getElementById('btn-export-progress');
const inputImport = document.getElementById('input-import-progress');
const btnReset = document.getElementById('btn-reset-progress');
const btnLogoutLearner = document.getElementById('btn-logout-learner');
const btnRestricted = document.getElementById('btn-restricted-access');

const testModeBanner = document.getElementById('test-mode-banner');
const testModeUnlockCheckbox = document.getElementById('test-mode-unlock-all');
const btnExitTestMode = document.getElementById('btn-exit-test-mode');

const modal = document.getElementById('confirm-modal');
const modalTitle = document.getElementById('modal-title');
const modalText = document.getElementById('modal-text');
const modalCancel = document.getElementById('modal-cancel');
const modalConfirm = document.getElementById('modal-confirm');

const infoModal = document.getElementById('info-modal');
const infoModalTitle = document.getElementById('info-modal-title');
const infoModalText = document.getElementById('info-modal-text');
const infoModalClose = document.getElementById('info-modal-close');

const authModal = document.getElementById('auth-modal');
const authForm = document.getElementById('auth-form');
const authPasswordInput = document.getElementById('auth-password-input');
const authErrorMsg = document.getElementById('auth-error-msg');
const authCancel = document.getElementById('auth-cancel');

const DURATION_BY_LEVEL = {
  debutant: 600,
  intermediaire: 900,
  avance: 1800,
  transversal: 3600
};

let topics = [];
let authSession = null;
let testMode = loadTestModeState();
let progress = createEmptyProgress();
let currentSession = null;
let remediationSession = null;
let timerInterval = null;
let refreshInFlight = false;
let tutorSession = {
  password: null,
  activeTab: 'stats',
  attempts: [],
  learners: [],
  selectedLearnerId: null,
  statusMessage: '',
  statusError: '',
  saving: false,
  filters: { learnerName: 'all', topicId: 'all', levelKey: 'all' }
};

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function prepareQuestion(rawQ, topicTitle) {
  const q = { ...rawQ, topicTitle: topicTitle || rawQ.topicTitle || '' };
  if (Array.isArray(rawQ.promptVariants) && rawQ.promptVariants.length > 0) {
    const candidates = [rawQ.prompt, ...rawQ.promptVariants].filter((p) => typeof p === 'string' && p.trim().length > 0);
    const uniqueCandidates = [...new Set(candidates)];
    q.prompt = uniqueCandidates[Math.floor(Math.random() * uniqueCandidates.length)];
  }
  if (q.type === 'truefalse') {
    return q;
  }

  const indexed = q.options.map((text, origIdx) => ({ text, origIdx }));
  const shuffled = shuffleArray(indexed);
  q.options = shuffled.map((item) => item.text);

  if (q.type === 'multiple') {
    const validSet = new Set(q.answerIndices || []);
    q.answerIndices = shuffled
      .map((item, newIdx) => (validSet.has(item.origIdx) ? newIdx : -1))
      .filter((idx) => idx !== -1);
  } else {
    q.type = 'single';
    q.answerIndex = shuffled.findIndex((item) => item.origIdx === q.answerIndex);
  }
  return q;
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function openConfirmModal(title, text, onConfirm) {
  modalTitle.textContent = title;
  modalText.textContent = text;
  modal.classList.remove('hidden');

  const cleanup = () => {
    modal.classList.add('hidden');
    modalConfirm.removeEventListener('click', handleConfirm);
    modalCancel.removeEventListener('click', cleanup);
  };

  const handleConfirm = () => {
    cleanup();
    onConfirm();
  };

  modalConfirm.addEventListener('click', handleConfirm);
  modalCancel.addEventListener('click', cleanup);
}

function openInfoModal(title, text) {
  infoModalTitle.textContent = title;
  infoModalText.textContent = text;
  infoModal.classList.remove('hidden');
}

function closeInfoModal() {
  infoModal.classList.add('hidden');
}

infoModalClose.addEventListener('click', closeInfoModal);
infoModal.addEventListener('click', (e) => {
  if (e.target === infoModal) closeInfoModal();
});

function checkRetryCooldownOrNotify(topicId, levelKey) {
  const cooldown = getRetryCooldown(progress, topicId, levelKey);
  if (!cooldown.active) return true;

  const remainingText = formatCooldownRemaining(cooldown.remainingMs);
  const dateStr = cooldown.availableAt.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
  const timeStr = cooldown.availableAt.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit'
  });

  openInfoModal(
    'Délai d’attente de 24 heures',
    `Suite à votre dernière tentative non validée, vous devez attendre 24 heures avant de pouvoir repasser cette épreuve afin de prendre le temps de réviser. Temps restant : ${remainingText} (disponible le ${dateStr} à ${timeStr}).`
  );
  return false;
}

async function loadTopics() {
  const indexRes = await fetch('./data/topics/index.json');
  if (!indexRes.ok) throw new Error('Impossible de charger le registre des thématiques.');
  const indexData = await indexRes.json();

  const sortedRefs = [...indexData.topics].sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  return Promise.all(
    sortedRefs.map(async (entry) => {
      const res = await fetch(entry.file);
      if (!res.ok) throw new Error(`Impossible de charger ${entry.file}`);
      return res.json();
    })
  );
}

function updateHeaderUI() {
  if (testMode.active) {
    testModeBanner.classList.remove('hidden');
    testModeUnlockCheckbox.checked = Boolean(testMode.unlockAll);
    headerUserBadge.textContent = 'Mode Test';
    headerUserBadge.classList.remove('hidden');
    btnLogoutLearner.classList.add('hidden');
  } else {
    testModeBanner.classList.add('hidden');
    if (authSession && authSession.user) {
      headerUserBadge.textContent = authSession.user.username;
      headerUserBadge.classList.remove('hidden');
      btnLogoutLearner.classList.remove('hidden');
    } else {
      headerUserBadge.classList.add('hidden');
      btnLogoutLearner.classList.add('hidden');
    }
  }
}

function syncProgressSilently() {
  if (testMode.active || !authSession || !authSession.token) return;
  fetch('/api/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: authSession.token, progress }),
    keepalive: true
  }).catch(() => {});
}

function showAuthScreen(initialTab = 'login', errorMessage = '') {
  stopTimer();
  currentSession = null;
  remediationSession = null;
  headerActions.style.display = 'none';
  updateHeaderUI();
  renderAuthView(appRoot, initialTab, errorMessage, {
    onSubmit: async (action, username, password) => {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, username, password })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Échec de l’authentification.');
      }
      authSession = { token: data.token, user: data.user };
      saveAuthSession(data.token, data.user);
      setActiveStorageUser(data.user.id);
      setStoragePersist(true);
      progress = normalizeProgress(data.progress);
      saveProgress(progress);
      showDashboard();
    }
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function enterTestMode() {
  testMode = { active: true, unlockAll: true };
  saveTestModeState(testMode);
  setStoragePersist(false);
  progress = createEmptyProgress();
  showDashboard();
}

function exitTestMode() {
  testMode = { active: false, unlockAll: true };
  saveTestModeState(testMode);
  updateHeaderUI();
  if (authSession && authSession.user) {
    setActiveStorageUser(authSession.user.id);
    setStoragePersist(true);
    progress = loadProgress();
    showDashboard();
  } else {
    const saved = loadAuthSession();
    if (saved) {
      init();
    } else {
      showAuthScreen();
    }
  }
}

async function refreshLearnerProgressFromServer() {
  if (refreshInFlight || testMode.active || !authSession || !authSession.token) return;
  if (currentSession || remediationSession || tutorSession.password) return;
  refreshInFlight = true;
  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'me', token: authSession.token })
    });
    if (!res.ok) return;
    const data = await res.json();
    if (!data || !data.progress) return;
    const normalized = normalizeProgress(data.progress);
    if (JSON.stringify(normalized) !== JSON.stringify(progress)) {
      progress = normalized;
      saveProgress(progress);
      if (!currentSession && !remediationSession && !tutorSession.password) {
        renderDashboard(appRoot, topics, progress, {
          onStartExam: startExam,
          onStartTransversal: startTransversalExam,
          onChangeMode: (mode) => {
            setExamMode(progress, mode);
            syncProgressSilently();
            showDashboard();
          }
        }, {
          unlockAll: testMode.active && testMode.unlockAll
        });
      }
    }
  } catch {
    // Silent background refresh
  } finally {
    refreshInFlight = false;
  }
}

function showDashboard() {
  if (!testMode.active && (!authSession || !authSession.user)) {
    showAuthScreen();
    return;
  }
  stopTimer();
  currentSession = null;
  remediationSession = null;
  headerActions.style.display = 'flex';
  updateHeaderUI();
  renderDashboard(appRoot, topics, progress, {
    onStartExam: startExam,
    onStartTransversal: startTransversalExam,
    onChangeMode: (mode) => {
      setExamMode(progress, mode);
      syncProgressSilently();
      showDashboard();
    }
  }, {
    unlockAll: testMode.active && testMode.unlockAll
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
  refreshLearnerProgressFromServer();
}

function getUnansweredIndices(session) {
  const questions = session.level.questions;
  const indices = [];
  for (let i = 0; i < questions.length; i += 1) {
    if (!isQuestionAnswered(questions[i], session.answers[questions[i].id])) {
      indices.push(i);
    }
  }
  return indices;
}

function buildMissingWarningMessage(unansweredIndices) {
  if (unansweredIndices.length === 0) return '';
  if (unansweredIndices.length === 1) {
    return `Il reste 1 question sans réponse (n° ${unansweredIndices[0] + 1}). Veuillez y répondre avant de valider.`;
  }
  return `Il reste ${unansweredIndices.length} questions sans réponse (${unansweredIndices.map((i) => `n° ${i + 1}`).join(', ')}). Veuillez y répondre avant de valider.`;
}

function refreshValidationFeedback(session) {
  if (!session || !session.validationAttempted) return;
  const missing = getUnansweredIndices(session);
  session.unansweredIndices = missing;
  session.warningMessage = buildMissingWarningMessage(missing);
  if (missing.length === 0) {
    session.validationAttempted = false;
  }
}

function startSession(topicObj, levelKey, levelObj) {
  stopTimer();
  remediationSession = null;
  const examMode = progress.examMode === 'chronometre' ? 'chronometre' : 'libre';
  const totalSeconds = DURATION_BY_LEVEL[levelKey] || 600;

  currentSession = {
    topic: topicObj,
    levelKey,
    level: levelObj,
    currentIndex: 0,
    answers: {},
    warningMessage: '',
    validationAttempted: false,
    unansweredIndices: [],
    examMode,
    startedAtMs: Date.now(),
    remainingSeconds: totalSeconds
  };

  headerActions.style.display = 'none';
  drawExam();

  if (examMode === 'chronometre') {
    timerInterval = setInterval(() => {
      if (!currentSession) {
        stopTimer();
        return;
      }
      currentSession.remainingSeconds -= 1;
      const pill = document.getElementById('exam-timer-pill');
      if (pill) {
        pill.textContent = formatTimer(currentSession.remainingSeconds);
        pill.classList.toggle('urgent', currentSession.remainingSeconds <= 60);
      }
      if (currentSession.remainingSeconds <= 0) {
        stopTimer();
        submitExam(true);
      }
    }, 1000);
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function startExam(topicId, levelKey) {
  const topic = topics.find((t) => t.id === topicId);
  if (!topic || !topic.levels[levelKey]) return;
  const bypassLocks = testMode.active && testMode.unlockAll;
  if (!bypassLocks && !isTopicAllowed(progress, topicId)) return;
  if (!bypassLocks && !isLevelUnlocked(progress, topicId, levelKey)) return;
  if (!bypassLocks && !checkRetryCooldownOrNotify(topicId, levelKey)) return;

  const rawLevel = topic.levels[levelKey];
  const drawCount = Math.min(rawLevel.drawCount || 10, rawLevel.questions.length);
  const drawnQuestions = shuffleArray(rawLevel.questions)
    .slice(0, drawCount)
    .map((q) => prepareQuestion(q));

  startSession(topic, levelKey, {
    ...rawLevel,
    questions: drawnQuestions
  });
}

function startTransversalExam() {
  const bypassLocks = testMode.active && testMode.unlockAll;
  if (!bypassLocks && !isTransversalUnlocked(progress, topics)) return;
  if (!bypassLocks && !checkRetryCooldownOrNotify('transversal', 'transversal')) return;

  const TARGET_QUESTIONS = 40;
  const topicCount = topics.length;
  const baseQuota = Math.floor(TARGET_QUESTIONS / topicCount);
  const remainder = TARGET_QUESTIONS % topicCount;
  const shuffledTopics = shuffleArray(topics);

  const pool = [];
  shuffledTopics.forEach((topic, idx) => {
    const quota = baseQuota + (idx < remainder ? 1 : 0);
    const unlockedLevels = ['debutant', 'intermediaire', 'avance'].filter((k) =>
      bypassLocks || isLevelUnlocked(progress, topic.id, k)
    );
    const topicQuestions = unlockedLevels.flatMap((k) =>
      topic.levels[k].questions.map((q) => prepareQuestion(q, topic.shortTitle))
    );
    const picked = shuffleArray(topicQuestions).slice(0, quota);
    pool.push(...picked);
  });

  const finalQuestions = shuffleArray(pool);
  const transversalTopic = {
    id: 'transversal',
    title: 'Examen blanc transversal',
    shortTitle: 'Examen transversal',
    levels: null
  };
  const transversalLevel = {
    label: `Transversal (${finalQuestions.length} questions)`,
    passThreshold: 75,
    questions: finalQuestions
  };

  startSession(transversalTopic, 'transversal', transversalLevel);
}

function handleAnswer(question, optionIndex) {
  if (!currentSession) return;
  if (question.type === 'multiple') {
    const existing = Array.isArray(currentSession.answers[question.id])
      ? [...currentSession.answers[question.id]]
      : [];
    const pos = existing.indexOf(optionIndex);
    if (pos >= 0) existing.splice(pos, 1);
    else existing.push(optionIndex);
    currentSession.answers[question.id] = existing;
  } else {
    currentSession.answers[question.id] = optionIndex;
  }
  if (currentSession.validationAttempted) {
    refreshValidationFeedback(currentSession);
  } else {
    currentSession.warningMessage = '';
  }
  drawExam();
}

function drawExam() {
  renderExam(appRoot, currentSession, {
    onAbort: () => {
      openConfirmModal(
        'Quitter l’examen en cours ?',
        'Vos réponses actuelles pour cette session ne seront pas enregistrées.',
        showDashboard
      );
    },
    onNext: () => {
      const currentQ = currentSession.level.questions[currentSession.currentIndex];
      if (!isQuestionAnswered(currentQ, currentSession.answers[currentQ.id])) {
        return;
      }
      const total = currentSession.level.questions.length;
      if (currentSession.currentIndex < total - 1) {
        currentSession.currentIndex += 1;
        currentSession.warningMessage = '';
        drawExam();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    onAnswer: handleAnswer,
    onSubmit: () => submitExam(false)
  });
}

function logAttemptSilently(payload) {
  fetch('/api/attempts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true
  }).catch(() => {});
}

function submitExam(timedOut = false) {
  if (!currentSession) return;
  const questions = currentSession.level.questions;

  if (!timedOut) {
    const unansweredIndices = getUnansweredIndices(currentSession);
    if (unansweredIndices.length > 0) {
      currentSession.validationAttempted = true;
      currentSession.unansweredIndices = unansweredIndices;
      currentSession.warningMessage = buildMissingWarningMessage(unansweredIndices);
      drawExam();
      const alertEl = appRoot.querySelector('.inline-alert');
      if (alertEl) {
        alertEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }
  }

  stopTimer();
  const durationSeconds = Math.max(1, Math.round((Date.now() - currentSession.startedAtMs) / 1000));

  let correctCount = 0;
  const missedQuestions = [];
  const missedQuestionObjects = [];
  for (const q of questions) {
    if (isQuestionCorrect(q, currentSession.answers[q.id])) {
      correctCount += 1;
    } else {
      missedQuestions.push({
        id: q.id,
        prompt: q.prompt,
        topicTitle: q.topicTitle || currentSession.topic.shortTitle
      });
      missedQuestionObjects.push(q);
    }
  }

  const total = questions.length;
  const scorePercent = Math.round((correctCount / total) * 100);
  const { passedNow, newlyUnlockedLevel } = recordAttempt(
    progress,
    currentSession.topic.id,
    currentSession.levelKey,
    scorePercent,
    currentSession.level.passThreshold
  );

  if (!testMode.active) {
    logAttemptSilently({
      token: authSession?.token || null,
      topicId: currentSession.topic.id,
      topicTitle: currentSession.topic.title,
      levelKey: currentSession.levelKey,
      levelLabel: currentSession.level.label,
      examMode: currentSession.examMode,
      durationSeconds,
      totalQuestions: total,
      correctCount,
      passThreshold: currentSession.level.passThreshold,
      missedQuestions
    });
    syncProgressSilently();
  }

  const finishedSession = currentSession;
  currentSession = null;
  headerActions.style.display = 'flex';

  renderResults(
    appRoot,
    {
      topic: finishedSession.topic,
      levelKey: finishedSession.levelKey,
      level: finishedSession.level,
      answers: finishedSession.answers,
      correctCount,
      total,
      scorePercent,
      passedNow,
      newlyUnlockedLevel,
      durationSeconds,
      timedOut,
      isTestMode: testMode.active,
      missedCount: missedQuestionObjects.length
    },
    {
      onBackHome: showDashboard,
      onStartExam: startExam,
      onStartRemediation: missedQuestionObjects.length > 0 && !passedNow
        ? () => startRemediation(finishedSession, missedQuestionObjects)
        : null,
      onRetry: () => {
        if (finishedSession.levelKey === 'transversal') startTransversalExam();
        else startExam(finishedSession.topic.id, finishedSession.levelKey);
      }
    }
  );
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function startRemediation(finishedSession, missedQuestions) {
  if (!Array.isArray(missedQuestions) || missedQuestions.length === 0) return;
  stopTimer();
  currentSession = null;
  headerActions.style.display = 'none';
  remediationSession = {
    topic: finishedSession.topic,
    levelKey: finishedSession.levelKey,
    level: finishedSession.level,
    phase: 'review',
    items: missedQuestions,
    quizQuestions: [],
    currentIndex: 0,
    currentAnswer: null,
    checked: false,
    masteredIds: [],
    wrongIds: []
  };
  drawRemediation();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function startRemediationQuiz(questionSource) {
  if (!remediationSession) return;
  const prepared = shuffleArray(questionSource).map((raw) => {
    // Re-prepare options cleanly without losing original answer mappings
    const clone = { ...raw };
    if (clone.type === 'multiple') clone.answerIndices = [...(raw.answerIndices || [])];
    return clone;
  });
  remediationSession.phase = 'quiz';
  remediationSession.quizQuestions = prepared;
  remediationSession.currentIndex = 0;
  remediationSession.currentAnswer = null;
  remediationSession.checked = false;
  remediationSession.masteredIds = [];
  remediationSession.wrongIds = [];
  drawRemediation();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function drawRemediation() {
  if (!remediationSession) return;
  renderRemediation(appRoot, remediationSession, {
    onAbort: showDashboard,
    onStartQuiz: () => startRemediationQuiz(remediationSession.items),
    onRetryMissed: () => {
      const remaining = remediationSession.items.filter((q) => remediationSession.wrongIds.includes(q.id));
      startRemediationQuiz(remaining.length > 0 ? remaining : remediationSession.items);
    },
    onAnswer: (question, optionIndex) => {
      if (!remediationSession || remediationSession.checked) return;
      if (question.type === 'multiple') {
        const existing = Array.isArray(remediationSession.currentAnswer)
          ? [...remediationSession.currentAnswer]
          : [];
        const pos = existing.indexOf(optionIndex);
        if (pos >= 0) existing.splice(pos, 1);
        else existing.push(optionIndex);
        remediationSession.currentAnswer = existing;
      } else {
        remediationSession.currentAnswer = optionIndex;
      }
      drawRemediation();
    },
    onCheck: () => {
      if (!remediationSession || remediationSession.checked) return;
      const q = remediationSession.quizQuestions[remediationSession.currentIndex];
      if (!isQuestionAnswered(q, remediationSession.currentAnswer)) return;
      remediationSession.checked = true;
      if (isQuestionCorrect(q, remediationSession.currentAnswer)) {
        if (!remediationSession.masteredIds.includes(q.id)) remediationSession.masteredIds.push(q.id);
      } else if (!remediationSession.wrongIds.includes(q.id)) {
        remediationSession.wrongIds.push(q.id);
      }
      drawRemediation();
    },
    onNext: () => {
      if (!remediationSession || !remediationSession.checked) return;
      if (remediationSession.currentIndex < remediationSession.quizQuestions.length - 1) {
        remediationSession.currentIndex += 1;
        remediationSession.currentAnswer = null;
        remediationSession.checked = false;
      } else {
        remediationSession.phase = 'summary';
      }
      drawRemediation();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    onBackHome: showDashboard,
    onRetryOfficial: () => {
      const targetTopicId = remediationSession.topic.id;
      const targetLevelKey = remediationSession.levelKey;
      remediationSession = null;
      if (targetLevelKey === 'transversal') startTransversalExam();
      else startExam(targetTopicId, targetLevelKey);
    }
  });
}

// Raccourcis clavier pendant l'examen
document.addEventListener('keydown', (e) => {
  if (!currentSession) return;
  if (!modal.classList.contains('hidden') || !authModal.classList.contains('hidden')) return;
  if (e.target && (e.target.tagName === 'INPUT' && e.target.type !== 'radio' && e.target.type !== 'checkbox')) return;

  const question = currentSession.level.questions[currentSession.currentIndex];
  const key = e.key.toLowerCase();
  const keyMap = { '1': 0, 'a': 0, '2': 1, 'b': 1, '3': 2, 'c': 2, '4': 3, 'd': 3 };

  if (key in keyMap) {
    const idx = keyMap[key];
    if (idx < question.options.length) {
      e.preventDefault();
      handleAnswer(question, idx);
    }
  } else if (e.key === 'ArrowRight') {
    if (
      currentSession.currentIndex < currentSession.level.questions.length - 1 &&
      isQuestionAnswered(question, currentSession.answers[question.id])
    ) {
      e.preventDefault();
      currentSession.currentIndex += 1;
      currentSession.warningMessage = '';
      drawExam();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }
});

// Accès restreint (Tuteur)
function openAuthModal() {
  authErrorMsg.classList.add('hidden');
  authErrorMsg.textContent = '';
  authPasswordInput.value = '';
  authModal.classList.remove('hidden');
  setTimeout(() => authPasswordInput.focus(), 50);
}

function closeAuthModal() {
  authModal.classList.add('hidden');
}

async function fetchTutorHistory(password) {
  const res = await fetch('/api/tutor-history', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password })
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Accès refusé.');
  }
  return data.attempts || [];
}

async function fetchTutorLearners(password) {
  const res = await fetch('/api/tutor-learners', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, action: 'list' })
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Impossible de charger la liste des apprenants.');
  }
  return Array.isArray(data.learners) ? data.learners : [];
}

async function updateTutorLearnerAccess(password, payload) {
  const res = await fetch('/api/tutor-learners', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, action: 'update_access', ...payload })
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Impossible de mettre à jour les accès.');
  }
  return data.learner;
}

function ensureSelectedLearner() {
  if (!tutorSession.learners || tutorSession.learners.length === 0) {
    tutorSession.selectedLearnerId = null;
    return;
  }
  const stillExists = tutorSession.learners.some((l) => l.id === tutorSession.selectedLearnerId);
  if (stillExists) return;
  const naomie = tutorSession.learners.find((l) => String(l.username || '').toLowerCase() === 'naomie');
  tutorSession.selectedLearnerId = naomie ? naomie.id : tutorSession.learners[0].id;
}

function replaceLearnerInTutorState(updatedLearner) {
  if (!updatedLearner) return;
  const idx = tutorSession.learners.findIndex((l) => l.id === updatedLearner.id);
  if (idx >= 0) {
    tutorSession.learners[idx] = { ...tutorSession.learners[idx], ...updatedLearner };
  }
  if (authSession?.user?.id === updatedLearner.id && updatedLearner.progress) {
    progress = normalizeProgress(updatedLearner.progress);
    saveProgress(progress);
  }
}

function exportTutorCsv(rows) {
  const headers = ['Date', 'Heure', 'Apprenant', 'Thematique', 'Niveau', 'Mode', 'Duree_sec', 'Bonnes_pct', 'Mauvaises_pct', 'Statut'];
  const lines = [headers.join(';')];
  for (const r of rows) {
    const dt = new Date(r.created_at);
    const dateStr = dt.toLocaleDateString('fr-FR');
    const timeStr = dt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    lines.push([
      dateStr,
      timeStr,
      `"${String(r.learner_name || 'Anonyme').replaceAll('"', '""')}"`,
      `"${String(r.topic_title).replaceAll('"', '""')}"`,
      `"${String(r.level_label).replaceAll('"', '""')}"`,
      r.exam_mode,
      r.duration_seconds,
      r.correct_percent,
      r.wrong_percent,
      r.passed ? 'Valide' : 'Echoue'
    ].join(';'));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `naomie-historique-tuteur-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function drawTutorDashboard() {
  stopTimer();
  currentSession = null;
  remediationSession = null;
  headerActions.style.display = 'none';
  ensureSelectedLearner();
  renderTutorDashboard(appRoot, tutorSession, topics, {
    onSwitchTab: (tab) => {
      tutorSession.activeTab = tab === 'learners' ? 'learners' : 'stats';
      tutorSession.statusMessage = '';
      tutorSession.statusError = '';
      drawTutorDashboard();
    },
    onSelectLearner: (learnerId) => {
      tutorSession.selectedLearnerId = learnerId;
      tutorSession.statusMessage = '';
      tutorSession.statusError = '';
      drawTutorDashboard();
    },
    onSaveLearnerAccess: async (learnerId, adminOverrides) => {
      tutorSession.saving = true;
      tutorSession.statusMessage = '';
      tutorSession.statusError = '';
      drawTutorDashboard();
      try {
        const updated = await updateTutorLearnerAccess(tutorSession.password, {
          learnerId,
          adminOverrides
        });
        replaceLearnerInTutorState(updated);
        tutorSession.statusMessage = `Accès enregistrés pour ${updated.username}.`;
      } catch (err) {
        tutorSession.statusError = err.message;
      } finally {
        tutorSession.saving = false;
        drawTutorDashboard();
      }
    },
    onClearCooldown: async (learnerId, keyOrAll) => {
      tutorSession.saving = true;
      tutorSession.statusMessage = '';
      tutorSession.statusError = '';
      drawTutorDashboard();
      try {
        const clearCooldownKeys = keyOrAll === 'all' ? 'all' : [keyOrAll];
        const updated = await updateTutorLearnerAccess(tutorSession.password, {
          learnerId,
          clearCooldownKeys
        });
        replaceLearnerInTutorState(updated);
        tutorSession.statusMessage = keyOrAll === 'all'
          ? `Tous les délais de 24 h ont été levés pour ${updated.username}.`
          : `Réessai immédiat autorisé pour ${updated.username}.`;
      } catch (err) {
        tutorSession.statusError = err.message;
      } finally {
        tutorSession.saving = false;
        drawTutorDashboard();
      }
    },
    onResetLearnerOverrides: async (learnerId) => {
      tutorSession.saving = true;
      tutorSession.statusMessage = '';
      tutorSession.statusError = '';
      drawTutorDashboard();
      try {
        const updated = await updateTutorLearnerAccess(tutorSession.password, {
          learnerId,
          adminOverrides: createEmptyAdminOverrides()
        });
        replaceLearnerInTutorState(updated);
        tutorSession.statusMessage = `Dérogations réinitialisées pour ${updated.username}.`;
      } catch (err) {
        tutorSession.statusError = err.message;
      } finally {
        tutorSession.saving = false;
        drawTutorDashboard();
      }
    },
    onToggleTestMode: () => {
      if (testMode.active) {
        exitTestMode();
      } else {
        enterTestMode();
      }
    },
    onRefresh: async () => {
      tutorSession.statusMessage = '';
      tutorSession.statusError = '';
      try {
        const [attempts, learners] = await Promise.all([
          fetchTutorHistory(tutorSession.password),
          fetchTutorLearners(tutorSession.password)
        ]);
        tutorSession.attempts = attempts;
        tutorSession.learners = learners;
        ensureSelectedLearner();
        tutorSession.statusMessage = 'Données actualisées.';
        drawTutorDashboard();
      } catch (err) {
        tutorSession.statusError = err.message;
        drawTutorDashboard();
      }
    },
    onExportCsv: exportTutorCsv,
    onFilterChange: (nextFilters) => {
      tutorSession.filters = nextFilters;
      drawTutorDashboard();
    },
    onLogout: () => {
      tutorSession = {
        password: null,
        activeTab: 'stats',
        attempts: [],
        learners: [],
        selectedLearnerId: null,
        statusMessage: '',
        statusError: '',
        saving: false,
        filters: { learnerName: 'all', topicId: 'all', levelKey: 'all' }
      };
      if (testMode.active || (authSession && authSession.user)) {
        showDashboard();
      } else {
        showAuthScreen();
      }
    }
  }, {
    isTestModeActive: testMode.active
  });
}

btnRestricted.addEventListener('click', () => {
  if (tutorSession.password) {
    drawTutorDashboard();
  } else {
    openAuthModal();
  }
});

authCancel.addEventListener('click', closeAuthModal);

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const pwd = authPasswordInput.value;
  authErrorMsg.classList.add('hidden');
  try {
    const [attempts, learners] = await Promise.all([
      fetchTutorHistory(pwd),
      fetchTutorLearners(pwd)
    ]);
    tutorSession.password = pwd;
    tutorSession.attempts = attempts;
    tutorSession.learners = learners;
    tutorSession.statusMessage = '';
    tutorSession.statusError = '';
    ensureSelectedLearner();
    closeAuthModal();
    drawTutorDashboard();
  } catch (err) {
    authErrorMsg.textContent = err.message;
    authErrorMsg.classList.remove('hidden');
  }
});

btnExport.addEventListener('click', () => {
  exportProgressJson(progress);
});

inputImport.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    progress = importProgressJson(text);
    syncProgressSilently();
    showDashboard();
  } catch (err) {
    alert(`Erreur d'importation : ${err.message}`);
  } finally {
    inputImport.value = '';
  }
});

btnReset.addEventListener('click', () => {
  openConfirmModal(
    'Réinitialiser toute la progression ?',
    'Tous vos scores et niveaux débloqués seront effacés sur cet appareil.',
    () => {
      progress = resetProgress();
      syncProgressSilently();
      showDashboard();
    }
  );
});

btnLogoutLearner.addEventListener('click', () => {
  authSession = null;
  clearAuthSession();
  setActiveStorageUser('guest');
  progress = createEmptyProgress();
  showAuthScreen();
});

btnExitTestMode.addEventListener('click', exitTestMode);

testModeUnlockCheckbox.addEventListener('change', (e) => {
  testMode.unlockAll = Boolean(e.target.checked);
  saveTestModeState(testMode);
  if (!currentSession) {
    showDashboard();
  }
});

async function init() {
  try {
    topics = await loadTopics();
    testMode = loadTestModeState();

    if (testMode.active) {
      setStoragePersist(false);
      progress = createEmptyProgress();
      showDashboard();
      return;
    }

    const saved = loadAuthSession();
    if (saved && saved.token) {
      try {
        const res = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'me', token: saved.token })
        });
        if (res.ok) {
          const data = await res.json();
          authSession = { token: saved.token, user: data.user };
          saveAuthSession(saved.token, data.user);
          setActiveStorageUser(data.user.id);
          setStoragePersist(true);
          progress = normalizeProgress(data.progress);
          saveProgress(progress);
          showDashboard();
          return;
        }
      } catch {
        // Fallback to auth screen if session check fails
      }
      clearAuthSession();
    }

    showAuthScreen();
  } catch (err) {
    appRoot.innerHTML = `
      <div class="inline-alert" role="alert">
        <strong>Erreur de chargement :</strong> ${escapeHtml(err.message)}
      </div>
    `;
  }
}

init();
