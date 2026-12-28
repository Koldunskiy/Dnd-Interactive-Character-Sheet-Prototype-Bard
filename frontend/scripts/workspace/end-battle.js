import {
  askConfirmation,
  isConfirmationSheetMode,
  requestConfirmation as requestConfirmSheet,
} from "../ui/confirm-sheet.js";
import {
  executeBattleCommand,
} from "../battle/battle-commands.js";
import {
  closeWorkspaceHost,
} from "./host.js";
import {
  getSessionContext,
  getState,
} from "../state.js";
import { session, suspendedSessions, endBattleRequests, uncertainEndBattles, setSession } from "./session-store.js";
import { hasCapability } from "../characters.js";

const END_BATTLE_CONFIRMATION = "Завершить бой? Неприменённый ввод будет отменён. Уже записанные результаты сохранятся.";

function reportEndBattleVerificationRequired() {
  document.dispatchEvent(new CustomEvent("action-workspace-visibility-changed", {
    detail: { verificationRequired: true },
  }));
}

function ownerMatches(owner, context = getSessionContext()) {
  return owner?.characterId === context.characterId &&
    owner?.sessionGeneration === context.sessionGeneration &&
    hasCapability(owner.characterId, "battleConsole");
}

function hasEndedBattleEvidence(battleId) {
  const state = getState();
  return state.battleConsole?.history?.some((entry) =>
    entry.id === battleId && entry.phase === "ended") === true;
}

function endBattleEvidence(owner, battleId) {
  if (!ownerMatches(owner)) return "verification-required";
  if (hasEndedBattleEvidence(battleId)) return "ended";
  const current = getState().battleConsole?.current;
  if (current?.id === battleId && ["waiting", "own-turn", "paused"].includes(current.phase)) {
    return "not-applied";
  }
  return "verification-required";
}

function cleanupEndedBattleUi(owner, battleId, detail) {
  if (!ownerMatches(owner)) return false;
  const current = getState().battleConsole?.current;
  if (current?.id && current.id !== battleId) return false;
  if (current?.id === battleId && ["waiting", "own-turn", "paused"].includes(current.phase)) {
    return false;
  }
  disposeWorkspaceOwner(owner, "battle-ended");
  document.dispatchEvent(new CustomEvent("action-workspace-visibility-changed", { detail }));
  return true;
}

export function requestEndBattle(
  { owner, battleId },
  { confirm = requestConfirmSheet, onSettled } = {},
) {
  const key = JSON.stringify([owner?.characterId, owner?.sessionGeneration, battleId]);
  const validate = () => {
    if (!ownerMatches(owner)) return "Владелец боя изменился.";
    const battle = getState().battleConsole?.current;
    if (!battle || battle.id !== battleId ||
        !["waiting", "own-turn", "paused"].includes(battle.phase)) return "Этот бой больше не активен.";
    return "";
  };
  const settle = (result) => {
    onSettled?.(result);
    return result;
  };
  if (uncertainEndBattles.has(key)) {
    if (!ownerMatches(owner)) {
      uncertainEndBattles.delete(key);
      reportEndBattleVerificationRequired();
      const result = { status: "verification-required", cleanupSkipped: true, staleContext: true };
      onSettled?.(result);
      return result;
    }
    const evidence = endBattleEvidence(owner, battleId);
    if (evidence === "ended") {
      uncertainEndBattles.delete(key);
      const currentBattle = getState().battleConsole?.current;
      if (!ownerMatches(owner) ||
          currentBattle?.id && currentBattle.id !== battleId) {
        return { status: "rejected", reason: "Контекст боя изменился; новые панели не закрыты.", cleanupSkipped: true, staleContext: true };
      }
      const cleanupPerformed = cleanupEndedBattleUi(owner, battleId, {
        reason: "battle-ended", persistenceUnconfirmed: true,
      });
      return cleanupPerformed
        ? { status: "applied", persistenceUnconfirmed: true }
        : { status: "rejected", reason: "Контекст боя изменился; новые панели не закрыты.", cleanupSkipped: true, staleContext: true };
    }
    if (evidence === "not-applied") {
      uncertainEndBattles.delete(key);
      return { status: "rejected", reason: "Бой не был завершён. Проверьте состояние и повторите запрос." };
    }
    reportEndBattleVerificationRequired();
    return { status: "verification-required" };
  }
  const invalid = validate();
  if (invalid) return settle({ status: "rejected", reason: invalid });
  if (endBattleRequests.has(key)) return settle({ status: "rejected", reason: "Завершение боя уже выполняется." });
  endBattleRequests.add(key);
  const performEndBattle = (alreadyConfirmed = false) => {
    try {
      if (!alreadyConfirmed && !confirm(END_BATTLE_CONFIRMATION)) return { status: "cancelled" };
      const changed = validate();
      if (changed) return { status: "rejected", reason: changed };
      if (session && owner.characterId === session.owner.characterId &&
          owner.sessionGeneration === session.owner.sessionGeneration && session.submitting) {
        return { status: "rejected", reason: "Дождитесь завершения текущей операции." };
      }
      let result;
      try {
        result = executeBattleCommand("end-battle");
      } catch (error) {
        if (!ownerMatches(owner)) {
          uncertainEndBattles.delete(key);
          reportEndBattleVerificationRequired();
          return { status: "verification-required", cleanupSkipped: true, staleContext: true };
        }
        uncertainEndBattles.add(key);
        if (endBattleEvidence(owner, battleId) === "ended") {
          uncertainEndBattles.delete(key);
          const cleanupPerformed = cleanupEndedBattleUi(owner, battleId, {
            reason: "battle-ended", persistenceUnconfirmed: true,
          });
          if (!cleanupPerformed) {
            return {
              status: "applied",
              persistenceUnconfirmed: true,
              cleanupSkipped: true,
              staleContext: true,
              warning: error instanceof Error ? error.message : String(error),
            };
          }
          return {
            status: "applied",
            persistenceUnconfirmed: true,
            cleanupSkipped: false,
            staleContext: false,
            warning: error instanceof Error ? error.message : String(error),
          };
        }
        reportEndBattleVerificationRequired();
        return { status: "verification-required" };
      }
      if (result.status !== "applied" || result.changed === false) {
        return { status: "rejected", reason: result.reason ?? "Бой не был завершён." };
      }
      const persistence = result.persistence ?? result.persistenceResult ?? { ok: true };
      const cleanupPerformed = cleanupEndedBattleUi(owner, battleId, {
        reason: "battle-ended", persistenceFailed: persistence.ok === false,
      });
      return {
        status: "applied",
        persistence,
        cleanupSkipped: !cleanupPerformed,
        staleContext: !cleanupPerformed,
      };
    } finally {
      endBattleRequests.delete(key);
    }
  };
  if (confirm === requestConfirmSheet && isConfirmationSheetMode()) {
    askConfirmation({
      title: "Завершить бой?",
      message: END_BATTLE_CONFIRMATION,
      confirmLabel: "Завершить бой",
      cancelLabel: "Остаться",
      tone: "danger",
    }, (confirmed) => {
      if (!confirmed) {
        endBattleRequests.delete(key);
        settle({ status: "cancelled" });
        return;
      }
      try {
        settle(performEndBattle(true));
      } catch (error) {
        settle({
          status: "rejected",
          reason: error instanceof Error ? error.message : "Не удалось завершить бой.",
        });
      }
    });
    return { status: "pending-confirmation" };
  }
  try {
    return settle(performEndBattle());
  } catch (error) {
    return settle({
      status: "rejected",
      reason: error instanceof Error ? error.message : "Не удалось получить подтверждение.",
    });
  }
}

export function disposeWorkspaceOwner(owner, reason = "disposed") {
  if (!owner) return false;
  const matchesOwner = (entry) => entry.owner.characterId === owner.characterId &&
    entry.owner.sessionGeneration === owner.sessionGeneration;
  const before = suspendedSessions.length + (session ? 1 : 0);
  for (let index = suspendedSessions.length - 1; index >= 0; index -= 1) {
    if (matchesOwner(suspendedSessions[index])) suspendedSessions.splice(index, 1);
  }
  if (session && matchesOwner(session)) {
    session.status = reason;
    setSession(null);
    closeWorkspaceHost({
      restoreFocus: !["session-changed", "character-transition", "character-picker", "character-reset", "battle-ended"].includes(reason),
      discardEmbedded: ["session-changed", "character-transition", "character-picker", "character-reset", "battle-ended"].includes(reason),
    });
  }
  return before !== suspendedSessions.length + (session ? 1 : 0);
}
