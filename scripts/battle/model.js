export const BATTLE_PHASES = Object.freeze([
  "waiting",
  "own-turn",
  "paused",
  "ended",
]);

export const BATTLE_HISTORY_LIMIT = 20;
export const BATTLE_JOURNAL_LIMIT = 30;
export const BATTLE_JOURNAL_UI_LIMIT = 8;

export function ensureBattleJournal(character) {
  character.battleConsole ??= { current: null, history: [] };
  if (!Array.isArray(character.battleConsole.journal)) {
    return [];
  }
  character.battleConsole.journal = character.battleConsole.journal
    .slice(-BATTLE_JOURNAL_LIMIT)
    .map((entry, index, entries) => {
      if (index === entries.length - 1) return entry;
      const copy = { ...entry };
      delete copy.snapshot;
      copy.cancellable = false;
      return copy;
    });
  return character.battleConsole.journal;
}

export function appendBattleJournalEntry(character, entry, snapshot = null) {
  const journal = ensureBattleJournal(character);
  for (const older of journal) {
    older.cancellable = false;
    delete older.snapshot;
  }
  const created = {
    id: entry?.id ?? `journal-${Date.now()}-${journal.length + 1}`,
    at: entry?.at ?? new Date().toISOString(),
    text: String(entry?.text ?? entry?.label ?? "Запись боя"),
    kind: entry?.kind ?? "event",
    cancellable: snapshot != null,
  };
  if (snapshot != null) {
    const snapshotClone = structuredClone(snapshot);
    if (snapshotClone.battleConsole && typeof snapshotClone.battleConsole === "object") {
      delete snapshotClone.battleConsole.journal;
    }
    created.snapshot = snapshotClone;
  }
  journal.push(created);
  character.battleConsole.journal = journal.slice(-BATTLE_JOURNAL_LIMIT);
  return created;
}

export function undoLatestBattleJournalEntry(character, stateRevision = null) {
  const journal = ensureBattleJournal(character);
  const latest = journal.at(-1);
  if (!latest?.cancellable || latest.snapshot == null) {
    return { ok: false, reason: "Отменить можно только последнюю запись." };
  }
  if (stateRevision != null &&
      latest.snapshot?.__stateRevision != null &&
      latest.snapshot.__stateRevision !== stateRevision) {
    return { ok: false, reason: "stale-revision" };
  }
  const restored = structuredClone(latest.snapshot);
  delete restored.__stateRevision;
  journal.pop();
  restored.battleConsole ??= { current: null, history: [] };
  restored.battleConsole.journal = structuredClone(journal);
  return { ok: true, restored, journal };
}

export function getBattleConsole(character) {
  const value = character?.battleConsole;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { current: null, history: [] };
  }
  if ((value.current == null || typeof value.current === "object" && !Array.isArray(value.current)) &&
      Array.isArray(value.history)) {
    return value;
  }
  return {
    ...value,
    current: null,
    history: Array.isArray(value.history) ? value.history : [],
  };
}

export function getActiveBattle(character) {
  const battle = getBattleConsole(character).current;
  return battle && battle.phase !== "ended" ? battle : null;
}

export function getActionBudget(character) {
  const turn = character?.ui?.turn ?? {};
  return {
    actionAvailable: turn.actionUsed !== true,
    bonusActionAvailable: turn.bonusActionUsed !== true,
    reactionAvailable: turn.reactionUsed !== true,
  };
}
