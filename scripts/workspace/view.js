import {
  getDerivedStats,
} from "../derived-stats.js";
import {
  getSaraHudModel,
  updateSaraHudRegion,
  renderSaraEndBattleButton,
} from "../render/sara-hud.js";
import {
  isWorkspaceOwnerCurrent,
} from "./attack-adapter.js";
import {
  renderIncomingPreview,
  renderIncomingWorkspace,
} from "../render/render-incoming-workspace.js";
import {
  focusWorkspaceHeading,
  getWorkspaceHost,
  openWorkspaceHost,
  renderWorkspaceHost,
  updateWorkspaceFooter,
} from "./host.js";
import {
  renderCommandWorkspace,
  renderWorkspaceConsequencePreview,
  renderWorkspaceRollPreview,
  renderWorkspacePotionPreview,
  renderWorkspaceExternalHealingPreview,
  renderWorkspaceCurrencyPreview,
} from "../render/render-command-workspace.js";
import {
  renderAttackWorkspace,
  renderWorkspaceAttackPreview,
  renderWorkspaceDamagePreview,
} from "../render/render-attack-workspace.js";
import {
  getSessionContext,
  getState,
} from "../state.js";
import { session, suspendedSessions, appInstanceId, setSession } from "./session-store.js";
import { stepKey } from "./session-helpers.js";
import { getCommandDescriptor } from "./command-descriptors.js";
import { syncIncomingPreviewFingerprint, syncSaveCompatibility } from "./incoming-support.js";
import { findInvoker, rehydrateFromState } from "./rehydrate.js";
import { hoistHeaderResult } from "./header-result.js";

export function restoreParentSession({ validateBattleContext = false } = {}) {
  while (suspendedSessions.length) {
    const parent = suspendedSessions.pop();
    if (!isWorkspaceOwnerCurrent(parent.owner) ||
        parent.owner.appInstanceId !== appInstanceId) continue;
    if (validateBattleContext && parent.workspaceType === "attack" && parent.battleContext) {
      const currentBattle = getState().battleConsole?.current ?? null;
      if ((parent.battleContext.battleId ?? null) !== (currentBattle?.id ?? null) ||
          parent.battleContext.ownTurnId !== currentBattle?.ownTurnId) continue;
    }
    if (parent.workspaceType === "command" && parent.currentStep === "command-input" &&
        !parent.appliedUnsaved) {
      const currentCommand = getCommandDescriptor(getState(), parent.scenarioId);
      if (!currentCommand?.availability.enabled) continue;
    }
    setSession(parent);
    if (session.workspaceType === "attack") rehydrateFromState(getState());
    session.suspended = false;
    session.minimized = false;
    render();
    if (!openWorkspaceHost(findInvoker(parent.returnTarget?.key))) {
      setSession(null);
      return false;
    }
    const body = getWorkspaceHost()?.querySelector("[data-workspace-body]");
    if (body) body.scrollTop = parent.internalScrollByStep[parent.currentStepKey] ?? 0;
    focusWorkspaceHeading();
    return true;
  }
  return false;
}

export function setStep(step, attackId = session.attackId, customKey = null) {
  const body = getWorkspaceHost()?.querySelector("[data-workspace-body]");
  if (body && session.currentStepKey) {
    session.internalScrollByStep[session.currentStepKey] = body.scrollTop;
  }
  session.currentStep = step;
  session.attackId = attackId;
  session.currentStepKey = customKey ?? stepKey(step, attackId);
  session.stepLabel = ({
    "attack-input": "Физический бросок · проверка попадания",
    "damage-input": "Физические кости урона",
    "roll-pick": "Выберите проверку, спасбросок или навык",
    checkpoint: "Результат записан · выберите продолжение",
    "strike-input": "Необязательная техника после записанного урона",
    summary: "Записанные удары и оставшиеся задачи",
    "command-result": "Результат записан",
    "missile-return": "Продолжение после отражения снаряда · отдельное решение",
    "confirm-close": "Подтверждение закрытия без отката",
  })[step] ?? "Действие «Атака»";
  session.error = "";
  session.confirmationRequired = false;
  render();
  const nextBody = getWorkspaceHost()?.querySelector("[data-workspace-body]");
  if (nextBody) nextBody.scrollTop = session.internalScrollByStep[session.currentStepKey] ?? 0;
  focusWorkspaceHeading();
}

export function render() {
  if (!session) return;
  const state = getState();
  if (session.workspaceType === "incoming") {
    const incoming = session.incomingDraft;
    syncSaveCompatibility(incoming, state);
    syncIncomingPreviewFingerprint(session.incomingDraft, state);
  }
  const sceneControls = document.querySelector("[data-sara-task-scene-controls]");
  const sceneMarkup = renderSaraEndBattleButton(state, session.owner);
  if (sceneControls && sceneControls.innerHTML !== sceneMarkup) sceneControls.innerHTML = sceneMarkup;
  const parent = [...suspendedSessions].reverse().find((entry) =>
    isWorkspaceOwnerCurrent(entry.owner) && entry.owner.appInstanceId === appInstanceId);
  session.completionLabel = parent
    ? `Вернуться к ${parent.command?.titleRu ?? "рабочей панели"}`
    : "Готово";
  const rawView = session.workspaceType === "incoming"
    ? renderIncomingWorkspace({ ...session, owner: getSessionContext() }, state)
    : session.workspaceType === "command"
      ? renderCommandWorkspace(session, state)
      : renderAttackWorkspace(session, state);
  const view = hoistHeaderResult(rawView, {
    enabled: getWorkspaceHost()?.matches?.("[data-sara-task-dock]") === true,
  });
  renderWorkspaceHost({
    ...view,
    status: session.status ?? "",
    error: session.error ?? "",
    forceBody: session.forceWorkspaceBodyRender === true,
    viewKey: JSON.stringify([
      session.workspaceSessionId,
      session.currentStepKey,
      Boolean(session.appliedUnsaved),
      session.workspaceType === "attack" ? Boolean(session.readOnly) : null,
      session.workspaceType === "incoming" ? session.incomingDraft.stage : null,
      session.workspaceType === "incoming" && session.incomingDraft.stage === "save-input"
        ? [session.incomingDraft.saveDraft.source, session.incomingDraft.saveDraft.rollMode,
          session.incomingDraft.saveDraft.baseOutcomeMode,
          session.incomingDraft.saveDraft.baseManualOutcome] : null,
      session.workspaceType === "incoming" && session.incomingDraft.stage === "save-consequence"
        ? [session.incomingDraft.saveDraft.amendment, session.incomingDraft.saveDraft.baseOutcomeMode,
          session.incomingDraft.saveDraft.baseManualOutcome, session.incomingDraft.saveDraft.finalOutcomeMode,
          session.incomingDraft.saveDraft.finalManualOutcome, session.incomingDraft.saveDraft.damageBasis,
          session.incomingDraft.saveDraft.effectProfile, session.incomingDraft.saveDraft.hasDamage] : null,
      session.workspaceType === "command" && session.scenarioId === "character-roll"
        ? [session.pickTab ?? null, session.fromPick === true, session.pickedId ?? null,
          session.rawInputsByStep?.[session.currentStepKey]?.kind ?? null,
          session.rawInputsByStep?.[session.currentStepKey]?.id ?? null] : null,
    ]),
  });
  session.forceWorkspaceBodyRender = false;
  const derived = getDerivedStats(state);
  updateSaraHudRegion(
    document.querySelector("[data-sara-task-dock] [data-sara-task-hud]"),
    getSaraHudModel(state, derived),
    { presentation: "task" },
  );
  const host = getWorkspaceHost();
  const hp = host?.querySelector("[data-workspace-hp]");
  const ki = host?.querySelector("[data-workspace-ki]");
  if (hp) hp.textContent = `${state.combat?.hp?.current ?? "—"}/${derived.maxHitPoints}`;
  if (ki) ki.textContent = String(state.combat?.ki?.current ?? "—");
  if (session.currentStep === "attack-input") renderWorkspaceAttackPreview(session, state);
  if (session.currentStep === "damage-input") renderWorkspaceDamagePreview(session);
  if (session.workspaceType === "incoming") {
    const preview = getWorkspaceHost()?.querySelector("[data-incoming-preview]");
    if (preview) preview.innerHTML = renderIncomingPreview(session, state);
  }
  if (session.workspaceType === "command" && session.scenarioId === "character-roll" &&
      session.currentStep === "command-input") renderWorkspaceRollPreview(session, state);
  if (session.workspaceType === "command" && session.scenarioId?.startsWith("potion-use:") &&
      session.currentStep === "command-input") renderWorkspacePotionPreview(session, state);
  if (session.workspaceType === "command" && session.scenarioId === "external-healing" &&
      session.currentStep === "command-input") {
    renderWorkspaceExternalHealingPreview(session, state);
    updateWorkspaceFooter(renderCommandWorkspace(session, state).footer);
  }
  if (session.workspaceType === "command" && session.scenarioId === "currency-editor" &&
      session.currentStep === "command-input") {
    renderWorkspaceCurrencyPreview(session, state);
    updateWorkspaceFooter(renderCommandWorkspace(session, state).footer);
  }
  if (session.workspaceType === "command" && session.currentStep === "roll-result") {
    renderWorkspaceConsequencePreview(session, state);
  }
}

export function clearAttackInputFeedback({ hideNaturalException = false } = {}) {
  const root = getWorkspaceHost();
  const error = root?.querySelector(".workspace-error");
  if (error) {
    error.textContent = "";
    error.hidden = true;
  }
  if (hideNaturalException) {
    const exception = root?.querySelector("[data-natural-exception]");
    if (exception) exception.hidden = true;
  }
}
