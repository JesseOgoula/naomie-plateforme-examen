import {
  LEVEL_ORDER,
  getLevelState,
  getRetryCooldown,
  formatCooldownRemaining,
  isLevelUnlocked,
  isTransversalUnlocked,
  getTransversalProgress,
  computeGlobalStats
} from './storage.js';

const LETTERS = ['A', 'B', 'C', 'D'];

const LOCK_ICON_SVG = `<svg class="lock-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>`;

const CHEVRON_ICON_SVG = `<svg class="custom-select-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>`;

const EYE_ICON_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;

const EYE_OFF_ICON_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;

let customSelectListenersBound = false;

function closeAllCustomSelects(exceptEl = null) {
  document.querySelectorAll('.custom-select.open').forEach((el) => {
    if (el === exceptEl) return;
    el.classList.remove('open');
    const trigger = el.querySelector('.custom-select-trigger');
    const menu = el.querySelector('.custom-select-menu');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (menu) menu.hidden = true;
  });
}

function ensureCustomSelectGlobalListeners() {
  if (customSelectListenersBound) return;
  customSelectListenersBound = true;
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.custom-select')) {
      closeAllCustomSelects();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllCustomSelects();
    }
  });
}

function renderCustomSelect(id, ariaLabel, options, selectedValue) {
  const current = options.find((opt) => opt.value === selectedValue) || options[0];
  return `
    <div class="custom-select" id="${escapeHtml(id)}">
      <button type="button" class="custom-select-trigger" aria-label="${escapeHtml(ariaLabel)}" aria-haspopup="listbox" aria-expanded="false">
        <span class="custom-select-value">${escapeHtml(current ? current.label : '')}</span>
        ${CHEVRON_ICON_SVG}
      </button>
      <div class="custom-select-menu" role="listbox" aria-label="${escapeHtml(ariaLabel)}" hidden>
        ${options.map((opt) => {
          const isSelected = opt.value === (current ? current.value : '');
          return `
            <button type="button" class="custom-select-option ${isSelected ? 'selected' : ''}" role="option" aria-selected="${isSelected ? 'true' : 'false'}" data-value="${escapeHtml(opt.value)}">
              <span>${escapeHtml(opt.label)}</span>
              ${isSelected ? '<span aria-hidden="true">&#10003;</span>' : ''}
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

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

export function formatTimer(seconds) {
  const safe = Math.max(0, Math.floor(seconds));
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function isQuestionAnswered(question, answerValue) {
  if (question.type === 'multiple') {
    return Array.isArray(answerValue) && answerValue.length > 0;
  }
  return answerValue !== undefined && answerValue !== null;
}

export function isQuestionCorrect(question, answerValue) {
  if (question.type === 'multiple') {
    const expected = [...(question.answerIndices || [])].sort((a, b) => a - b);
    const chosen = Array.isArray(answerValue) ? [...answerValue].sort((a, b) => a - b) : [];
    return expected.length === chosen.length && expected.every((v, i) => v === chosen[i]);
  }
  return answerValue === question.answerIndex;
}

export function renderAuthView(root, initialTab = 'login', errorMessage = '', handlers = {}) {
  let activeTab = initialTab === 'register' ? 'register' : 'login';

  const draw = (errText = '') => {
    const isRegister = activeTab === 'register';
    root.innerHTML = `
      <section class="auth-screen">
        <div class="auth-card">
          <h2 class="auth-card-title">${isRegister ? 'Créer un compte' : 'Connexion apprenante'}</h2>
          <p class="auth-card-sub">
            ${isRegister
              ? 'Choisissez votre nom et un mot de passe pour sauvegarder votre progression et vos résultats.'
              : 'Connectez-vous avec votre nom et votre mot de passe pour retrouver votre parcours.'}
          </p>

          <div class="auth-tabs" role="tablist">
            <button type="button" class="auth-tab ${!isRegister ? 'active' : ''}" data-tab="login" role="tab" aria-selected="${!isRegister}">
              Se connecter
            </button>
            <button type="button" class="auth-tab ${isRegister ? 'active' : ''}" data-tab="register" role="tab" aria-selected="${isRegister}">
              Créer un compte
            </button>
          </div>

          <form id="learner-auth-form">
            <div class="form-group">
              <label class="form-label" for="learner-username">Nom complet ou identifiant</label>
              <input type="text" id="learner-username" class="text-input" placeholder="Ex. Naomie" minlength="2" maxlength="60" autocomplete="username" required>
            </div>
            <div class="form-group">
              <label class="form-label" for="learner-password">Mot de passe</label>
              <div class="password-field">
                <input type="password" id="learner-password" class="text-input" placeholder="${isRegister ? 'Minimum 4 caractères' : 'Votre mot de passe'}" minlength="4" maxlength="128" autocomplete="${isRegister ? 'new-password' : 'current-password'}" required>
                <button type="button" class="password-toggle" id="toggle-learner-password" aria-label="Afficher le mot de passe" aria-pressed="false" title="Afficher le mot de passe">
                  ${EYE_ICON_SVG}
                </button>
              </div>
            </div>
            <p class="auth-error ${errText ? '' : 'hidden'}" id="learner-auth-error">${escapeHtml(errText)}</p>
            <div style="margin-top: 16px;">
              <button type="submit" class="btn btn-primary" style="width: 100%;" id="learner-auth-submit">
                ${isRegister ? 'Créer mon compte' : 'Se connecter'}
              </button>
            </div>
          </form>
        </div>
      </section>
    `;

    root.querySelectorAll('.auth-tab').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        activeTab = tabBtn.dataset.tab;
        draw('');
      });
    });

    const form = root.querySelector('#learner-auth-form');
    const errEl = root.querySelector('#learner-auth-error');
    const submitBtn = root.querySelector('#learner-auth-submit');
    const passwordInput = root.querySelector('#learner-password');
    const togglePasswordBtn = root.querySelector('#toggle-learner-password');

    togglePasswordBtn.addEventListener('click', () => {
      const show = passwordInput.type === 'password';
      passwordInput.type = show ? 'text' : 'password';
      togglePasswordBtn.innerHTML = show ? EYE_OFF_ICON_SVG : EYE_ICON_SVG;
      togglePasswordBtn.setAttribute('aria-pressed', show ? 'true' : 'false');
      const label = show ? 'Masquer le mot de passe' : 'Afficher le mot de passe';
      togglePasswordBtn.setAttribute('aria-label', label);
      togglePasswordBtn.setAttribute('title', label);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = root.querySelector('#learner-username').value.trim();
      const password = root.querySelector('#learner-password').value;
      errEl.classList.add('hidden');
      submitBtn.disabled = true;
      try {
        await handlers.onSubmit(activeTab, username, password);
      } catch (err) {
        errEl.textContent = err.message || 'Une erreur est survenue.';
        errEl.classList.remove('hidden');
        submitBtn.disabled = false;
      }
    });
  };

  draw(errorMessage);
}

export function renderDashboard(root, topics, progress, handlers, options = {}) {
  const unlockAll = Boolean(options.unlockAll);
  const stats = computeGlobalStats(progress, topics);
  const examMode = progress.examMode === 'chronometre' ? 'chronometre' : 'libre';
  const totalBankCount = topics.reduce(
    (sum, t) => sum + LEVEL_ORDER.reduce((s, k) => s + t.levels[k].questions.length, 0),
    0
  );

  const topicCardsHtml = topics.map((topic) => {
    const levelsHtml = LEVEL_ORDER.map((levelKey) => {
      const level = topic.levels[levelKey];
      const drawCount = level.drawCount || level.questions.length;
      const unlocked = unlockAll || isLevelUnlocked(progress, topic.id, levelKey);
      const state = getLevelState(progress, topic.id, levelKey);

      let rowClass = 'level-row';
      let pillClass = 'available';
      let pillText = 'Disponible';
      let metaText = `${drawCount} questions tirées (banque ${level.questions.length}) · Seuil ${level.passThreshold} % · ~${level.durationHint}`;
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
      } else {
        const cooldown = unlockAll ? { active: false } : getRetryCooldown(progress, topic.id, levelKey);
        if (cooldown.active) {
          metaText = `Meilleur score : ${state.bestScore} % (requis : ${level.passThreshold} %) · Nouvelle tentative dans ${formatCooldownRemaining(cooldown.remainingMs)}`;
        } else if (state.bestScore !== null) {
          metaText = `Meilleur score : ${state.bestScore} % (requis : ${level.passThreshold} %) · ${drawCount} questions`;
        }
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
            ${LOCK_ICON_SVG} Verrouillé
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

  const transUnlocked = unlockAll || isTransversalUnlocked(progress, topics);
  const transProg = getTransversalProgress(progress, topics);
  const transState = getLevelState(progress, 'transversal', 'transversal');
  let transRowClass = 'level-row';
  let transPillClass = 'locked';
  let transPillText = 'Verrouillé';
  let transMeta = `Validez les niveaux Débutant et Intermédiaire de toutes les thématiques (${transProg.completed}/${transProg.required} paliers validés) pour débloquer`;
  let transBtn = `<button type="button" class="btn btn-outline btn-sm" disabled>${LOCK_ICON_SVG} Verrouillé</button>`;

  if (!transUnlocked) {
    transRowClass += ' locked';
    if (transState.bestScore !== null) {
      transMeta += ` · Ancien meilleur score : ${transState.bestScore} %`;
    }
  } else if (transState.passed) {
    transRowClass += ' passed';
    transPillClass = 'passed';
    transPillText = `Validé (${transState.bestScore} %)`;
    transMeta = `40 questions transversales mélangées · Seuil 75 % · 1 h 00`;
    transBtn = `<button type="button" class="btn btn-outline btn-sm" data-action="start-transversal">Repasser</button>`;
  } else {
    const transCooldown = unlockAll ? { active: false } : getRetryCooldown(progress, 'transversal', 'transversal');
    transPillClass = 'available';
    transPillText = 'Disponible';
    if (transCooldown.active) {
      transMeta = `Meilleur score : ${transState.bestScore} % (requis : 75 %) · Nouvelle tentative dans ${formatCooldownRemaining(transCooldown.remainingMs)}`;
    } else {
      transMeta = transState.bestScore !== null
        ? `Meilleur score : ${transState.bestScore} % (requis : 75 %) · 40 questions · 1 h 00`
        : '40 questions aléatoires réparties sur toutes les thématiques · Seuil 75 % · 1 h 00';
    }
    transBtn = `<button type="button" class="btn btn-primary btn-sm" data-action="start-transversal">${transState.attempts > 0 ? 'Réessayer' : 'Commencer'}</button>`;
  }

  root.innerHTML = `
    <section class="overview-panel" aria-label="Progression générale">
      <div>
        <p class="overview-quote">
          <strong>Règle de progression :</strong> chaque thématique comporte trois paliers de difficulté croissante avec tirage aléatoire des questions et des réponses.
        </p>
        <p class="overview-rule">
          Le niveau <strong>Débutant</strong> est ouvert dès le départ. Réussir un palier débloque le palier supérieur dans la même thématique (<strong>Intermédiaire</strong> puis <strong>Avancé</strong>).
        </p>
      </div>
      <div class="overview-right">
        <div class="overview-stats">
          <div class="stats-row">
            <span class="stats-label">Niveaux validés</span>
            <span class="stats-value">${stats.passedCount} / ${stats.totalLevels}</span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuenow="${stats.percent}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-fill ${stats.percent === 100 ? 'success' : ''}" style="width: ${stats.percent}%"></div>
          </div>
        </div>
        <div class="mode-bar">
          <span class="mode-label">Mode d'examen</span>
          <div class="mode-segmented" role="group" aria-label="Mode d'examen">
            <button type="button" class="mode-btn ${examMode === 'libre' ? 'active' : ''}" data-action="set-mode" data-mode="libre">Entraînement libre</button>
            <button type="button" class="mode-btn ${examMode === 'chronometre' ? 'active' : ''}" data-action="set-mode" data-mode="chronometre">Chronométré</button>
          </div>
        </div>
      </div>
    </section>

    <h2 class="section-heading">
      <span>Thématiques d'examen</span>
      <span class="section-meta">${topics.length} thématiques · ${totalBankCount} questions en banque</span>
    </h2>

    <section class="topics-grid">
      ${topicCardsHtml}
    </section>

    <article class="topic-card transversal-card">
      <div class="topic-card-header">
        <div class="topic-badge">ÉPREUVE SYNTHÈSE · TOUTES THÉMATIQUES</div>
        <h3 class="topic-title">Examen blanc transversal</h3>
      </div>
      <div class="topic-card-body">
        <p class="topic-desc">Simulation complète tirant 40 questions aléatoires réparties équitablement sur l'ensemble des thématiques (sur les niveaux que vous avez débloqués), incluant QCU, QCM multi-réponses et Vrai/Faux.</p>
        <div class="${transRowClass}">
          <div class="level-info">
            <div class="level-name-line">
              <span class="level-name">Épreuve transversale (40 questions · 1 h)</span>
              <span class="status-pill ${transPillClass}">${escapeHtml(transPillText)}</span>
            </div>
            <span class="level-meta">${escapeHtml(transMeta)}</span>
          </div>
          <div>${transBtn}</div>
        </div>
      </div>
    </article>
  `;

  root.querySelectorAll('[data-action="start-exam"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handlers.onStartExam(btn.dataset.topic, btn.dataset.level);
    });
  });

  const transAction = root.querySelector('[data-action="start-transversal"]');
  if (transAction) {
    transAction.addEventListener('click', handlers.onStartTransversal);
  }

  root.querySelectorAll('[data-action="set-mode"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handlers.onChangeMode(btn.dataset.mode);
    });
  });
}

export function renderExam(root, session, handlers) {
  const {
    topic,
    level,
    currentIndex,
    answers,
    warningMessage,
    validationAttempted = false,
    unansweredIndices = [],
    examMode,
    remainingSeconds
  } = session;
  const questions = level.questions;
  const total = questions.length;
  const question = questions[currentIndex];
  const answeredCount = questions.filter((q) => isQuestionAnswered(q, answers[q.id])).length;
  const missingCount = total - answeredCount;
  const progressPercent = Math.round(((currentIndex + 1) / total) * 100);

  const dotsHtml = questions.map((q, idx) => {
    const answered = isQuestionAnswered(q, answers[q.id]);
    const classes = ['q-dot'];
    if (answered) classes.push('answered');
    else if (validationAttempted) classes.push('missing');
    if (idx === currentIndex) classes.push('current');
    const dotTitle = answered
      ? `Question ${idx + 1} — répondue`
      : (validationAttempted ? `Question ${idx + 1} — sans réponse` : `Question ${idx + 1}`);
    return `<button type="button" class="${classes.join(' ')}" data-action="jump" data-index="${idx}" title="${dotTitle}">${idx + 1}</button>`;
  }).join('');

  const isMultiple = question.type === 'multiple';
  const isTrueFalse = question.type === 'truefalse';
  const typeLabel = isMultiple ? 'Choix multiples (plusieurs réponses)' : (isTrueFalse ? 'Vrai ou Faux' : 'Choix unique');

  const optionsHtml = question.options.map((opt, idx) => {
    const selected = isMultiple
      ? Array.isArray(answers[question.id]) && answers[question.id].includes(idx)
      : answers[question.id] === idx;
    const inputType = isMultiple ? 'checkbox' : 'radio';

    return `
      <label class="option-item ${selected ? 'selected' : ''}">
        <input type="${inputType}" name="q-${escapeHtml(question.id)}" value="${idx}" ${selected ? 'checked' : ''}>
        <span class="option-letter">${LETTERS[idx]}.</span>
        <span>${escapeHtml(opt)}</span>
      </label>
    `;
  }).join('');

  let alertActionsHtml = '';
  if (unansweredIndices.length > 0) {
    if (unansweredIndices.length > 8) {
      const firstIdx = unansweredIndices[0];
      const previewButtons = unansweredIndices
        .slice(0, 6)
        .map((idx) => `<button type="button" class="btn-missing-jump" data-action="jump" data-index="${idx}">Question ${idx + 1}</button>`)
        .join('');
      alertActionsHtml = `
        <div class="inline-alert-actions">
          <button type="button" class="btn-missing-jump" data-action="jump" data-index="${firstIdx}">Aller à la première manquante (Q${firstIdx + 1})</button>
          ${previewButtons}
          <span class="inline-alert-more">+ ${unansweredIndices.length - 6} autre(s)</span>
        </div>
      `;
    } else {
      const buttons = unansweredIndices
        .map((idx) => `<button type="button" class="btn-missing-jump" data-action="jump" data-index="${idx}">Question ${idx + 1}</button>`)
        .join('');
      alertActionsHtml = `<div class="inline-alert-actions">${buttons}</div>`;
    }
  }

  const alertHtml = warningMessage
    ? `<div class="inline-alert inline-alert-danger" role="alert"><div class="inline-alert-body"><div><strong>Validation impossible :</strong> ${escapeHtml(warningMessage)}</div>${alertActionsHtml}</div></div>`
    : '';

  const timerHtml = examMode === 'chronometre'
    ? `<span class="timer-pill ${remainingSeconds <= 60 ? 'urgent' : ''}" id="exam-timer-pill" aria-label="Temps restant">${formatTimer(remainingSeconds)}</span>`
    : '';

  const keyMax = question.options.length;
  const keyLetters = LETTERS.slice(0, keyMax).join('–');

  root.innerHTML = `
    <section class="exam-shell">
      <div class="exam-topbar">
        <div>
          <span class="doc-badge">${escapeHtml(topic.shortTitle)} · ${escapeHtml(level.label.toUpperCase())}</span>
          <h2 class="exam-title">Évaluation — ${escapeHtml(topic.title)}</h2>
          <p class="exam-sub">Seuil de validation : ${level.passThreshold} % · ${answeredCount} / ${total} réponse(s) enregistrée(s)</p>
        </div>
        <div class="exam-topbar-right">
          ${timerHtml}
          <button type="button" class="btn btn-outline btn-sm" data-action="abort-exam">
            Retour aux thématiques
          </button>
        </div>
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
        <div class="question-type-row">
          <span class="q-type-badge ${isMultiple ? 'multiple' : ''}">${escapeHtml(typeLabel)}</span>
          ${question.topicTitle ? `<span class="section-meta">${escapeHtml(question.topicTitle)}</span>` : ''}
        </div>
        <h3 class="question-prompt">${currentIndex + 1}. ${escapeHtml(question.prompt)}</h3>
        <div class="options-list">
          ${optionsHtml}
        </div>
        <p class="keyboard-hint">
          Raccourcis clavier : <kbd>1</kbd>–<kbd>${keyMax}</kbd> ou <kbd>${keyLetters}</kbd> pour répondre · <kbd>←</kbd> <kbd>→</kbd> pour naviguer
        </p>
      </div>

      <div class="exam-nav">
        <button type="button" class="btn btn-outline" data-action="prev" ${currentIndex === 0 ? 'disabled' : ''}>
          ← Précédent
        </button>
        <div class="exam-submit-wrap">
          ${currentIndex < total - 1
            ? `<button type="button" class="btn btn-primary" data-action="next">Suivant →</button>`
            : `${missingCount > 0
                ? `<span class="exam-submit-hint ${validationAttempted ? 'is-danger' : ''}">${answeredCount} / ${total} réponses — ${missingCount} sans réponse</span>`
                : ''
              }<button type="button" class="btn btn-primary" data-action="submit">Valider et corriger l'examen</button>`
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

  root.querySelectorAll(`input[name="q-${CSS.escape(question.id)}"]`).forEach((inputEl) => {
    inputEl.addEventListener('change', (e) => {
      handlers.onAnswer(question, Number(e.target.value));
    });
  });
}

export function renderResults(root, outcome, handlers) {
  const {
    topic,
    levelKey,
    level,
    answers,
    correctCount,
    total,
    scorePercent,
    passedNow,
    newlyUnlockedLevel,
    durationSeconds,
    timedOut,
    isTestMode
  } = outcome;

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
  const canStartNext = passedNow && nextLevelKey && topic.levels && topic.levels[nextLevelKey];

  const reviewHtml = level.questions.map((q, idx) => {
    const userChoice = answers[q.id];
    const isCorrect = isQuestionCorrect(q, userChoice);

    let userText = 'Aucune réponse';
    let correctText = '';

    if (q.type === 'multiple') {
      const chosenArr = Array.isArray(userChoice) ? [...userChoice].sort((a, b) => a - b) : [];
      if (chosenArr.length > 0) {
        userText = chosenArr.map((i) => `${LETTERS[i]}. ${q.options[i]}`).join(' | ');
      }
      correctText = [...q.answerIndices].sort((a, b) => a - b).map((i) => `${LETTERS[i]}. ${q.options[i]}`).join(' | ');
    } else {
      if (userChoice !== undefined && userChoice !== null) {
        userText = `${LETTERS[userChoice]}. ${q.options[userChoice]}`;
      }
      correctText = `${LETTERS[q.answerIndex]}. ${q.options[q.answerIndex]}`;
    }

    return `
      <div class="review-card ${isCorrect ? 'correct' : 'wrong'}">
        <p class="review-q-title">${idx + 1}. ${escapeHtml(q.prompt)}</p>
        <p class="review-answer-row">
          <strong>Votre réponse :</strong> ${escapeHtml(userText)}
          ${isCorrect ? '<span class="review-mark review-mark-ok" aria-label="Bonne réponse">✓</span>' : '<span class="review-mark review-mark-ko" aria-label="Mauvaise réponse">✗</span>'}
        </p>
        ${!isCorrect ? `<p class="review-answer-row"><strong>Bonne(s) réponse(s) :</strong> ${escapeHtml(correctText)}</p>` : ''}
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
          Thématique : <strong>${escapeHtml(topic.title)}</strong> · ${escapeHtml(level.label)} (seuil requis : ${level.passThreshold} %) · Durée : ${formatTimer(durationSeconds)}${timedOut ? ' (temps écoulé)' : ''}${isTestMode ? ' · <strong>Mode Test (tentative non enregistrée)</strong>' : ''}.
        </p>
        ${unlockBanner}
      </div>

      <div class="exam-nav" style="margin-bottom: 18px;">
        <button type="button" class="btn btn-outline" data-action="back-home">
          ← Retour au tableau de bord
        </button>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button type="button" class="btn btn-outline" data-action="retry-level">
            Repasser cette épreuve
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
  root.querySelector('[data-action="retry-level"]').addEventListener('click', handlers.onRetry);

  const nextLevelBtn = root.querySelector('[data-action="next-level"]');
  if (nextLevelBtn) {
    nextLevelBtn.addEventListener('click', () => handlers.onStartExam(topic.id, nextLevelBtn.dataset.level));
  }
}

export function renderTutorDashboard(root, attempts, filters, handlers, options = {}) {
  const isTestModeActive = Boolean(options.isTestModeActive);
  const filtered = attempts.filter((a) => {
    const learnerName = a.learner_name || 'Anonyme';
    if (filters.learnerName && filters.learnerName !== 'all' && learnerName !== filters.learnerName) return false;
    if (filters.topicId !== 'all' && a.topic_id !== filters.topicId) return false;
    if (filters.levelKey !== 'all' && a.level_key !== filters.levelKey) return false;
    return true;
  });

  const totalAttempts = filtered.length;
  const passedCount = filtered.filter((a) => a.passed).length;
  const passRate = totalAttempts ? Math.round((passedCount / totalAttempts) * 100) : 0;
  const avgScore = totalAttempts
    ? Math.round(filtered.reduce((s, a) => s + Number(a.correct_percent || 0), 0) / totalAttempts)
    : 0;

  const topicCounts = {};
  for (const a of filtered) {
    topicCounts[a.topic_title] = (topicCounts[a.topic_title] || 0) + 1;
  }
  const topTopic = Object.entries(topicCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';

  const learnerNames = [...new Set(attempts.map((a) => a.learner_name || 'Anonyme'))].sort((a, b) => a.localeCompare(b, 'fr'));
  const learnerSelectOptions = [
    { value: 'all', label: 'Tous les apprenants' },
    ...learnerNames.map((name) => ({ value: name, label: name }))
  ];

  const topicOptions = [...new Map(attempts.map((a) => [a.topic_id, a.topic_title])).entries()];
  const topicSelectOptions = [
    { value: 'all', label: 'Toutes les thématiques' },
    ...topicOptions.map(([id, title]) => ({ value: id, label: title }))
  ];
  const levelSelectOptions = [
    { value: 'all', label: 'Tous les niveaux' },
    { value: 'debutant', label: 'Débutant' },
    { value: 'intermediaire', label: 'Intermédiaire' },
    { value: 'avance', label: 'Avancé' },
    { value: 'transversal', label: 'Transversal' }
  ];

  const rowsHtml = filtered.length === 0
    ? `<tr><td colspan="9" style="text-align:center; color:#64748B; padding:24px;">Aucune tentative enregistrée pour ces critères.</td></tr>`
    : filtered.map((a) => {
        const dt = new Date(a.created_at);
        const dateStr = dt.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
        const timeStr = dt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
        const missed = Array.isArray(a.missed_questions) ? a.missed_questions : [];

        const missedHtml = missed.length === 0
          ? '<span style="color:#15803D; font-size:12px;">Aucune erreur</span>'
          : `<details class="missed-details">
              <summary>${missed.length} question(s) ratée(s)</summary>
              <ul>
                ${missed.map((m) => `<li>${escapeHtml(m.prompt || m.id)}</li>`).join('')}
              </ul>
            </details>`;

        return `
          <tr>
            <td>${escapeHtml(dateStr)}</td>
            <td>${escapeHtml(timeStr)}</td>
            <td><strong>${escapeHtml(a.learner_name || 'Anonyme')}</strong></td>
            <td><strong>${escapeHtml(a.topic_title)}</strong></td>
            <td>${escapeHtml(a.level_label)}</td>
            <td>${a.exam_mode === 'chronometre' ? 'Chronométré' : 'Libre'} · ${escapeHtml(formatTimer(a.duration_seconds || 0))}</td>
            <td><strong style="color:#15803D;">${a.correct_percent} %</strong> (${a.correct_count}/${a.total_questions})</td>
            <td><span style="color:#B91C1C;">${a.wrong_percent} %</span> (${a.wrong_count}/${a.total_questions})</td>
            <td>
              ${a.passed ? '<span class="badge-pass">Validé</span>' : '<span class="badge-fail">Échoué</span>'}
              <div style="margin-top:4px;">${missedHtml}</div>
            </td>
          </tr>
        `;
      }).join('');

  root.innerHTML = `
    <section class="exam-shell">
      <div class="exam-topbar">
        <div>
          <span class="doc-badge">SUIVI ACCOMPAGNEMENT · HISTORIQUE DÉTAILLÉ</span>
          <h2 class="exam-title">Tableau de bord Tuteur — Projet NAOMIE</h2>
          <p class="exam-sub">Historique complet des tentatives enregistrées en base de données</p>
        </div>
        <div class="exam-topbar-right">
          <button type="button" class="btn btn-outline btn-sm" data-action="tutor-toggle-test-mode">
            ${isTestModeActive ? 'Quitter le mode test' : 'Activer le mode test'}
          </button>
          <button type="button" class="btn btn-outline btn-sm" data-action="tutor-refresh">Actualiser</button>
          <button type="button" class="btn btn-outline btn-sm" data-action="tutor-csv">Exporter CSV</button>
          <button type="button" class="btn btn-primary btn-sm" data-action="tutor-logout">Fermer</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Tentatives</div>
          <div class="kpi-value">${totalAttempts}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Taux de réussite</div>
          <div class="kpi-value">${passRate} %</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Score moyen</div>
          <div class="kpi-value">${avgScore} %</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Thème le plus pratiqué</div>
          <div class="kpi-value" style="font-size:14px; line-height:1.3;">${escapeHtml(topTopic)}</div>
        </div>
      </div>

      <div class="filter-bar">
        ${renderCustomSelect('filter-learner', 'Filtrer par apprenant', learnerSelectOptions, filters.learnerName || 'all')}
        ${renderCustomSelect('filter-topic', 'Filtrer par thématique', topicSelectOptions, filters.topicId)}
        ${renderCustomSelect('filter-level', 'Filtrer par niveau', levelSelectOptions, filters.levelKey)}
      </div>

      <div class="table-wrap">
        <table class="tutor-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Heure</th>
              <th>Apprenant</th>
              <th>Thématique</th>
              <th>Niveau</th>
              <th>Mode &amp; Durée</th>
              <th>Bonnes rép.</th>
              <th>Mauvaises rép.</th>
              <th>Statut &amp; Détails</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    </section>
  `;

  root.querySelector('[data-action="tutor-toggle-test-mode"]').addEventListener('click', handlers.onToggleTestMode);
  root.querySelector('[data-action="tutor-refresh"]').addEventListener('click', handlers.onRefresh);
  root.querySelector('[data-action="tutor-csv"]').addEventListener('click', () => handlers.onExportCsv(filtered));
  root.querySelector('[data-action="tutor-logout"]').addEventListener('click', handlers.onLogout);

  ensureCustomSelectGlobalListeners();

  const wireCustomSelect = (selector, onSelect) => {
    const el = root.querySelector(selector);
    if (!el) return;
    const trigger = el.querySelector('.custom-select-trigger');
    const menu = el.querySelector('.custom-select-menu');

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !el.classList.contains('open');
      closeAllCustomSelects(el);
      el.classList.toggle('open', willOpen);
      trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      menu.hidden = !willOpen;
    });

    el.querySelectorAll('.custom-select-option').forEach((optBtn) => {
      optBtn.addEventListener('click', () => {
        closeAllCustomSelects();
        onSelect(optBtn.dataset.value);
      });
    });
  };

  wireCustomSelect('#filter-learner', (val) => {
    handlers.onFilterChange({ ...filters, learnerName: val });
  });
  wireCustomSelect('#filter-topic', (val) => {
    handlers.onFilterChange({ ...filters, topicId: val });
  });
  wireCustomSelect('#filter-level', (val) => {
    handlers.onFilterChange({ ...filters, levelKey: val });
  });
}
