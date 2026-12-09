import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame,
  getAlivePlayers,
  getEliminatedPlayers,
  getKiller,
  markWinkEliminated,
  undoLastElimination,
  resolveAccusation,
} from './game-logic.js';

test('createGame validates player count, empty names, and duplicates', () => {
  assert.throws(() => createGame('أحمد'), /مصفوفة/);
  assert.throws(() => createGame(['أحمد', 'منى']), /3 و 8/);
  assert.throws(
    () => createGame(['1', '2', '3', '4', '5', '6', '7', '8', '9']),
    /3 و 8/
  );
  assert.throws(() => createGame(['أحمد', '   ', 'منى']), /فارغاً/);
  assert.throws(() => createGame(['أحمد', 'منى', ' أحمد ']), /مكرر/);
  assert.throws(() => createGame(['Ali', 'Sara', 'ali']), /مكرر/);
});

test('createGame assigns exactly one killer and initializes state', () => {
  const state = createGame([' أحمد ', 'سارة', 'كريم', 'ليلى'], () => 0.5);
  assert.equal(state.phase, 'reveal');
  assert.equal(state.revealIndex, 0);
  assert.equal(state.winner, null);
  assert.deepEqual(state.undoStack, []);
  assert.equal(state.players.length, 4);

  const killers = state.players.filter((p) => p.role === 'killer');
  assert.equal(killers.length, 1);
  assert.equal(killers[0].id, 'p2');
  assert.equal(state.killerId, 'p2');
  assert.equal(getKiller(state).name, 'كريم');
  assert.equal(getAlivePlayers(state).length, 4);
  assert.equal(getEliminatedPlayers(state).length, 0);
});

test('markWinkEliminated, undoLastElimination, and killer win when aliveInnocents <= 1', () => {
  // p0 is killer (rng = 0), p1, p2, p3 are innocents (3 innocents)
  let state = createGame(['قاتل', 'بريء1', 'بريء2', 'بريء3'], () => 0);

  // Eliminate first innocent -> 2 innocents left -> game continues
  const res1 = markWinkEliminated(state, 'p1');
  assert.equal(res1.killerWins, false);
  assert.equal(res1.audioKey, null);
  assert.equal(res1.state.phase, 'reveal');
  assert.equal(getEliminatedPlayers(res1.state).length, 1);
  assert.equal(res1.state.players[1].eliminatedBy, 'wink');

  // Eliminate second innocent -> 1 innocent left -> killer wins
  const res2 = markWinkEliminated(res1.state, 'p2');
  assert.equal(res2.killerWins, true);
  assert.equal(res2.audioKey, 'killer_wins');
  assert.equal(res2.state.phase, 'gameover');
  assert.equal(res2.state.winner, 'killer');

  // Undo restores previous state before killer win
  const undone = undoLastElimination(res2.state);
  assert.equal(undone.phase, 'reveal');
  assert.equal(undone.winner, null);
  assert.equal(getAlivePlayers(undone).length, 3);
  assert.equal(undone.players[2].alive, true);
  assert.equal(undone.players[2].eliminatedBy, null);

  // Undo again restores all 4 players
  const undone2 = undoLastElimination(undone);
  assert.equal(getAlivePlayers(undone2).length, 4);

  // Undo on empty stack returns state unchanged
  const sameState = undoLastElimination(undone2);
  assert.equal(sameState, undone2);

  // Cannot eliminate already dead player or unknown player
  assert.throws(() => markWinkEliminated(res1.state, 'p1'), /مستبعد بالفعل/);
  assert.throws(() => markWinkEliminated(state, 'p99'), /غير موجود/);
});

test('resolveAccusation: same target = killer -> innocents win', () => {
  // p2 is killer
  const state = createGame(['أحمد', 'منى', 'كريم', 'نور'], () => 0.5);
  const res = resolveAccusation(state, {
    accuser1Id: 'p0',
    accuser2Id: 'p1',
    sameTarget: true,
    target1Id: 'p2',
  });

  assert.equal(res.outcome, 'innocents_win');
  assert.equal(res.audioKey, 'killer_caught');
  assert.equal(res.revealedKillerName, 'كريم');
  assert.deepEqual(res.eliminatedNames, []);
  assert.equal(res.state.phase, 'gameover');
  assert.equal(res.state.winner, 'innocents');
});

test('resolveAccusation: same target = innocent -> both accusers die, plus killer win edge case', () => {
  // 5 players: p0 is killer, p1..p4 are innocents (4 innocents)
  const state5 = createGame(['أحمد', 'منى', 'كريم', 'نور', 'علي'], () => 0);
  const res5 = resolveAccusation(state5, {
    accuser1Id: 'p1',
    accuser2Id: 'p2',
    sameTarget: true,
    target1Id: 'p3', // innocent
  });

  assert.equal(res5.outcome, 'wrong_same');
  assert.equal(res5.audioKey, 'wrong_same');
  assert.equal(res5.revealedKillerName, null);
  assert.equal(res5.wrongAccusation, true);
  assert.deepEqual(res5.eliminatedNames, ['منى', 'كريم']);
  assert.equal(res5.state.players[1].alive, false);
  assert.equal(res5.state.players[1].eliminatedBy, 'wrong_accusation');
  assert.equal(res5.state.players[2].alive, false);
  assert.equal(res5.state.players[2].eliminatedBy, 'wrong_accusation');
  assert.equal(res5.state.phase, 'reveal');

  // Edge case: 4 players (p0 killer, p1..p3 innocents -> 3 innocents).
  // 2 innocents accuse p3 (wrong) -> both die -> 1 innocent left -> killer wins!
  const state4 = createGame(['أحمد', 'منى', 'كريم', 'نور'], () => 0);
  const res4 = resolveAccusation(state4, {
    accuser1Id: 'p1',
    accuser2Id: 'p2',
    sameTarget: true,
    target1Id: 'p3',
  });

  assert.equal(res4.outcome, 'killer_wins');
  assert.equal(res4.audioKey, 'killer_wins');
  assert.equal(res4.wrongAccusation, true);
  assert.equal(res4.revealedKillerName, null);
  assert.deepEqual(res4.eliminatedNames, ['منى', 'كريم']);
  assert.equal(res4.state.phase, 'gameover');
  assert.equal(res4.state.winner, 'killer');
});

test('resolveAccusation: different targets, neither is killer -> both accusers die, wrong_diff', () => {
  // 5 players: p0 is killer, p1..p4 are innocents
  const state = createGame(['أحمد', 'منى', 'كريم', 'نور', 'علي'], () => 0);
  const res = resolveAccusation(state, {
    accuser1Id: 'p1',
    accuser2Id: 'p2',
    sameTarget: false,
    target1Id: 'p3',
    target2Id: 'p4',
  });

  assert.equal(res.outcome, 'wrong_diff');
  assert.equal(res.audioKey, 'wrong_diff');
  assert.equal(res.revealedKillerName, null);
  assert.equal(res.wrongAccusation, true);
  assert.deepEqual(res.eliminatedNames, ['منى', 'كريم']);
  assert.equal(res.state.players[1].alive, false);
  assert.equal(res.state.players[2].alive, false);
  assert.equal(res.state.phase, 'reveal');
});

test('resolveAccusation: different targets, ONE is killer -> both accusers die, killer revealed', () => {
  // 5 players: p0 is killer ('أحمد'), p1..p4 are innocents
  const state = createGame(['أحمد', 'منى', 'كريم', 'نور', 'علي'], () => 0);
  const res = resolveAccusation(state, {
    accuser1Id: 'p1',
    accuser2Id: 'p2',
    sameTarget: false,
    target1Id: 'p0', // killer!
    target2Id: 'p3',
  });

  assert.equal(res.outcome, 'wrong_diff_revealed');
  assert.equal(res.audioKey, 'wrong_diff_revealed');
  assert.equal(res.revealedKillerName, 'أحمد');
  assert.equal(res.wrongAccusation, true);
  assert.deepEqual(res.eliminatedNames, ['منى', 'كريم']);
  assert.equal(res.state.players[1].alive, false);
  assert.equal(res.state.players[2].alive, false);
  assert.equal(res.state.phase, 'reveal');
});

test('resolveAccusation validation checks', () => {
  const state = createGame(['أحمد', 'منى', 'كريم', 'نور'], () => 0);
  assert.throws(
    () =>
      resolveAccusation(state, {
        accuser1Id: 'p0',
        accuser2Id: 'p0',
        sameTarget: true,
        target1Id: 'p1',
      }),
    /مختلفين/
  );
  assert.throws(
    () =>
      resolveAccusation(state, {
        accuser1Id: 'p0',
        accuser2Id: 'p1',
        sameTarget: true,
        target1Id: 'p0',
      }),
    /أنفسهم/
  );
  assert.throws(
    () =>
      resolveAccusation(state, {
        accuser1Id: 'p0',
        accuser2Id: 'p1',
        sameTarget: false,
        target1Id: 'p2',
        target2Id: 'p2',
      }),
    /هدفين مختلفين/
  );
});

test('markWinkEliminated: killer accidentally eliminated by wink -> innocents win', () => {
  // p0 is killer, p1..p3 are innocents
  const state = createGame(['أحمد', 'منى', 'كريم', 'نور'], () => 0);
  const res = markWinkEliminated(state, 'p0');

  assert.equal(res.killerWins, false);
  assert.equal(res.innocentsWin, true);
  assert.equal(res.audioKey, 'killer_caught');
  assert.equal(res.state.phase, 'gameover');
  assert.equal(res.state.winner, 'innocents');
  assert.equal(res.state.players[0].alive, false);
  assert.equal(res.state.players[0].eliminatedBy, 'wink');
});

test('resolveAccusation: 3-player cross-accusal (sameTarget: false)', () => {
  // 3 players: p0 is killer, p1 and p2 are innocents
  const state = createGame(['أحمد', 'منى', 'كريم'], () => 0);
  const res = resolveAccusation(state, {
    accuser1Id: 'p1',
    accuser2Id: 'p2',
    sameTarget: false,
    target1Id: 'p0',
    target2Id: 'p1',
  });

  assert.equal(res.wrongAccusation, true);
  assert.deepEqual(res.eliminatedNames, ['منى', 'كريم']);
  assert.equal(res.state.players[1].alive, false);
  assert.equal(res.state.players[2].alive, false);
  assert.equal(res.outcome, 'killer_wins');
  assert.equal(res.audioKey, 'killer_wins');
  assert.equal(res.state.phase, 'gameover');
  assert.equal(res.state.winner, 'killer');
});

test('resolveAccusation: killer is one of the two wrong accusers -> innocents win', () => {
  // Case 1: sameTarget: true, p0 (killer) and p1 (innocent) wrongly accuse p2
  const stateSame = createGame(['أحمد', 'منى', 'كريم', 'نور'], () => 0);
  const resSame = resolveAccusation(stateSame, {
    accuser1Id: 'p0',
    accuser2Id: 'p1',
    sameTarget: true,
    target1Id: 'p2',
  });

  assert.equal(resSame.outcome, 'innocents_win');
  assert.equal(resSame.audioKey, 'killer_caught');
  assert.equal(resSame.revealedKillerName, 'أحمد');
  assert.equal(resSame.wrongAccusation, true);
  assert.deepEqual(resSame.eliminatedNames, ['أحمد', 'منى']);
  assert.equal(resSame.state.phase, 'gameover');
  assert.equal(resSame.state.winner, 'innocents');

  // Case 2: sameTarget: false, p0 (killer) and p1 (innocent) point at different targets
  const stateDiff = createGame(['أحمد', 'منى', 'كريم'], () => 0);
  const resDiff = resolveAccusation(stateDiff, {
    accuser1Id: 'p0',
    accuser2Id: 'p1',
    sameTarget: false,
    target1Id: 'p2',
    target2Id: 'p0',
  });

  assert.equal(resDiff.outcome, 'innocents_win');
  assert.equal(resDiff.audioKey, 'killer_caught');
  assert.equal(resDiff.revealedKillerName, 'أحمد');
  assert.equal(resDiff.wrongAccusation, true);
  assert.deepEqual(resDiff.eliminatedNames, ['أحمد', 'منى']);
  assert.equal(resDiff.state.phase, 'gameover');
  assert.equal(resDiff.state.winner, 'innocents');
});
