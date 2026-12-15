import { getSessionContext, getState, updateSessionState } from "../state.js";
import { appendBattleJournalEntry } from "./model.js";
import {
  beginOwnTurn,
  correctInitiative,
  closeBattleForRest,
  endBattle,
  endOwnTurn,
  resumeBattle,
  startBattle,
} from "./transitions.js";

const transitions = {
  "start-battle": (draft, input) => startBattle(draft, input),
  "correct-initiative": (draft, input) => correctInitiative(draft, input),
  "begin-own-turn": (draft) => beginOwnTurn(draft),
  "end-own-turn": (draft) => endOwnTurn(draft),
  "resume-battle": (draft) => resumeBattle(draft),
  "end-battle": (draft) => endBattle(draft),
};

export function executeBattleCommand(command, input = {}) {
  const character = getState();
  if (character?.profile?.id !== "sara-velaris") {
    return { status: "rejected", reason: "Боевой журнал для этого персонажа не подключён." };
  }
  const transition = transitions[command];
  if (!transition) return { status: "rejected", reason: "Неизвестная команда боя." };
  const context = getSessionContext();
  let transitionResult = null;
  const journalLabels = {
    "start-battle": "Начата сцена боя",
    "correct-initiative": "Исправлена инициатива",
    "begin-own-turn": "Начат ход персонажа",
    "end-own-turn": "Завершён ход персонажа",
    "resume-battle": "Бой продолжен",
    "end-battle": "Бой завершён",
  };
  let journalSnapshot = null;
  const result = updateSessionState(context, (draft) => {
    journalSnapshot = structuredClone(draft);
    if (journalSnapshot.battleConsole && typeof journalSnapshot.battleConsole === "object") {
      delete journalSnapshot.battleConsole.journal;
    }
    journalSnapshot.__stateRevision = context.stateRevision;
    transitionResult = transition(draft, input);
    if (!transitionResult.ok) return false;
    if (journalLabels[command]) {
      appendBattleJournalEntry(draft, {
        text: journalLabels[command],
        kind: "battle-command",
      }, journalSnapshot);
    }
    return draft;
  }, { metadata: { kind: "battle-command", command } });
  if (transitionResult && !transitionResult.ok) {
    return { status: "rejected", reason: transitionResult.reason };
  }
  return result.status === "applied"
    ? { ...result, ...transitionResult }
    : result;
}

export function executeBattleBoundaryInDraft(character, reason) {
  if (character?.profile?.id !== "sara-velaris") return { ok: true, changed: false };
  const active = character.battleConsole?.current;
  if (!active) return { ok: true, changed: false };
  const result = closeBattleForRest(character, reason);
  character.ui.turn.actionUsed = true;
  character.ui.turn.bonusActionUsed = true;
  character.ui.turn.reactionUsed = true;
  return result;
}
