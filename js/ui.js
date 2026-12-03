import {
  LEVEL_ORDER,
  getLevelState,
  isLevelUnlocked,
  computeGlobalStats
} from './storage.js';

const LETTERS = ['A', 'B', 'C', 'D'];

export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getLockHint(levelKey) {
  if (levelKey === 'intermediaire') {
    return 'Validez le niveau Débutant (≥ 70 %) pour débloquer';
  }
  if (levelKey === 'avance') {
    return 'Validez le niveau Intermédiaire (≥ 75 %) pour débloquer';
  }
  return '';
}

/**
 * Affiche le tableau de bord principal avec toutes les thématiques et niveaux.
 */
export function renderDashboard(root, topics, progress, handlers) {
  const stats = computeGlobalStats(progress, topics);

  const topicCardsHtml = topics.map((topic) => {
    const levelsHtml = LEVEL_ORDER.map((levelKey) => {
      const level = topic.levels[levelKey];
      const unlocked = isLevelUnlocked(progress, topic.id, levelKey);
      const state = getLevelState(progress, topic.id, levelKey);

      let rowClass = 'level-row';
      let pillClass = 'available';
      let pillText = 'Disponible';
      let metaText = `${level.questions.length} questions · Seuil ${level.passThreshold} % · ~${level.durationHint}`;
      let buttonHtml = '';

      if (state.passed) {
        rowClass += ' passed';
        pillClass = 'passed';
        pillText = `Validé (${state.bestScore} %)`;
      } else if (!unlocked) {
        rowClass += ' locked';
        pillClass = 'locked';
        pillText = 'Verrouillé';
        metaText = getLockHint(levelKey);
      } else if (state.bestScore !== null) {
        metaText = `Meilleur score : ${state.bestScore} % (requis : ${level.passThreshold} %) · ${level.questions.length} questions`;
      }

      if (unlocked) {
        const btnLabel = state.passed ? 'Repasser' : (state.attempts > 0 ? 'Réessayer' : 'Commencer');
        const btnClass = state.passed ? 'btn btn-outline btn-sm' : 'btn btn-primary btn-sm';
        buttonHtml = `
          <button type="button" class="${btnClass}" data-action="start-exam" data-topic="${escapeHtml(topic.id)}" data-level="${escapeHtml(levelKey)}">
            ${btnLabel}
          </button>
        `;
      } else {
        buttonHtml = `
          <button type="button" class="btn btn-outline btn-sm" disabled aria-label="Niveau verrouillé">
            &#128274; Verrouillé
          </button>
        `;
      }

      return `
        <div class="${rowClass}">
          <div class="level-info">
            <div class="level-name-line">
              <span class="level-name">${escapeHtml(level.label)}</span>
              <span class="status-pill ${pillClass}">${escapeHtml(pillText)}</span>
            </div>
            <span class="level-meta">${escapeHtml(metaText)}</span>
          </div>
          <div>${buttonHtml}</div>
        </div>
      `;
    }).join('');

    return `
      <article class="topic-card">
        <div class="topic-card-header">
          <div class="topic-badge">${escapeHtml(topic.badge)}</div>
          <h3 class="topic-title">${escapeHtml(topic.title)}</h3>
        </div>
        <div class="topic-card-body">
          <p class="topic-desc">${escapeHtml(topic.description)}</p>
          <div class="topic-source">Référence : ${escapeHtml(topic.sourceRef)}</div>
          <div class="levels-list">
            ${levelsHtml}
          </div>
        </div>
      </article>
    `;
  }).join('');

  root.innerHTML = `
    <section class="overview-panel" aria-label="Progression générale">
      <div>
        <p class="overview-quote">
          <strong>Règle de progression :</strong> chaque thématique comporte trois paliers de difficulté croissante.
        </p>
        <p class="overview-rule">
          Le niveau <strong>Débutant</strong> est ouvert dès le départ. Réussir un palier débloque automatiquement le palier supérieur dans la même thématique (<strong>Intermédiaire</strong> puis <strong>Avancé</strong>).
        </p>
      </div>
      <div class="overview-stats">
        <div class="stats-row">
          <span class="stats-label">Niveaux validés</span>
          <span class="stats-value">${stats.passedCount} / ${stats.totalLevels}</span>
        </div>
        <div class="progress-track" role="progressbar" aria-valuenow="${stats.percent}" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-fill ${stats.percent === 100 ? 'success' : ''}" style="width: ${stats.percent}%"></div>
        </div>
      </div>
    </section>

    <h2 class="section-heading">
      <span>Thématiques d'examen</span>
      <span class="section-meta">${topics.length} thématiques · ${topics.length * 30} questions</span>
    </h2>

    <section class="topics-grid">
      ${topicCardsHtml}
    </section>
  `;

  root.querySelectorAll('[data-action="start-exam"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handlers.onStartExam(btn.dataset.topic, btn.dataset.level);
    });
  });
}

/**
 * Affiche la vue d'examen (question active, navigation, soumission).
 */
export function renderExam(root, session, handlers) {
  const { topic, levelKey, level, currentIndex, answers, warningMessage } = session;
  const questions = level.questions;
  const total = questions.length;
  const question = questions[currentIndex];
  const answeredCount = Object.keys(answers).length;
  const progressPercent = Math.round(((currentIndex + 1) / total) * 100);

  const dotsHtml = questions.map((q, idx) => {
    const classes = ['q-dot'];
    if (answers[q.id] !== undefined) classes.push('answered');
    if (idx === currentIndex) classes.push('current');
    return `<button type="button" class="${classes.join(' ')}" data-action="jump" data-index="${idx}" title="Question ${idx + 1}">${idx + 1}</button>`;
  }).join('');

  const optionsHtml = question.options.map((opt, idx) => {
    const selected = answers[question.id] === idx;
    return `
      <label class="option-item ${selected ? 'selected' : ''}">
        <input type="radio" name="q-${escapeHtml(question.id)}" value="${idx}" ${selected ? 'checked' : ''}>
        <span class="option-letter">${LETTERS[idx]}.</span>
        <span>${escapeHtml(opt)}</span>
      </label>
    `;
  }).join('');

  const alertHtml = warningMessage
    ? `<div class="inline-alert" role="alert">${escapeHtml(warningMessage)}</div>`
    : '';

  root.innerHTML = `
    <section class="exam-shell">
      <div class="exam-topbar">
        <div>
          <span class="doc-badge">${escapeHtml(topic.shortTitle)} · NIVEAU ${escapeHtml(level.label.toUpperCase())}</span>
          <h2 class="exam-title">Évaluation — ${escapeHtml(topic.title)}</h2>
          <p class="exam-sub">Seuil de validation : ${level.passThreshold} % · ${answeredCount} / ${total} réponse(s) enregistrée(s)</p>
        </div>
        <button type="button" class="btn btn-outline btn-sm" data-action="abort-exam">
          Retour aux thématiques
        </button>
      </div>

      <div class="exam-progress-wrap">
        <div class="exam-progress-label">
          <span>Question ${currentIndex + 1} sur ${total}</span>
          <span>${progressPercent} %</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${progressPercent}%"></div>
        </div>
      </div>

      <div class="question-dots" aria-label="Navigation rapide entre questions">
        ${dotsHtml}
      </div>

      ${alertHtml}

      <div class="question-card">
        <h3 class="question-prompt">${currentIndex + 1}. ${escapeHtml(question.prompt)}</h3>
        <div class="options-list">
          ${optionsHtml}
        </div>
      </div>

      <div class="exam-nav">
        <button type="button" class="btn btn-outline" data-action="prev" ${currentIndex === 0 ? 'disabled' : ''}>
          ← Précédent
        </button>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          ${currentIndex < total - 1
            ? `<button type="button" class="btn btn-primary" data-action="next">Suivant →</button>`
            : `<button type="button" class="btn btn-primary" data-action="submit">Valider et corriger l'examen</button>`
          }
        </div>
      </div>
    </section>
  `;

  root.querySelector('[data-action="abort-exam"]').addEventListener('click', handlers.onAbort);
  root.querySelector('[data-action="prev"]').addEventListener('click', handlers.onPrev);

  const nextBtn = root.querySelector('[data-action="next"]');
  if (nextBtn) nextBtn.addEventListener('click', handlers.onNext);

  const submitBtn = root.querySelector('[data-action="submit"]');
  if (submitBtn) submitBtn.addEventListener('click', handlers.onSubmit);

  root.querySelectorAll('[data-action="jump"]').forEach((dot) => {
    dot.addEventListener('click', () => {
      handlers.onJump(Number(dot.dataset.index));
    });
  });

  root.querySelectorAll(`input[name="q-${CSS.escape(question.id)}"]`).forEach((radio) => {
    radio.addEventListener('change', (e) => {
      handlers.onAnswer(question.id, Number(e.target.value));
    });
  });
}

/**
 * Affiche l'écran des résultats avec correction détaillée question par question.
 */
export function renderResults(root, outcome, handlers) {
  const { topic, levelKey, level, answers, correctCount, total, scorePercent, passedNow, newlyUnlockedLevel } = outcome;

  let unlockBanner = '';
  if (newlyUnlockedLevel) {
    const nextLabel = topic.levels[newlyUnlockedLevel]?.label || newlyUnlockedLevel;
    unlockBanner = `
      <div class="unlock-notice">
        Nouveau palier débloqué : le niveau « ${escapeHtml(nextLabel)} » de cette thématique est désormais accessible.
      </div>
    `;
  }

  const nextLevelKey = levelKey === 'debutant' ? 'intermediaire' : (levelKey === 'intermediaire' ? 'avance' : null);
  const canStartNext = passedNow && nextLevelKey && topic.levels[nextLevelKey];

  const reviewHtml = level.questions.map((q, idx) => {
    const userChoice = answers[q.id];
    const isCorrect = userChoice === q.answerIndex;
    const userText = userChoice !== undefined ? `${LETTERS[userChoice]}. ${q.options[userChoice]}` : 'Aucune réponse';
    const correctText = `${LETTERS[q.answerIndex]}. ${q.options[q.answerIndex]}`;

    return `
      <div class="review-card ${isCorrect ? 'correct' : 'wrong'}">
        <p class="review-q-title">${idx + 1}. ${escapeHtml(q.prompt)}</p>
        <p class="review-answer-row">
          <strong>Votre réponse :</strong> ${escapeHtml(userText)}
          ${isCorrect ? '✓' : '✗'}
        </p>
        ${!isCorrect ? `<p class="review-answer-row"><strong>Bonne réponse :</strong> ${escapeHtml(correctText)}</p>` : ''}
        <div class="review-explanation">
          <strong>Explication :</strong> ${escapeHtml(q.explanation)}
        </div>
      </div>
    `;
  }).join('');

  root.innerHTML = `
    <section class="exam-shell">
      <div class="result-banner ${passedNow ? 'passed' : 'failed'}">
        <div class="result-score-line">
          <h2 class="result-title">
            ${passedNow ? 'Niveau validé !' : 'Niveau non validé — À retravailler'}
          </h2>
          <span class="result-score">${scorePercent} % (${correctCount}/${total})</span>
        </div>
        <p style="margin:0; font-size:14px;">
          Thématique : <strong>${escapeHtml(topic.title)}</strong> · Niveau <strong>${escapeHtml(level.label)}</strong> (seuil requis : ${level.passThreshold} %).
        </p>
        ${unlockBanner}
      </div>

      <div class="exam-nav" style="margin-bottom: 18px;">
        <button type="button" class="btn btn-outline" data-action="back-home">
          ← Retour au tableau de bord
        </button>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button type="button" class="btn btn-outline" data-action="retry-level">
            Repasser ce niveau
          </button>
          ${canStartNext ? `
            <button type="button" class="btn btn-primary" data-action="next-level" data-level="${escapeHtml(nextLevelKey)}">
              Passer au niveau ${escapeHtml(topic.levels[nextLevelKey].label)} →
            </button>
          ` : ''}
        </div>
      </div>

      <h3 class="section-heading" style="font-size:17px;">Correction détaillée</h3>
      <div class="review-list">
        ${reviewHtml}
      </div>
    </section>
  `;

  root.querySelector('[data-action="back-home"]').addEventListener('click', handlers.onBackHome);
  root.querySelector('[data-action="retry-level"]').addEventListener('click', () => handlers.onStartExam(topic.id, levelKey));

  const nextLevelBtn = root.querySelector('[data-action="next-level"]');
  if (nextLevelBtn) {
    nextLevelBtn.addEventListener('click', () => handlers.onStartExam(topic.id, nextLevelBtn.dataset.level));
  }
}
