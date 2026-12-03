import {
  loadProgress,
  resetProgress,
  isLevelUnlocked,
  recordAttempt,
  exportProgressJson,
  importProgressJson
} from './storage.js';
import { renderDashboard, renderExam, renderResults, escapeHtml } from './ui.js';

const appRoot = document.getElementById('app-root');
const headerActions = document.getElementById('header-actions');
const btnExport = document.getElementById('btn-export-progress');
const inputImport = document.getElementById('input-import-progress');
const btnReset = document.getElementById('btn-reset-progress');

const modal = document.getElementById('confirm-modal');
const modalTitle = document.getElementById('modal-title');
const modalText = document.getElementById('modal-text');
const modalCancel = document.getElementById('modal-cancel');
const modalConfirm = document.getElementById('modal-confirm');

let topics = [];
let progress = loadProgress();
let currentSession = null;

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

async function loadTopics() {
  const indexRes = await fetch('./data/topics/index.json');
  if (!indexRes.ok) throw new Error('Impossible de charger le registre des thématiques.');
  const indexData = await indexRes.json();

  const sortedRefs = [...indexData.topics].sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  const loaded = await Promise.all(
    sortedRefs.map(async (entry) => {
      const res = await fetch(entry.file);
      if (!res.ok) throw new Error(`Impossible de charger ${entry.file}`);
      return res.json();
    })
  );
  return loaded;
}

function showDashboard() {
  currentSession = null;
  headerActions.style.display = 'flex';
  renderDashboard(appRoot, topics, progress, {
    onStartExam: startExam
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function startExam(topicId, levelKey) {
  const topic = topics.find((t) => t.id === topicId);
  if (!topic || !topic.levels[levelKey]) return;
  if (!isLevelUnlocked(progress, topicId, levelKey)) return;

  currentSession = {
    topic,
    levelKey,
    level: topic.levels[levelKey],
    currentIndex: 0,
    answers: {},
    warningMessage: ''
  };

  headerActions.style.display = 'none';
  drawExam();
  window.scrollTo({ top: 0, behavior: 'smooth' });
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
    onPrev: () => {
      if (currentSession.currentIndex > 0) {
        currentSession.currentIndex -= 1;
        currentSession.warningMessage = '';
        drawExam();
      }
    },
    onNext: () => {
      const total = currentSession.level.questions.length;
      if (currentSession.currentIndex < total - 1) {
        currentSession.currentIndex += 1;
        currentSession.warningMessage = '';
        drawExam();
      }
    },
    onJump: (index) => {
      currentSession.currentIndex = index;
      currentSession.warningMessage = '';
      drawExam();
    },
    onAnswer: (questionId, optionIndex) => {
      currentSession.answers[questionId] = optionIndex;
      currentSession.warningMessage = '';
      drawExam();
    },
    onSubmit: submitExam
  });
}

function submitExam() {
  const questions = currentSession.level.questions;
  const unanswered = questions.filter((q) => currentSession.answers[q.id] === undefined);

  if (unanswered.length > 0) {
    currentSession.warningMessage = `Il reste ${unanswered.length} question(s) sans réponse. Veuillez répondre à toutes les questions avant de valider.`;
    drawExam();
    return;
  }

  let correctCount = 0;
  for (const q of questions) {
    if (currentSession.answers[q.id] === q.answerIndex) {
      correctCount += 1;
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

  headerActions.style.display = 'flex';
  renderResults(
    appRoot,
    {
      topic: currentSession.topic,
      levelKey: currentSession.levelKey,
      level: currentSession.level,
      answers: currentSession.answers,
      correctCount,
      total,
      scorePercent,
      passedNow,
      newlyUnlockedLevel
    },
    {
      onBackHome: showDashboard,
      onStartExam: startExam
    }
  );
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

btnExport.addEventListener('click', () => {
  exportProgressJson(progress);
});

inputImport.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    progress = importProgressJson(text);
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
      showDashboard();
    }
  );
});

async function init() {
  try {
    topics = await loadTopics();
    showDashboard();
  } catch (err) {
    appRoot.innerHTML = `
      <div class="inline-alert" role="alert">
        <strong>Erreur de chargement :</strong> ${escapeHtml(err.message)}
      </div>
    `;
  }
}

init();
