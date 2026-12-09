/**
 * منطق لعبة «غمزة» — ES Module بدون أي اعتماديات خارجية
 */

function createSnapshot(state) {
  return {
    players: state.players.map((p) => ({ ...p })),
    phase: state.phase,
    winner: state.winner,
  };
}

function pushUndoSnapshot(undoStack, snapshot) {
  return [...undoStack, snapshot].slice(-10);
}

function checkKillerWin(players, killerId) {
  const killer = players.find((p) => p.id === killerId);
  const killerAlive = Boolean(killer && killer.alive);
  const aliveInnocents = players.filter(
    (p) => p.alive && p.role === 'innocent'
  ).length;
  return killerAlive && aliveInnocents <= 1;
}

/**
 * إنشاء جولة جديدة من قائمة أسماء اللاعبين
 * @param {string[]} names
 * @param {() => number} [rng=Math.random]
 */
export function createGame(names, rng = Math.random) {
  if (!Array.isArray(names)) {
    throw new Error('يجب تمرير قائمة أسماء اللاعبين كمصفوفة.');
  }

  if (names.length < 3 || names.length > 8) {
    throw new Error('عدد اللاعبين يجب أن يكون بين 3 و 8 لاعبين.');
  }

  const trimmedNames = names.map((name) => {
    if (typeof name !== 'string') {
      throw new Error('اسم اللاعب يجب أن يكون نصاً.');
    }
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('لا يمكن ترك اسم اللاعب فارغاً.');
    }
    return trimmed;
  });

  const seen = new Set();
  for (const name of trimmedNames) {
    const normalized = name.toLowerCase();
    if (seen.has(normalized)) {
      throw new Error(`الاسم «${name}» مكرر، يجب أن تكون جميع الأسماء مختلفة.`);
    }
    seen.add(normalized);
  }

  const killerIndex = Math.floor(rng() * trimmedNames.length);
  const players = trimmedNames.map((name, index) => ({
    id: `p${index}`,
    name,
    role: index === killerIndex ? 'killer' : 'innocent',
    alive: true,
    eliminatedBy: null,
  }));

  return {
    phase: 'reveal',
    players,
    killerId: players[killerIndex].id,
    revealIndex: 0,
    winner: null,
    undoStack: [],
  };
}

export function getAlivePlayers(state) {
  return state.players.filter((p) => p.alive);
}

export function getEliminatedPlayers(state) {
  return state.players.filter((p) => !p.alive);
}

export function getKiller(state) {
  return state.players.find((p) => p.id === state.killerId);
}

/**
 * استبعاد لاعب بالغمزة مع حفظ لقطة تراجع وفحص شرط فوز القاتل
 */
export function markWinkEliminated(state, playerId) {
  const target = state.players.find((p) => p.id === playerId);
  if (!target) {
    throw new Error('اللاعب غير موجود في هذه الجولة.');
  }
  if (!target.alive) {
    throw new Error(`اللاعب «${target.name}» مستبعد بالفعل.`);
  }

  const snapshot = createSnapshot(state);
  const nextUndoStack = pushUndoSnapshot(state.undoStack, snapshot);

  const newPlayers = state.players.map((p) =>
    p.id === playerId ? { ...p, alive: false, eliminatedBy: 'wink' } : { ...p }
  );

  const killer = newPlayers.find((p) => p.id === state.killerId);
  const killerAlive = Boolean(killer && killer.alive);

  if (!killerAlive) {
    const nextState = {
      ...state,
      players: newPlayers,
      phase: 'gameover',
      winner: 'innocents',
      undoStack: nextUndoStack,
    };

    return {
      state: nextState,
      killerWins: false,
      innocentsWin: true,
      audioKey: 'killer_caught',
    };
  }

  const killerWins = checkKillerWin(newPlayers, state.killerId);
  const nextState = {
    ...state,
    players: newPlayers,
    phase: killerWins ? 'gameover' : state.phase,
    winner: killerWins ? 'killer' : state.winner,
    undoStack: nextUndoStack,
  };

  return {
    state: nextState,
    killerWins,
    innocentsWin: false,
    audioKey: killerWins ? 'killer_wins' : null,
  };
}

/**
 * التراجع عن آخر استبعاد
 */
export function undoLastElimination(state) {
  if (!state.undoStack || state.undoStack.length === 0) {
    return state;
  }

  const snapshot = state.undoStack[state.undoStack.length - 1];
  return {
    ...state,
    players: snapshot.players.map((p) => ({ ...p })),
    phase: snapshot.phase,
    winner: snapshot.winner,
    undoStack: state.undoStack.slice(0, -1),
  };
}

/**
 * حسم اتهام ثنائي بين لاعبين أحياء
 */
export function resolveAccusation(
  state,
  { accuser1Id, accuser2Id, sameTarget, target1Id, target2Id }
) {
  if (!accuser1Id || !accuser2Id || accuser1Id === accuser2Id) {
    throw new Error('يجب اختيار مُتَّهمين اثنين مختلفين.');
  }

  const accuser1 = state.players.find((p) => p.id === accuser1Id);
  const accuser2 = state.players.find((p) => p.id === accuser2Id);

  if (!accuser1 || !accuser1.alive) {
    throw new Error('المُتَّهم الأول غير موجود أو مستبعد بالفعل.');
  }
  if (!accuser2 || !accuser2.alive) {
    throw new Error('المُتَّهم الثاني غير موجود أو مستبعد بالفعل.');
  }

  const killer = getKiller(state);

  if (sameTarget === true) {
    const target = state.players.find((p) => p.id === target1Id);
    if (!target || !target.alive) {
      throw new Error('المشتبه فيه المختار غير موجود أو مستبعد بالفعل.');
    }
    if (target1Id === accuser1Id || target1Id === accuser2Id) {
      throw new Error('لا يمكن للمُتَّهمين اتهام أنفسهم في هذه الحالة.');
    }

    if (target1Id === state.killerId) {
      return {
        state: {
          ...state,
          phase: 'gameover',
          winner: 'innocents',
        },
        outcome: 'innocents_win',
        audioKey: 'killer_caught',
        revealedKillerName: killer.name,
        eliminatedNames: [],
      };
    }

    const snapshot = createSnapshot(state);
    const nextUndoStack = pushUndoSnapshot(state.undoStack, snapshot);

    const newPlayers = state.players.map((p) =>
      p.id === accuser1Id || p.id === accuser2Id
        ? { ...p, alive: false, eliminatedBy: 'wrong_accusation' }
        : { ...p }
    );

    const killerAfter = newPlayers.find((p) => p.id === state.killerId);
    const killerAlive = Boolean(killerAfter && killerAfter.alive);

    if (!killerAlive) {
      const nextState = {
        ...state,
        players: newPlayers,
        phase: 'gameover',
        winner: 'innocents',
        undoStack: nextUndoStack,
      };

      return {
        state: nextState,
        outcome: 'innocents_win',
        audioKey: 'killer_caught',
        revealedKillerName: killer.name,
        eliminatedNames: [accuser1.name, accuser2.name],
        wrongAccusation: true,
      };
    }

    const killerWins = checkKillerWin(newPlayers, state.killerId);
    const nextState = {
      ...state,
      players: newPlayers,
      phase: killerWins ? 'gameover' : state.phase,
      winner: killerWins ? 'killer' : state.winner,
      undoStack: nextUndoStack,
    };

    const outcome = killerWins ? 'killer_wins' : 'wrong_same';
    const audioKey = killerWins ? 'killer_wins' : 'wrong_same';

    return {
      state: nextState,
      outcome,
      audioKey,
      revealedKillerName: null,
      eliminatedNames: [accuser1.name, accuser2.name],
      wrongAccusation: true,
    };
  }

  if (sameTarget === false) {
    if (!target1Id || !target2Id || target1Id === target2Id) {
      throw new Error('يجب اختيار هدفين مختلفين عند عدم الاتفاق على شخص واحد.');
    }

    const target1 = state.players.find((p) => p.id === target1Id);
    const target2 = state.players.find((p) => p.id === target2Id);

    if (!target1 || !target1.alive) {
      throw new Error('الهدف الأول غير موجود أو مستبعد بالفعل.');
    }
    if (!target2 || !target2.alive) {
      throw new Error('الهدف الثاني غير موجود أو مستبعد بالفعل.');
    }

    const snapshot = createSnapshot(state);
    const nextUndoStack = pushUndoSnapshot(state.undoStack, snapshot);

    const newPlayers = state.players.map((p) =>
      p.id === accuser1Id || p.id === accuser2Id
        ? { ...p, alive: false, eliminatedBy: 'wrong_accusation' }
        : { ...p }
    );

    const killerAfter = newPlayers.find((p) => p.id === state.killerId);
    const killerAlive = Boolean(killerAfter && killerAfter.alive);

    if (!killerAlive) {
      const nextState = {
        ...state,
        players: newPlayers,
        phase: 'gameover',
        winner: 'innocents',
        undoStack: nextUndoStack,
      };

      return {
        state: nextState,
        outcome: 'innocents_win',
        audioKey: 'killer_caught',
        revealedKillerName: killer.name,
        eliminatedNames: [accuser1.name, accuser2.name],
        wrongAccusation: true,
      };
    }

    const hitKiller =
      target1Id === state.killerId || target2Id === state.killerId;
    const revealedKillerName = hitKiller ? killer.name : null;
    const killerWins = checkKillerWin(newPlayers, state.killerId);

    let outcome;
    let audioKey;
    if (killerWins) {
      outcome = 'killer_wins';
      audioKey = 'killer_wins';
    } else if (hitKiller) {
      outcome = 'wrong_diff_revealed';
      audioKey = 'wrong_diff_revealed';
    } else {
      outcome = 'wrong_diff';
      audioKey = 'wrong_diff';
    }

    const nextState = {
      ...state,
      players: newPlayers,
      phase: killerWins ? 'gameover' : state.phase,
      winner: killerWins ? 'killer' : state.winner,
      undoStack: nextUndoStack,
    };

    return {
      state: nextState,
      outcome,
      audioKey,
      revealedKillerName,
      eliminatedNames: [accuser1.name, accuser2.name],
      wrongAccusation: true,
    };
  }

  throw new Error('قيمة sameTarget يجب أن تكون true أو false.');
}
