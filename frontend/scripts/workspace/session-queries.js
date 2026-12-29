import {
  getWorkspaceAttackSequence,
  findAwaitingWorkspaceDamage,
  findAwaitingNormalDamage,
} from "./attack-adapter.js";
import {
  pendingSeeking,
  readSeekingHistory,
} from "../combat/seeking-history.js";
import { sequenceCurrentForAttack } from "./command-descriptors.js";

export function findSequenceAndDamage(state, options = {}) {
  const pendingSeekingTasks = (state.monk?.combatAssistant?.activeSequences ?? [])
    .flatMap((sequence) => (sequence.resolvedAttacks ?? [])
      .flatMap((attack) => {
        if (attack.seekingAmendments === undefined &&
            attack.seekingAmendment == null) return [];
        try {
          const amendment = pendingSeeking(
            readSeekingHistory(attack, { actionId: sequence.id, attackId: attack.id }),
          );
          return amendment ? [{ sequence, attack, seeking: true, amendment }] : [];
        } catch {
          return [{ sequence, attack, seekingConflict: true }];
        }
      }));
  const explicitSequence = options.sequenceId
    ? getWorkspaceAttackSequence(state, options.sequenceId) : null;
  if (options.sequenceId && !explicitSequence) return { error: "Последовательность атаки не найдена." };
  if (options.attackId) {
    const seeking = pendingSeekingTasks.find((entry) => entry.sequence.id === options.sequenceId &&
      entry.attack.id === options.attackId);
    if (seeking?.seekingConflict) {
      return { error: "История Seeking Strike противоречива. Запись сохранена; новое применение заблокировано." };
    }
    if (seeking) return seeking;
    const pending = findAwaitingWorkspaceDamage(state, {
      sequenceId: options.sequenceId ?? null,
      attackId: options.attackId,
    });
    if (!pending) return { error: "Выбранный удар больше не ожидает записи урона." };
    return {
      sequence: pending.sequence,
      attack: pending.attack,
      historical: !sequenceCurrentForAttack(pending.sequence, state, pending.sequence.kind),
    };
  }
  if (explicitSequence) {
    const seeking = pendingSeekingTasks.find((entry) => entry.sequence.id === explicitSequence.id);
    if (seeking?.seekingConflict) {
      return { error: "История Seeking Strike противоречива. Запись сохранена; новое применение заблокировано." };
    }
    if (seeking) return seeking;
    const pending = findAwaitingWorkspaceDamage(state, { sequenceId: explicitSequence.id });
    if (pending) {
      return {
        ...pending,
        historical: !sequenceCurrentForAttack(explicitSequence, state, explicitSequence.kind),
      };
    }
    if (pendingSeekingTasks.length) {
      return { error: "Укажите точную последовательность и удар для незавершённого Seeking Strike." };
    }
    return { sequence: explicitSequence };
  }
  const openSequence = (state.monk?.combatAssistant?.activeSequences ?? []).find((entry) =>
    entry.kind === "attack-action" && entry.status === "open");
  if (openSequence) {
    const pending = findAwaitingNormalDamage(state, { sequenceId: openSequence.id });
    return pending
      ? { ...pending, historical: !sequenceCurrentForAttack(openSequence, state) }
      : { sequence: openSequence };
  }
  const pending = findAwaitingNormalDamage(state);
  return pending ? { ...pending, historical: true } : {};
}

export function canOpenNewSequence(state) {
  const battle = state.battleConsole?.current;
  return !battle || battle.phase === "own-turn";
}
