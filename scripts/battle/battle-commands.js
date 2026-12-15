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
      let text = journalLabels[command];
      if (command === "start-battle" && draft.battleConsole?.current?.initiative?.total != null) {
        text = `Бой начат · инициатива ${draft.battleConsole.current.initiative.total}`;
      } else if (command === "correct-initiative" && draft.battleConsole?.current?.initiative?.total != null) {
        text = `Инициатива исправлена: ${draft.battleConsole.current.initiative.total}`;
      } else if (command === "begin-own-turn") {
        const kiBefore = Number(journalSnapshot.combat?.ki?.current ?? draft.combat?.ki?.current);
        const kiAfter = Number(draft.combat?.ki?.current);
        text = `Мой ход №${draft.ui.turn.turnNumber}${kiAfter > kiBefore ? " · Воинский дух +1 ци" : ""}`;
      } else if (command === "end-own-turn") {
        text = "Ход закончен";
      } else if (command === "resume-battle") {
        text = "Бой продолжается";
      } else if (command === "end-battle") {
        text = "Бой завершён";
      }
      appendBattleJournalEntry(draft, {
        text,
        kind: "battle-command",
      }, journalSnapshot);
    }
    return draft;
  }, { metadata: { kind: "battle-command", command } });
  if (transitionResult && !transitionResult.ok) {
    return { status: "rejected", reason: transitionResult.reason };
  }
  if (result.status === "applied" && Number.isSafeInteger(result.revision)) {
    const latest = getState().battleConsole?.journal?.at(-1);
    if (latest?.snapshot) latest.snapshot.__stateRevision = result.revision;
  }
  if (result.status === "applied") {
    const appliedState = getState();
    if (journalSnapshot && appliedState.battleConsole?.journal) {
      const latest = appliedState.battleConsole.journal.at(-1);
      if (latest?.snapshot && Number.isSafeInteger(result.revision)) {
        latest.snapshot.__stateRevision = result.revision;
      }
    }
    return { ...result, ...transitionResult };
  }
  return result;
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
