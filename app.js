import {
  createGame,
  getAlivePlayers,
  getEliminatedPlayers,
  getKiller,
  markWinkEliminated,
  undoLastElimination,
  resolveAccusation,
} from './game-logic.js';

const STORAGE_KEY = 'ghamza_players_v1';
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 8;

const AUDIO_FILES = {
  countdown: './assets/audio/countdown.mp3',
  killer_caught: './assets/audio/killer_caught.mp3',
  wrong_same: './assets/audio/wrong_same.mp3',
  wrong_diff: './assets/audio/wrong_diff.mp3',
  wrong_diff_revealed: './assets/audio/wrong_diff_revealed.mp3',
  killer_wins: './assets/audio/killer_wins.mp3',
};

const SVG_ICONS = {
  remove: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  killer: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" stroke="currentColor" stroke-width="1.8"/><path d="M9 12h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  innocent: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3 4 7v5c0 5 3.4 8.7 8 10 4.6-1.3 8-5 8-10V7l-8-4Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="m9 12 2 2 4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><path d="M12 8v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="16.5" r="1" fill="currentColor"/></svg>`,
};

// Audio Manager
const audioManager = (() => {
  const clips = new Map();
  let isMuted = false;
  let isUnlocked = false;
  let currentAudio = null;

  function preload() {
    for (const [key, src] of Object.entries(AUDIO_FILES)) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.src = src;
      clips.set(key, audio);
    }
  }

  function unlock() {
    if (isUnlocked) return;
    isUnlocked = true;
    for (const audio of clips.values()) {
      try {
        audio.muted = true;
        const p = audio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            audio.pause();
            audio.currentTime = 0;
            audio.muted = isMuted;
          }).catch(() => {
            audio.muted = isMuted;
          });
        } else {
          audio.pause();
          audio.currentTime = 0;
          audio.muted = isMuted;
        }
      } catch {
        audio.muted = isMuted;
      }
    }
  }

  function stopAll() {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio = null;
    }
  }

  function play(key) {
    const audio = clips.get(key);
    if (!audio) return;
    stopAll();
    if (isMuted) return;
    audio.muted = false;
    audio.currentTime = 0;
    currentAudio = audio;
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {});
    }
  }

  function setMuted(muted) {
    isMuted = Boolean(muted);
    if (isMuted) {
      stopAll();
    }
    for (const audio of clips.values()) {
      audio.muted = isMuted;
    }
  }

  function getMuted() {
    return isMuted;
  }

  return { preload, unlock, stopAll, play, setMuted, getMuted };
})();

// Application State
const state = {
  view: 'setup',
  playerNames: loadSavedNames(),
  game: null,
  revealIndex: 0,
  hasRevealedCurrent: false,
  lastWinkName: '',
  countdownTimerId: null,
  deferredInstallPrompt: null,
  accuse: {
    accuser1Id: null,
    accuser2Id: null,
    sameTarget: true,
    suspectSameId: null,
    suspect1Id: null,
    suspect2Id: null,
    pendingGameOver: null,
  },
};

// DOM References
const views = {
  setup: document.getElementById('view-setup'),
  reveal: document.getElementById('view-reveal'),
  countdown: document.getElementById('view-countdown'),
  playing: document.getElementById('view-playing'),
  accuse: document.getElementById('view-accuse'),
  gameover: document.getElementById('view-gameover'),
};

const els = {
  btnInstall: document.getElementById('btn-install'),
  btnMute: document.getElementById('btn-mute'),
  iconSoundOn: document.querySelector('.icon-sound-on'),
  iconSoundOff: document.querySelector('.icon-sound-off'),
  btnRules: document.getElementById('btn-rules'),
  rulesDialog: document.getElementById('rules-dialog'),
  btnCloseRules: document.getElementById('btn-close-rules'),

  // Setup
  playerForm: document.getElementById('player-form'),
  playerInput: document.getElementById('player-name-input'),
  setupError: document.getElementById('setup-error'),
  playerCount: document.getElementById('player-count'),
  setupList: document.getElementById('setup-player-list'),
  btnStartGame: document.getElementById('btn-start-game'),

  // Reveal
  revealProgress: document.getElementById('reveal-progress'),
  revealHeading: document.getElementById('reveal-heading'),
  revealSecretLayer: document.getElementById('reveal-secret-layer'),
  revealRoleIcon: document.getElementById('reveal-role-icon'),
  revealRoleTitle: document.getElementById('reveal-role-title'),
  revealRoleHint: document.getElementById('reveal-role-hint'),
  revealCoverLayer: document.getElementById('reveal-cover-layer'),
  btnHoldReveal: document.getElementById('btn-hold-reveal'),
  btnNextReveal: document.getElementById('btn-next-reveal'),

  // Countdown
  countdownNumber: document.getElementById('countdown-number'),
  btnStartCountdown: document.getElementById('btn-start-countdown'),
  btnReplayCountdown: document.getElementById('btn-replay-countdown'),
  btnSkipCountdown: document.getElementById('btn-skip-countdown'),

  // Playing
  aliveCount: document.getElementById('alive-count'),
  eliminatedCount: document.getElementById('eliminated-count'),
  undoBar: document.getElementById('undo-bar'),
  undoText: document.getElementById('undo-text'),
  btnUndoWink: document.getElementById('btn-undo-wink'),
  aliveList: document.getElementById('alive-player-list'),
  eliminatedSection: document.getElementById('eliminated-section'),
  eliminatedList: document.getElementById('eliminated-player-list'),
  btnOpenAccuse: document.getElementById('btn-open-accuse'),

  // Accuse
  btnBackPlaying: document.getElementById('btn-back-playing'),
  accuser1Chips: document.getElementById('accuser1-chips'),
  accuser2Chips: document.getElementById('accuser2-chips'),
  btnModeSame: document.getElementById('btn-mode-same'),
  btnModeDiff: document.getElementById('btn-mode-diff'),
  suspectSameBlock: document.getElementById('suspect-same-block'),
  suspectDiffBlock: document.getElementById('suspect-diff-block'),
  suspectSameChips: document.getElementById('suspect-same-chips'),
  suspect1Chips: document.getElementById('suspect1-chips'),
  suspect2Chips: document.getElementById('suspect2-chips'),
  accuseError: document.getElementById('accuse-error'),
  btnResolveAccuse: document.getElementById('btn-resolve-accuse'),
  outcomeOverlay: document.getElementById('accuse-outcome-overlay'),
  outcomeIcon: document.getElementById('outcome-icon'),
  outcomeTitle: document.getElementById('outcome-title'),
  outcomeDesc: document.getElementById('outcome-desc'),
  outcomeRevealedAlert: document.getElementById('outcome-revealed-alert'),
  btnOutcomeContinue: document.getElementById('btn-outcome-continue'),

  // Game Over
  gameoverBadge: document.getElementById('gameover-badge'),
  gameoverHeading: document.getElementById('gameover-heading'),
  gameoverKillerName: document.getElementById('gameover-killer-name'),
  gameoverSummaryList: document.getElementById('gameover-summary-list'),
  btnPlayAgain: document.getElementById('btn-play-again'),
  btnEditPlayers: document.getElementById('btn-edit-players'),
};

function loadSavedNames() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((n) => typeof n === 'string' && n.trim().length > 0).slice(0, MAX_PLAYERS);
    }
  } catch {
    // Ignore storage errors
  }
  return [];
}

function saveNames(names) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(names));
  } catch {
    // Ignore storage errors
  }
}

function switchView(name) {
  state.view = name;
  for (const [key, section] of Object.entries(views)) {
    section.hidden = key !== name;
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// Setup View Logic
function showSetupError(msg) {
  if (!msg) {
    els.setupError.hidden = true;
    els.setupError.textContent = '';
    return;
  }
  els.setupError.textContent = msg;
  els.setupError.hidden = false;
}

function renderSetup() {
  const names = state.playerNames;
  els.playerCount.textContent = `${names.length} / ${MAX_PLAYERS}`;
  els.btnStartGame.disabled = names.length < MIN_PLAYERS;

  els.setupList.innerHTML = '';
  names.forEach((name, idx) => {
    const li = document.createElement('li');
    li.className = 'player-row';

    const main = document.createElement('div');
    main.className = 'player-row-main';

    const num = document.createElement('span');
    num.className = 'player-index';
    num.textContent = String(idx + 1);

    const label = document.createElement('span');
    label.className = 'player-name';
    label.textContent = name;

    main.append(num, label);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'remove-btn';
    removeBtn.setAttribute('aria-label', `حذف ${name}`);
    removeBtn.innerHTML = SVG_ICONS.remove;
    removeBtn.addEventListener('click', () => {
      state.playerNames.splice(idx, 1);
      saveNames(state.playerNames);
      showSetupError('');
      renderSetup();
    });

    li.append(main, removeBtn);
    els.setupList.append(li);
  });
}

function handleAddPlayer(event) {
  event.preventDefault();
  const raw = els.playerInput.value.trim();
  if (!raw) {
    showSetupError('اكتب اسم اللاعب الأول.');
    els.playerInput.focus();
    return;
  }
  if (state.playerNames.length >= MAX_PLAYERS) {
    showSetupError(`الحد الأقصى ${MAX_PLAYERS} لاعبين في الجولة.`);
    return;
  }
  const normalized = raw.toLocaleLowerCase('ar');
  const duplicate = state.playerNames.some((n) => n.toLocaleLowerCase('ar') === normalized);
  if (duplicate) {
    showSetupError('الاسم ده موجود بالفعل، اكتب اسم مختلف.');
    els.playerInput.focus();
    return;
  }

  state.playerNames.push(raw);
  saveNames(state.playerNames);
  els.playerInput.value = '';
  showSetupError('');
  renderSetup();
  els.playerInput.focus();
}

function startNewRound() {
  if (state.playerNames.length < MIN_PLAYERS) {
    showSetupError(`لازم تضيف ${MIN_PLAYERS} لاعبين على الأقل عشان تبدأ.`);
    return;
  }
  audioManager.stopAll();
  state.game = createGame([...state.playerNames]);
  state.revealIndex = 0;
  state.hasRevealedCurrent = false;
  state.lastWinkName = '';
  renderReveal();
  switchView('reveal');
}

// Reveal View Logic (Swipe-Up + Press-and-Hold)
function setCardRevealed(revealed) {
  if (revealed) {
    els.revealCoverLayer.classList.add('is-revealed');
    els.revealCoverLayer.style.transform = '';
    els.revealCoverLayer.style.opacity = '';
    if (!state.hasRevealedCurrent) {
      state.hasRevealedCurrent = true;
      els.btnNextReveal.disabled = false;
    }
  } else {
    els.revealCoverLayer.classList.remove('is-revealed');
    els.revealCoverLayer.style.transform = '';
    els.revealCoverLayer.style.opacity = '';
  }
}

function renderReveal() {
  const players = state.game?.players || [];
  const current = players[state.revealIndex];
  if (!current) return;

  els.revealProgress.textContent = `اللاعب ${state.revealIndex + 1} من ${players.length}`;
  els.revealHeading.textContent = current.name;

  const isKiller = current.role === 'killer';
  els.revealSecretLayer.classList.toggle('is-killer', isKiller);
  els.revealSecretLayer.classList.toggle('is-innocent', !isKiller);
  els.revealRoleIcon.innerHTML = isKiller ? SVG_ICONS.killer : SVG_ICONS.innocent;
  els.revealRoleTitle.textContent = isKiller ? 'قاتل' : 'بريء';
  els.revealRoleHint.textContent = isKiller
    ? 'اغمز للعيبة في السر من غير ما حد يلاحظك.'
    : 'راقب اللي حواليك وامسك القاتل قبل ما يخلص عليكم.';

  state.hasRevealedCurrent = false;
  els.btnNextReveal.disabled = true;
  const isLast = state.revealIndex === players.length - 1;
  els.btnNextReveal.textContent = isLast ? 'كله شاف دوره، يلا نغمض!' : 'تمام، مرر للي بعده';
  setCardRevealed(false);
}

function setupRevealGestures() {
  let activePointerId = null;
  let startY = 0;
  let dragging = false;

  const cover = els.revealCoverLayer;

  cover.addEventListener('pointerdown', (e) => {
    audioManager.unlock();
    activePointerId = e.pointerId;
    startY = e.clientY;
    dragging = true;
    cover.classList.add('is-dragging');
    cover.setPointerCapture(e.pointerId);
  });

  cover.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== activePointerId) return;
    const deltaY = e.clientY - startY;
    if (deltaY < 0) {
      const clamped = Math.max(deltaY, -230);
      const progress = Math.min(1, Math.abs(clamped) / 150);
      cover.style.transform = `translateY(${clamped}px)`;
      cover.style.opacity = String(1 - progress * 0.9);
      if (progress >= 0.45 && !state.hasRevealedCurrent) {
        state.hasRevealedCurrent = true;
        els.btnNextReveal.disabled = false;
      }
    }
  });

  const endDrag = (e) => {
    if (!dragging || e.pointerId !== activePointerId) return;
    dragging = false;
    activePointerId = null;
    cover.classList.remove('is-dragging');
    setCardRevealed(false);
  };

  cover.addEventListener('pointerup', endDrag);
  cover.addEventListener('pointercancel', endDrag);

  // Accessible Hold-to-Reveal button
  const startHold = () => {
    audioManager.unlock();
    setCardRevealed(true);
  };
  const stopHold = () => {
    setCardRevealed(false);
  };

  els.btnHoldReveal.addEventListener('pointerdown', startHold);
  els.btnHoldReveal.addEventListener('pointerup', stopHold);
  els.btnHoldReveal.addEventListener('pointerleave', stopHold);
  els.btnHoldReveal.addEventListener('pointercancel', stopHold);

  els.btnHoldReveal.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      startHold();
    }
  });
  els.btnHoldReveal.addEventListener('keyup', (e) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      stopHold();
    }
  });
}

// Countdown View Logic
function clearCountdownTimer() {
  if (state.countdownTimerId !== null) {
    clearInterval(state.countdownTimerId);
    state.countdownTimerId = null;
  }
}

function resetCountdownView() {
  clearCountdownTimer();
  els.countdownNumber.textContent = '3';
  els.countdownNumber.classList.remove('is-go');
  els.btnStartCountdown.disabled = false;
  els.btnReplayCountdown.hidden = true;
}

function runCountdownSequence() {
  clearCountdownTimer();
  audioManager.unlock();
  audioManager.play('countdown');

  els.btnStartCountdown.disabled = true;
  els.btnReplayCountdown.hidden = false;
  els.countdownNumber.classList.remove('is-go');

  const steps = ['3', '2', '1', 'افتحوا!'];
  let idx = 0;
  els.countdownNumber.textContent = steps[0];

  state.countdownTimerId = setInterval(() => {
    idx += 1;
    if (idx < steps.length) {
      els.countdownNumber.textContent = steps[idx];
      if (idx === steps.length - 1) {
        els.countdownNumber.classList.add('is-go');
      }
    } else {
      clearCountdownTimer();
      renderPlaying();
      switchView('playing');
    }
  }, 1150);
}

// Playing View Logic
function renderPlaying() {
  const alive = getAlivePlayers(state.game);
  const eliminated = getEliminatedPlayers(state.game);

  els.aliveCount.textContent = String(alive.length);
  els.eliminatedCount.textContent = String(eliminated.length);

  if (state.lastWinkName) {
    els.undoText.textContent = `تم استبعاد ${state.lastWinkName} بالغمزة`;
    els.undoBar.hidden = false;
  } else {
    els.undoBar.hidden = true;
  }

  els.aliveList.innerHTML = '';
  alive.forEach((player, idx) => {
    const li = document.createElement('li');
    li.className = 'player-row';

    const main = document.createElement('div');
    main.className = 'player-row-main';

    const num = document.createElement('span');
    num.className = 'player-index';
    num.textContent = String(idx + 1);

    const name = document.createElement('span');
    name.className = 'player-name';
    name.textContent = player.name;

    main.append(num, name);

    const winkBtn = document.createElement('button');
    winkBtn.type = 'button';
    winkBtn.className = 'wink-btn';
    winkBtn.textContent = 'خرج بالغمزة';
    winkBtn.addEventListener('click', () => handleWinkOut(player));

    li.append(main, winkBtn);
    els.aliveList.append(li);
  });

  if (eliminated.length > 0) {
    els.eliminatedSection.hidden = false;
    els.eliminatedList.innerHTML = '';
    eliminated.forEach((player) => {
      const li = document.createElement('li');
      li.className = 'player-row';

      const name = document.createElement('span');
      name.className = 'player-name';
      name.textContent = player.name;

      const reason = document.createElement('span');
      reason.className = 'player-badge';
      reason.textContent = player.eliminatedBy === 'wrong_accusation' ? 'اتهام خاطئ' : 'خرج بالغمزة';

      li.append(name, reason);
      els.eliminatedList.append(li);
    });
  } else {
    els.eliminatedSection.hidden = true;
  }
}

function handleWinkOut(player) {
  const result = markWinkEliminated(state.game, player.id);
  state.game = result.state;
  state.lastWinkName = player.name;

  if (result.state.phase === 'gameover') {
    if (result.audioKey) {
      audioManager.play(result.audioKey);
    }
    renderGameOver(result.state.winner);
    switchView('gameover');
    return;
  }

  renderPlaying();
}

function handleUndoWink() {
  const nextState = undoLastElimination(state.game);
  state.game = nextState;
  state.lastWinkName = '';
  renderPlaying();
}

// Accuse View Logic
function openAccuseView() {
  state.accuse = {
    accuser1Id: null,
    accuser2Id: null,
    sameTarget: true,
    suspectSameId: null,
    suspect1Id: null,
    suspect2Id: null,
    pendingGameOver: null,
  };
  els.outcomeOverlay.hidden = true;
  showAccuseError('');
  renderAccuse();
  switchView('accuse');
}

function showAccuseError(msg) {
  if (!msg) {
    els.accuseError.hidden = true;
    els.accuseError.textContent = '';
    return;
  }
  els.accuseError.textContent = msg;
  els.accuseError.hidden = false;
}

function renderChipGroup(container, players, selectedId, disabledIds, onSelect) {
  container.innerHTML = '';
  players.forEach((p) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-btn';
    btn.textContent = p.name;
    const isSelected = p.id === selectedId;
    const isDisabled = disabledIds.has(p.id);
    btn.classList.toggle('is-selected', isSelected);
    btn.setAttribute('aria-pressed', String(isSelected));
    btn.disabled = isDisabled;
    btn.addEventListener('click', () => onSelect(p.id));
    container.append(btn);
  });
}

function renderAccuse() {
  const alive = getAlivePlayers(state.game);
  const { accuser1Id, accuser2Id, sameTarget, suspectSameId, suspect1Id, suspect2Id } = state.accuse;

  renderChipGroup(
    els.accuser1Chips,
    alive,
    accuser1Id,
    new Set(accuser2Id ? [accuser2Id] : []),
    (id) => {
      state.accuse.accuser1Id = id;
      if (state.accuse.suspectSameId === id) state.accuse.suspectSameId = null;
      if (state.accuse.suspect1Id === id) state.accuse.suspect1Id = null;
      showAccuseError('');
      renderAccuse();
    }
  );

  renderChipGroup(
    els.accuser2Chips,
    alive,
    accuser2Id,
    new Set(accuser1Id ? [accuser1Id] : []),
    (id) => {
      state.accuse.accuser2Id = id;
      if (state.accuse.suspectSameId === id) state.accuse.suspectSameId = null;
      if (state.accuse.suspect2Id === id) state.accuse.suspect2Id = null;
      showAccuseError('');
      renderAccuse();
    }
  );

  const canDiff = alive.length >= 3;
  els.btnModeDiff.disabled = !canDiff;
  if (!canDiff && !sameTarget) {
    state.accuse.sameTarget = true;
  }

  els.btnModeSame.classList.toggle('is-active', state.accuse.sameTarget);
  els.btnModeSame.setAttribute('aria-pressed', String(state.accuse.sameTarget));
  els.btnModeDiff.classList.toggle('is-active', !state.accuse.sameTarget);
  els.btnModeDiff.setAttribute('aria-pressed', String(!state.accuse.sameTarget));

  els.suspectSameBlock.hidden = !state.accuse.sameTarget;
  els.suspectDiffBlock.hidden = state.accuse.sameTarget;

  if (state.accuse.sameTarget) {
    const accuserSet = new Set([accuser1Id, accuser2Id].filter(Boolean));
    const suspectPool = alive.filter((p) => !accuserSet.has(p.id));
    renderChipGroup(els.suspectSameChips, suspectPool, suspectSameId, new Set(), (id) => {
      state.accuse.suspectSameId = id;
      showAccuseError('');
      renderAccuse();
    });
  } else {
    const target1Pool = alive.filter((p) => p.id !== accuser1Id);
    const target2Pool = alive.filter((p) => p.id !== accuser2Id);
    renderChipGroup(
      els.suspect1Chips,
      target1Pool,
      suspect1Id,
      new Set(suspect2Id ? [suspect2Id] : []),
      (id) => {
        state.accuse.suspect1Id = id;
        showAccuseError('');
        renderAccuse();
      }
    );
    renderChipGroup(
      els.suspect2Chips,
      target2Pool,
      suspect2Id,
      new Set(suspect1Id ? [suspect1Id] : []),
      (id) => {
        state.accuse.suspect2Id = id;
        showAccuseError('');
        renderAccuse();
      }
    );
  }
}

function handleResolveAccuse() {
  const { accuser1Id, accuser2Id, sameTarget, suspectSameId, suspect1Id, suspect2Id } = state.accuse;
  if (!accuser1Id || !accuser2Id) {
    showAccuseError('اختار المُتَّهم الأول والمُتَّهم الثاني.');
    return;
  }
  if (sameTarget && !suspectSameId) {
    showAccuseError('اختار الشخص المشتبه فيه.');
    return;
  }
  if (!sameTarget && (!suspect1Id || !suspect2Id || suspect1Id === suspect2Id)) {
    showAccuseError('اختار شخصين مختلفين لكل مُتَّهم.');
    return;
  }

  const target1Id = sameTarget ? suspectSameId : suspect1Id;
  const target2Id = sameTarget ? suspectSameId : suspect2Id;

  const result = resolveAccusation(state.game, {
    accuser1Id,
    accuser2Id,
    sameTarget,
    target1Id,
    target2Id,
  });

  state.game = result.state;

  const audioKey = result?.audioKey;
  if (audioKey) {
    audioManager.play(audioKey);
  }

  const alive = getAlivePlayers(state.game);
  const accuser1Name = state.game.players.find((p) => p.id === accuser1Id)?.name || '';
  const accuser2Name = state.game.players.find((p) => p.id === accuser2Id)?.name || '';
  const killer = getKiller(state.game);

  const winner =
    result?.state?.winner ||
    (audioKey === 'killer_caught' ? 'innocents' : audioKey === 'killer_wins' ? 'killer' : null);

  state.accuse.pendingGameOver = winner;
  els.outcomeRevealedAlert.hidden = true;

  if (winner === 'innocents' || audioKey === 'killer_caught') {
    els.outcomeIcon.className = 'outcome-icon is-ok';
    els.outcomeIcon.innerHTML = SVG_ICONS.innocent;
    els.outcomeTitle.textContent = 'مسكتوه! الأبرياء كسبوا';
    els.outcomeDesc.textContent = `القاتل طلع فعلاً ${killer?.name || ''}.`;
    els.btnOutcomeContinue.textContent = 'عرض نتيجة الجولة';
  } else if (audioKey === 'wrong_diff_revealed') {
    els.outcomeIcon.className = 'outcome-icon is-danger';
    els.outcomeIcon.innerHTML = SVG_ICONS.alert;
    els.outcomeTitle.textContent = 'شاورتوا على اتنين مختلفين';
    els.outcomeDesc.textContent = `${accuser1Name} و${accuser2Name} خرجوا برا اللعبة.`;
    els.outcomeRevealedAlert.textContent = `تنبيه: القاتل انكشف! القاتل هو: ${killer?.name || ''}`;
    els.outcomeRevealedAlert.hidden = false;
    els.btnOutcomeContinue.textContent = winner ? 'عرض نتيجة الجولة' : 'كملوا الجولة';
  } else if (audioKey === 'wrong_diff') {
    els.outcomeIcon.className = 'outcome-icon is-danger';
    els.outcomeIcon.innerHTML = SVG_ICONS.alert;
    els.outcomeTitle.textContent = 'شاورتوا على اتنين مختلفين';
    els.outcomeDesc.textContent = `${accuser1Name} و${accuser2Name} خرجوا برا اللعبة.`;
    els.btnOutcomeContinue.textContent = winner ? 'عرض نتيجة الجولة' : 'كملوا الجولة';
  } else if (winner === 'killer' || audioKey === 'killer_wins') {
    els.outcomeIcon.className = 'outcome-icon is-danger';
    els.outcomeIcon.innerHTML = SVG_ICONS.killer;
    els.outcomeTitle.textContent = 'اتهام غلط! القاتل كسب';
    els.outcomeDesc.textContent = `${accuser1Name} و${accuser2Name} خرجوا، والقاتل خلّص الجولة.`;
    els.btnOutcomeContinue.textContent = 'عرض نتيجة الجولة';
  } else {
    els.outcomeIcon.className = 'outcome-icon is-danger';
    els.outcomeIcon.innerHTML = SVG_ICONS.alert;
    els.outcomeTitle.textContent = 'غلط! ده طلع بريء';
    els.outcomeDesc.textContent = `${accuser1Name} و${accuser2Name} خرجوا برا اللعبة. الباقي أحياء: ${alive.length}.`;
    els.btnOutcomeContinue.textContent = 'كملوا الجولة';
  }

  state.lastWinkName = '';
  els.outcomeOverlay.hidden = false;
}

// Game Over View Logic
function renderGameOver(winner) {
  const killer = getKiller(state.game);
  const innocentsWon = winner === 'innocents';

  els.gameoverBadge.className = `gameover-badge ${innocentsWon ? 'is-innocents' : 'is-killer'}`;
  els.gameoverBadge.textContent = innocentsWon ? 'فوز الأبرياء' : 'فوز القاتل';
  els.gameoverHeading.textContent = innocentsWon ? 'الأبرياء كسبوا الجولة!' : 'القاتل كسب الجولة!';
  els.gameoverKillerName.textContent = killer?.name || '';

  els.gameoverSummaryList.innerHTML = '';
  (state.game?.players || []).forEach((p) => {
    const li = document.createElement('li');
    li.className = 'player-row';

    const main = document.createElement('div');
    main.className = 'player-row-main';

    const name = document.createElement('span');
    name.className = 'player-name';
    name.textContent = p.role === 'killer' ? `${p.name} (القاتل)` : p.name;

    main.append(name);

    const status = document.createElement('span');
    status.className = 'player-badge';
    if (p.alive) {
      status.textContent = 'ناجي';
    } else if (p.eliminatedBy === 'wrong_accusation') {
      status.textContent = 'اتهام خاطئ';
    } else {
      status.textContent = 'خرج بالغمزة';
    }

    li.append(main, status);
    els.gameoverSummaryList.append(li);
  });
}

// Event Bindings & Init
function init() {
  audioManager.preload();
  renderSetup();
  switchView('setup');

  // Unlock audio on first interaction
  window.addEventListener('pointerdown', () => audioManager.unlock(), { once: true });
  window.addEventListener('keydown', () => audioManager.unlock(), { once: true });

  // Register Service Worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // PWA Install Prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    els.btnInstall.hidden = false;
  });

  els.btnInstall.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    els.btnInstall.hidden = true;
  });

  // Header Controls
  els.btnMute.addEventListener('click', () => {
    const nextMuted = !audioManager.getMuted();
    audioManager.setMuted(nextMuted);
    els.btnMute.setAttribute('aria-pressed', String(nextMuted));
    els.btnMute.setAttribute('aria-label', nextMuted ? 'تشغيل الصوت' : 'كتم الصوت');
    els.iconSoundOn.hidden = nextMuted;
    els.iconSoundOff.hidden = !nextMuted;
  });

  els.btnRules.addEventListener('click', () => {
    if (typeof els.rulesDialog.showModal === 'function') {
      els.rulesDialog.showModal();
    }
  });

  els.btnCloseRules.addEventListener('click', () => {
    els.rulesDialog.close();
  });

  els.rulesDialog.addEventListener('click', (e) => {
    if (e.target === els.rulesDialog) {
      els.rulesDialog.close();
    }
  });

  // Setup View
  els.playerForm.addEventListener('submit', handleAddPlayer);
  els.btnStartGame.addEventListener('click', startNewRound);

  // Reveal View
  setupRevealGestures();
  els.btnNextReveal.addEventListener('click', () => {
    const players = state.game?.players || [];
    if (state.revealIndex < players.length - 1) {
      state.revealIndex += 1;
      renderReveal();
    } else {
      resetCountdownView();
      switchView('countdown');
    }
  });

  // Countdown View
  els.btnStartCountdown.addEventListener('click', runCountdownSequence);
  els.btnReplayCountdown.addEventListener('click', runCountdownSequence);
  els.btnSkipCountdown.addEventListener('click', () => {
    clearCountdownTimer();
    audioManager.stopAll();
    renderPlaying();
    switchView('playing');
  });

  // Playing View
  els.btnUndoWink.addEventListener('click', handleUndoWink);
  els.btnOpenAccuse.addEventListener('click', openAccuseView);

  // Accuse View
  els.btnBackPlaying.addEventListener('click', () => {
    renderPlaying();
    switchView('playing');
  });

  els.btnModeSame.addEventListener('click', () => {
    state.accuse.sameTarget = true;
    showAccuseError('');
    renderAccuse();
  });

  els.btnModeDiff.addEventListener('click', () => {
    state.accuse.sameTarget = false;
    showAccuseError('');
    renderAccuse();
  });

  els.btnResolveAccuse.addEventListener('click', handleResolveAccuse);

  els.btnOutcomeContinue.addEventListener('click', () => {
    els.outcomeOverlay.hidden = true;
    if (state.accuse.pendingGameOver) {
      renderGameOver(state.accuse.pendingGameOver);
      switchView('gameover');
    } else {
      renderPlaying();
      switchView('playing');
    }
  });

  // Game Over View
  els.btnPlayAgain.addEventListener('click', startNewRound);
  els.btnEditPlayers.addEventListener('click', () => {
    audioManager.stopAll();
    renderSetup();
    switchView('setup');
  });
}

init();
