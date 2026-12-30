import { initTabs } from "./tabs.js";
import {
  askConfirmation,
  closeConfirmationSheet,
  isConfirmationTestMode,
  openConfirmSheet,
  setConfirmationMode,
  withConfirmationGrant,
} from "./ui/confirm-sheet.js";
import { bindHeaderMenus, isRestAction, resolveRestInvoker } from "./ui/header-menus.js";
import { bindScrollTop } from "./ui/scroll-top.js";
import {
  getState,
  subscribe,
  getSessionContext,
  isCurrentSession,
  updateSessionState,
  openCharacterSession,
  readAppPreferences,
  saveAppPreferences,
  retryPersistedState,
  resetState
} from "./state.js";
import {
  getCharacterDescriptor,
  getClassModule,
  hasCapability,
  usesSheetShell,
} from "./characters.js";
import { ensureCharacterLoaded, listCharacterChoices } from "./character-registry.js";
import { renderCharacterChoice } from "./render/character-choice.js";
import { loadCharacterState, mergeCharacterState } from "./storage.js";
import { getDerivedStats } from "./derived-stats.js";
import { renderPortraitMedia, initPortraitControls, resetPortraitForCharacter } from "./media.js";
import { bindHeroPortrait, renderHeroPortrait } from "./hero-portrait.js";
import { bindHeroActions } from "./hero-actions.js";
import { startSync } from "./sync/bridge.js";
import { confirmAccountSwitch, mountAccountMenu } from "./ui/account-ui.js";
import { applyRemoteIfAny } from "./sync/remote-apply.js";
import { findRemoteUpdate } from "./sync/remote.js";
import { mountDecisions } from "./ui/decision-ui.js";
import { mountSyncUpdates } from "./ui/sync-updates.js";

import { renderHeader } from "./render/render-header.js";
import { getSaraHudModel, updateSaraHudRegion, renderSaraEndBattleButton } from "./render/sara-hud.js";
import { resetSceneUi } from "./battle/scene-ui-state.js";
import { renderQuickStats, renderSidebarSummary } from "./render/render-sidebar.js";
import {
  renderProfile,
  resetProfileEditing,
  toggleProfileEditing,
} from "./render/render-profile.js";
import { renderMeleePanel } from "./render/render-melee.js";
import {
  bindBattleConsole,
  clearBattleConsolePresentation,
} from "./render/render-battle-console.js";
import {
  disposeWorkspaceOwner,
  initActionWorkspace,
  openSaraBattleCommand,
  hasDirtyWorkspaceInput,
  prepareWorkspaceCharacterTransition,
  prepareWorkspaceTabTransition,
  reconcileWorkspaceAfterStateChange,
  isWorkspaceOpen,
} from "./workspace/controller.js";
import { addSaraBelt, changeSaraItemQuantity } from "./actions/sara-functional.js";
import {
  renderSpells,
  setSpellSlotChoice,
} from "./render/render-spells.js";
import {
  clearLoreNoteStatus,
  setLoreNoteExpanded,
  setNoteToggleState,
  updateLoreNoteEditView,
  activateLoreCharacter,
  renderLorePanel,
} from "./render/render-lore.js";
import {
  renderInventoryPanel,
  updateInventorySearchVisibility,
  handleInventoryFilterClick,
} from "./render/render-inventory.js";
import { renderSpellLibrary } from "./render/render-spell-library.js";
import {
  renderArmorClassBreakdown,
  renderInfusionsPanel,
} from "./render/render-infusions.js";
import {
  renderTechniquesPanel,
  renderTechniqueBookPanel,
  clearTechniqueDrafts,
  hasChangedTechniqueDraft
} from "./render/render-techniques.js";
import {
  createNoteEntry,
  deleteNoteEntry,
  updateNoteEntry,
  validateNoteEntries,
} from "./lore-notes.js";
import { getSpellPersonalHint } from "./rules/reference.js";
import {
  adjustArtificerResource,
} from "./rules/artificer.js";
import { buildCharacterSpellCollections } from "./selectors/spellcasting.js";
import {
  applyResolvedTheme,
  clearRuntimeCharacterThemeOverride,
  getSelectedCharacterTheme,
  resolveCharacterTheme,
  setRuntimeCharacterThemeOverride,
} from "./themes.js";
import { createActionHandlers, PRECONFIRM, STATELESS_ACTIONS } from "./action-handlers.js";
import {
  ensureEffectsState,
  ensureInventoryState,
} from "./state-helpers.js";
import {
  applySaraUxBodyClasses,
  applySaraUxV12,
} from "./render/shared/sara-ux-flag.js";
import { applyShellSidebarPresentation } from "./render/shared/shell-presentation.js";
import {
  handleLegacySkillSearchInput,
  applyLegacySkillSearchOnRender,
} from "./render/shared/sara-skill-search-legacy.js";

const actionHandlers = createActionHandlers({ resetState });
let spellLibraryDirty = true;
const LEGACY_PANEL_IDS = ["profile", "sheet", "infusions", "melee", "techniques", "spells", "inventory", "lore"];
const legacyDirtyPanels = new Set();
const failedLoreNoteIds = new Set();
let activeTabsController = null;
let switchingCharacter = false;
let isSheetVisible = false;
let presentationOwner = null;
let saraFocusModeBound = false;
const boundElements = new WeakSet();
const boundArtificerResourceRoots = new WeakSet();

function newFunctionalOperationId(prefix) {
  return globalThis.crypto?.randomUUID?.() ??
    `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function updateCurrentSession(updater, metadata = null) {
  const context = getSessionContext();
  return updateSessionState(context, updater, { metadata });
}

function setCurrentValue(path, value) {
  return updateCurrentSession((draft) => {
    setByPathOnObject(draft, path, value);
    return draft;
  });
}

function syncSaraUxClass() {
  const page = document.querySelector(".page");
  applySaraUxV12({
    page,
    body: document.body,
    root: document.documentElement,
  });
  applySaraUxBodyClasses({ page, body: document.body });
}

function showPersistenceWarning(message = "") {
  let node = document.getElementById("saveWarning");
  if (!node) {
    node = document.createElement("p");
    node.id = "saveWarning";
    node.setAttribute("role", "status");
    node.setAttribute("aria-live", "polite");
  }
  const page = document.querySelector(".page");
  const region = usesSheetShell(page?.dataset.characterId, "sheet")
    ? document.getElementById("saraSaveStatus")
    : document.querySelector(".topbar");
  region?.append(node);
  node.textContent = message;
  node.hidden = !message;
  if (message && !node.querySelector("[data-app-action='retry-save']")) {
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "btn btn--utility";
    retry.dataset.appAction = "retry-save";
    retry.textContent = "Повторить сохранение";
    node.append(retry);
    bindAppControls();
  }
}

function getLoreNoteKey(noteId) {
  return `${getState().profile?.id ?? "aurelia"}:${noteId}`;
}

function persistPreferences(patch) {
  const current = readAppPreferences();
  if (current.status === "invalid" || current.status === "unavailable") {
    showPersistenceWarning(`Настройки приложения не обновлены: ${current.reason}`);
    return { ok: false, error: new Error(current.reason) };
  }
  const preferences = current.status === "loaded" ? current.preferences : {};
  const result = saveAppPreferences({
    ...preferences,
    ...patch,
    ...(patch.lastTab ? { lastTab: { ...(preferences.lastTab ?? {}), ...patch.lastTab } } : {})
  });
  if (!result.ok) showPersistenceWarning("Настройки приложения не сохранены; лист персонажа сохранён отдельно.");
  return result;
}

function parseInputValue(input) {
  if (input.type === "number" || input.dataset?.number === "true") {
    if (input.value === "") {
      return 0;
    }

    return Number(input.value);
  }


  return input.value;
}

function getSaraBoundValueError(character, path, value) {
  if (getClassModule(character.profile?.id) !== "monk") return null;
  const derived = getDerivedStats(character);
  const finiteInteger = Number.isInteger(value);
  if (path === "combat.ki.current" &&
      (!finiteInteger || value < 0 || value > derived.monk.kiMaximum)) {
    return `Ци должно быть целым числом от 0 до ${derived.monk.kiMaximum}.`;
  }
  if (path === "combat.practiced.current" &&
      (!finiteInteger || value < 0 || value > derived.monk.practicedMaximum)) {
    return `Отработано должно быть целым числом от 0 до ${derived.monk.practicedMaximum}.`;
  }
  if (path === "combat.hp.current" &&
      (!finiteInteger || value < 0 || value > derived.maxHitPoints)) {
    return `ХП должно быть целым числом от 0 до ${derived.maxHitPoints}.`;
  }
  if (path === "combat.hp.temp" && (!finiteInteger || value < 0)) {
    return "Временные ХП должны быть неотрицательным целым числом.";
  }
  if (path === "combat.hitDice.remaining" &&
      (!finiteInteger || value < 0 || value > Number(character.profile?.level ?? 1))) {
    return `Оставшиеся кости хитов должны быть целым числом от 0 до ${Number(character.profile?.level ?? 1)}.`;
  }
  if (path.startsWith("abilities.") &&
      (!finiteInteger || value < 1 || value > 30)) {
    return "Характеристика должна быть целым числом от 1 до 30.";
  }
  return null;
}

function setByPathOnObject(target, path, value) {
  const keys = String(path || "").split(".");
  const lastKey = keys.pop();

  if (!lastKey) {
    return;
  }

  let current = target;

  for (const key of keys) {
    if (current[key] == null || typeof current[key] !== "object") {
      current[key] = {};
    }

    current = current[key];
  }

  current[lastKey] = value;
}

function bindEditableFields(root = document) {
  root.querySelectorAll("[data-bind]").forEach((element) => {
    if (boundElements.has(element)) {
      return;
    }

    const isImmediate =
      element.dataset.bindImmediate === "true";

    const eventName = isImmediate ? "input" : "change";

    element.addEventListener(eventName, (event) => {
      const target = event.currentTarget;
      if (!isActiveSheetTarget(target)) return;
      const path = target.dataset.bind;
      const value = parseInputValue(target);
      const validationError = getSaraBoundValueError(getState(), path, value);
      if (validationError) {
        target.setCustomValidity(validationError);
        target.reportValidity();
        return;
      }
      target.setCustomValidity("");

      setCurrentValue(path, value);
    });

    boundElements.add(element);
  });
}

function bindActionButtons(root = document) {
  root.querySelectorAll("[data-action]").forEach((element) => {
    if (boundElements.has(element)) {
      return;
    }

    const eventName = "click";

    element.addEventListener(eventName, (event) => {
      const target = event.currentTarget;
      if (!isActiveSheetTarget(target)) return;
      const action = target.dataset.action;
      const restInvoker = isRestAction(action) ? resolveRestInvoker(target) : target;
      if (["short-rest", "long-rest"].includes(action) &&
          getClassModule(getState().profile?.id) === "monk") {
        const opened = openSaraBattleCommand("completed-rest", restInvoker, {
          restKind: action === "short-rest" ? "short" : "long",
        });
        if (!opened.ok) showPersistenceWarning(`Задачу отдыха нельзя открыть: ${opened.reason}`);
        return;
      }
      if (action === "open-potion-use") {
        const opened = openSaraBattleCommand(target.dataset.commandId, target);
        if (!opened.ok) showPersistenceWarning(`Задачу нельзя открыть: ${opened.reason}`);
        return;
      }
      if (action === "open-currency-editor") {
        const opened = openSaraBattleCommand("currency-editor", target);
        if (!opened.ok) showPersistenceWarning(`Кошелёк нельзя открыть: ${opened.reason}`);
        return;
      }
      if (action === "toggle-profile-edit") {
        toggleProfileEditing(getState().profile?.id);
        renderProfilePanels(getState(), getDerivedStats(getState()));
        bindUi(target.closest("#sheetPanel") ?? target.closest("#profilePanel") ?? document);
        return;
      }
      if (action === "open-lore-from-hero") {
        const page = document.querySelector(".page");
        if (page) page.dataset.loreFrom = "hero";
        if (!activeTabsController?.("lore", true)) {
          if (page) delete page.dataset.loreFrom;
          showPersistenceWarning("Вкладка «Лор» недоступна.");
        }
        return;
      }
      if (action === "hero-back") {
        if (!activeTabsController?.("profile", true)) {
          showPersistenceWarning("Вкладка «Герой» недоступна.");
        }
        return;
      }
      if (action === "inventory-quantity-adjust" &&
          getClassModule(getState().profile?.id) === "monk") {
        const delta = Number(target.dataset.quantityDelta);
        if (!Number.isSafeInteger(delta) || delta === 0) {
          showPersistenceWarning("Количество не изменено: некорректная поправка.");
          return;
        }
        const request = {
          id: newFunctionalOperationId("quantity"),
          itemId: target.dataset.itemId,
          mode: "delta",
          value: delta,
        };
        const result = changeSaraItemQuantity(getSessionContext(), request);
        if (!["applied", "replayed"].includes(result.status)) {
          showPersistenceWarning(`Количество не изменено: ${result.reason}`);
        }
        return;
      }
      const handler = actionHandlers[action];

      if (!handler) {
        return;
      }

      if (action === "spell-cast") {
        if (target.dataset.processing === "true") return;
        target.dataset.processing = "true";
        target.disabled = true;
      }

      if (STATELESS_ACTIONS.has(action)) {
        handler();
        return;
      }
      const executeAction = () => {
        const context = getSessionContext();
        const restOperationId = ["short-rest", "long-rest"].includes(action)
          ? globalThis.crypto?.randomUUID?.() ??
            `rest-${action}-${Date.now()}-${Math.random().toString(16).slice(2)}`
          : null;
        const result = updateSessionState(context, (draft) => {
          const outcome = handler(draft, target);
          if (outcome === false) return false;
          return draft;
        }, {
          operationId: restOperationId,
          metadata: restOperationId ? { kind: "rest", restType: action } : null
        });
        if (result.status === "rejected" && result.reason !== "stale-session") {
          showPersistenceWarning(`Операция не выполнена: ${result.reason}`);
        }
      };
      const preconfirm = PRECONFIRM[action]?.(getState(), target);
      if (preconfirm) {
        askConfirmation(preconfirm, (confirmed) => {
          if (!confirmed) {
            if (action === "spell-cast") {
              delete target.dataset.processing;
              target.disabled = false;
            }
            return;
          }
          withConfirmationGrant(executeAction);
        });
      } else {
        executeAction();
      }
    });

    boundElements.add(element);
  });
}

function bindEffectFields(root = document) {
  root.querySelectorAll("[data-bind-effect-field]").forEach((element) => {
    if (boundElements.has(element)) {
      return;
    }

    const isImmediate =
      element.dataset.bindImmediate === "true";

    const eventName = isImmediate ? "input" : "change";

    element.addEventListener(eventName, (event) => {
      const target = event.currentTarget;
      if (!isActiveSheetTarget(target)) return;
      const effectId = target.dataset.effectId;
      const field = target.dataset.bindEffectField;
      const value = target.value;

      updateCurrentSession((draft) => {
        const activeEffects = ensureEffectsState(draft);
        const effect = activeEffects.find((entry) => entry.id === effectId);

        if (!effect) {
          return draft;
        }

        effect[field] = value;
        return draft;
      });
    });

    boundElements.add(element);
  });
}

function bindInventoryFields(root = document) {
  root.querySelectorAll("[data-action=\"add-sara-canonical-belt\"]").forEach((element) => {
    if (boundElements.has(element)) return;
    element.addEventListener("click", () => {
      const result = addSaraBelt(getSessionContext(), {
        id: newFunctionalOperationId("add-sara-canonical-belt"),
      });
      if (!["applied", "replayed"].includes(result.status)) {
        showPersistenceWarning(result.reason || "Не удалось добавить пояс.");
      }
    });
    boundElements.add(element);
  });
  root.querySelectorAll("[data-bind-item-field]").forEach((element) => {
    if (boundElements.has(element)) {
      return;
    }

    const isImmediate =
      element.dataset.bindImmediate === "true";

    const eventName = isImmediate ? "input" : "change";

    element.addEventListener(eventName, (event) => {
      const target = event.currentTarget;
      if (!isActiveSheetTarget(target)) return;
      const itemId = target.dataset.itemId;
      const field = target.dataset.bindItemField;

      let value;
      if (target.type === "number" || target.dataset?.number === "true") {
        value = target.value === "" ? 0 : Number(target.value);
      } else {
        value = target.value;
      }
      if (field === "quantity" && hasCapability(getState().profile?.id, "battleConsole") &&
          (!Number.isSafeInteger(value) || value < 0)) {
        target.setCustomValidity("Количество предмета должно быть неотрицательным целым числом.");
        target.reportValidity();
        return;
      }
      target.setCustomValidity("");

      if (field === "quantity" && hasCapability(getState().profile?.id, "battleConsole")) {
        const quantityText = String(value);
        if (target.dataset.lastCommittedQuantity === quantityText) return;
        target.dataset.functionalOperationId ??= newFunctionalOperationId("quantity-set");
        const result = changeSaraItemQuantity(getSessionContext(), {
          id: target.dataset.functionalOperationId,
          itemId,
          mode: "set",
          value,
        });
        if (["applied", "replayed"].includes(result.status)) {
          target.dataset.lastCommittedQuantity = quantityText;
          delete target.dataset.functionalOperationId;
        } else {
          showPersistenceWarning(`Количество не изменено: ${result.reason}`);
        }
        return;
      }

      updateCurrentSession((draft) => {
        const inventory = ensureInventoryState(draft);
        const item = inventory.items.find((entry) => entry.id === itemId);

        if (!item) {
          return draft;
        }

        setByPathOnObject(item, field, value);
        return draft;
      });
    });

    boundElements.add(element);
  });
}

function bindClickAction(root, selector, actionKey) {
  const handler = actionHandlers[actionKey];
  if (!handler) {
    return;
  }

  root.querySelectorAll(selector).forEach((element) => {
    if (boundElements.has(element)) {
      return;
    }

    element.addEventListener("click", (event) => {
      const target = event.currentTarget;
      if (!isActiveSheetTarget(target)) return;

      const executeAction = () => {
        let result;
        try {
          result = updateCurrentSession((draft) => {
            handler(draft, target);
            return draft;
          });
        } catch (error) {
          if (error?.userFacing === true) {
            showPersistenceWarning(error.message);
            return;
          }
          throw error;
        }
        if (result.status === "rejected" && result.reason !== "stale-session") {
          showPersistenceWarning(`Операция не выполнена: ${result.reason}`);
        }
      };
      const preconfirm = PRECONFIRM[actionKey]?.(getState(), target);
      if (preconfirm) {
        askConfirmation(preconfirm, (confirmed) => {
          if (!confirmed) {
            if (actionKey === "spell-cast") {
              delete target.dataset.processing;
              target.disabled = false;
            }
            return;
          }
          withConfirmationGrant(executeAction);
        });
      } else {
        executeAction();
      }
    });

    boundElements.add(element);
  });
}

function bindSpellLibrarySearch(root = document) {
  root
    .querySelectorAll("[data-spell-library-search]")
    .forEach((element) => {
      if (boundElements.has(element)) {
        return;
      }

      element.addEventListener("input", (event) => {
        const target = event.currentTarget;
        if (!isActiveSheetTarget(target)) return;
        const context = getSessionContext();
        const handler = actionHandlers["spell-library-search"];

        if (!handler) {
          return;
        }

        const selectionStart = target.selectionStart ?? target.value.length;
        const selectionEnd = target.selectionEnd ?? selectionStart;

        updateSessionState(context, (draft) => {
          handler(draft, target);
          return draft;
        });

        requestAnimationFrame(() => {
          if (!isCurrentSession(context)) return;
          const nextInput = document.querySelector(
            "[data-spell-library-search]",
          );

          if (!(nextInput instanceof HTMLInputElement)) {
            return;
          }

          nextInput.focus();

          const maxPosition = nextInput.value.length;

          nextInput.setSelectionRange(
            Math.min(selectionStart, maxPosition),
            Math.min(selectionEnd, maxPosition),
          );
        });
      });

      boundElements.add(element);
    });
}

function bindSpellLibraryControls(root = document) {
  bindClickAction(root, "[data-spell-library-level]", "spell-library-set-level");
  bindClickAction(
    root,
    "[data-spell-library-selection]",
    "spell-library-set-selection-filter",
  );
  bindClickAction(root, "[data-spell-library-toggle]", "spell-library-toggle-expand");
  bindClickAction(root, "[data-spell-library-select]", "spell-library-toggle-select");
  bindSpellLibrarySearch(root);

  bindClickAction(
    root,
    "[data-spell-library-school]",
    "spell-library-set-school",
  );

  bindClickAction(
    root,
    "[data-spell-library-flag]",
    "spell-library-toggle-flag",
  );
}

function bindSpellsControls(root = document) {
  bindClickAction(root, "[data-spells-toggle]", "spells-toggle-expand");
}

function bindArtificerResourceControls() {
  for (const panelId of ["infusionsPanel", "meleePanel"]) {
    bindArtificerResourcePanel(document.getElementById(panelId));
  }
}

function bindArtificerResourcePanel(panel) {
  if (!panel || boundArtificerResourceRoots.has(panel)) return;
  panel.addEventListener("click", (event) => {
    const target = event.target?.closest?.("[data-artificer-resource][data-artificer-delta]");
    if (!target || !panel.contains(target) || !isActiveSheetTarget(target) ||
        getClassModule(getState().profile?.id) !== "artificer" ||
        !usesSheetShell(getState().profile?.id, "sheet")) return;
    const resourceId = target.dataset.artificerResource;
    const delta = Number(target.dataset.artificerDelta);
    if (!["flashOfGenius", "defensiveField", "spellStoringItem"].includes(resourceId) ||
        !Number.isInteger(delta) || Math.abs(delta) !== 1) return;
    updateCurrentSession((draft) => {
      adjustArtificerResource(draft, resourceId, delta);
      return draft;
    }, { kind: "artificer-resource-adjust", resourceId, delta });
  });
  boundArtificerResourceRoots.add(panel);
}

function bindMeleeControls(root = document) {
  bindClickAction(root, "[data-melee-toggle]", "melee-toggle-expand");
}

function persistLoreNoteField(input) {
  if (!isActiveSheetTarget(input)) return;
  const context = getSessionContext();
  const noteId = input.dataset.noteId;
  const field = input.dataset.noteField;
  if (!noteId || !["title", "text"].includes(field)) return;
  const value = input.value;
  const current = getState().lore?.noteEntries?.find((note) => note.id === noteId);
  const noteKey = getLoreNoteKey(noteId);
  if (!current || (current[field] === value && !failedLoreNoteIds.has(noteKey))) return;
  updateSessionState(context, (draft) => {
    const updated = updateNoteEntry(draft.lore.noteEntries, noteId, field, value);
    if (!updated.issue) draft.lore.noteEntries = updated.entries;
    return draft;
  }, { metadata: { kind: "lore-note-edit", noteId, field } });
}

function flushLoreNotes() {
  document.querySelectorAll("#loreNotesRoot [data-note-field]").forEach((input) => {
    persistLoreNoteField(input);
  });
}

function bindLoreNoteControls() {
  const root = document.getElementById("loreNotesRoot");
  if (!root || boundElements.has(root)) return;
  root.addEventListener("input", (event) => {
    const input = event.target.closest?.("[data-note-field]");
    if (!input || !root.contains(input) || !isActiveSheetTarget(input) || input.dataset.composing === "true") return;
    persistLoreNoteField(input);
  });
  root.addEventListener("change", (event) => {
    const input = event.target.closest?.("[data-note-field]");
    if (input && root.contains(input) && isActiveSheetTarget(input)) persistLoreNoteField(input);
  });
  root.addEventListener("blur", (event) => {
    const input = event.target.closest?.("[data-note-field]");
    if (input && root.contains(input) && isActiveSheetTarget(input)) persistLoreNoteField(input);
  }, true);
  root.addEventListener("compositionstart", (event) => {
    const input = event.target.closest?.("[data-note-field]");
    if (input) input.dataset.composing = "true";
  });
  root.addEventListener("compositionend", (event) => {
    const input = event.target.closest?.("[data-note-field]");
    if (!input || !isActiveSheetTarget(input)) return;
    input.dataset.composing = "false";
    persistLoreNoteField(input);
  });
  root.addEventListener("click", async (event) => {
    const target = event.target.closest?.("button");
    if (!target || !root.contains(target) || !isActiveSheetTarget(target)) return;
    const card = target.closest("[data-note-id]");
    if (target.matches("[data-note-add]")) {
      const entries = getState().lore?.noteEntries;
      if (validateNoteEntries(entries)) return;
      const id = globalThis.crypto?.randomUUID?.() ??
        `note-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      setLoreNoteExpanded(id, true);
      updateCurrentSession((draft) => {
        const created = createNoteEntry(draft.lore.noteEntries, {
          id,
          title: "Новая заметка",
          text: "",
        });
        if (!created.issue) draft.lore.noteEntries = created.entries;
        return draft;
      });
      [...document.querySelectorAll("#loreNotesRoot [data-note-id]")].find((entry) => entry.dataset.noteId === id)
        ?.querySelector('[data-note-field="title"]')?.focus();
      return;
    }
    if (!card) return;
    const noteId = card.dataset.noteId;
    if (target.matches("[data-note-toggle]")) {
      const opening = target.getAttribute("aria-expanded") !== "true";
      if (!opening) flushLoreNotes();
      setLoreNoteExpanded(noteId, opening);
      const entry = getState().lore.noteEntries.find((note) => note.id === noteId);
      if (entry) {
        const editor = card.querySelector(".lore-note-editor");
        editor.hidden = !opening;
        setNoteToggleState(target, opening, usesSheetShell(getState().profile?.id, "sheet"));
      }
      return;
    }
    if (target.matches("[data-note-collapse]")) {
      flushLoreNotes();
      setLoreNoteExpanded(noteId, false);
      card.querySelector(".lore-note-editor").hidden = true;
      const toggle = card.querySelector("[data-note-toggle]");
      setNoteToggleState(toggle, false, usesSheetShell(getState().profile?.id, "sheet"));
      return;
    }
    if (target.matches("[data-note-delete]")) {
      flushLoreNotes();
      const entry = getState().lore.noteEntries.find((note) => note.id === noteId);
      const title = entry?.title.trim() || "Без названия";
      const confirmed = await openConfirmSheet({
        title: "Удалить заметку?",
        message: `Заметка «${title}» будет удалена из листа.`,
        confirmLabel: "Удалить",
        cancelLabel: "Оставить",
        tone: "danger",
      });
      if (!confirmed) return;
      updateCurrentSession((draft) => {
        const deleted = deleteNoteEntry(draft.lore.noteEntries, noteId);
        if (!deleted.issue) draft.lore.noteEntries = deleted.entries;
        return draft;
      });
      setLoreNoteExpanded(noteId, false);
      clearLoreNoteStatus(noteId);
      failedLoreNoteIds.delete(getLoreNoteKey(noteId));
    }
  });
  root.querySelectorAll("[data-note-field]").forEach((input) => {
    input.dataset.noteId = input.closest("[data-note-id]").dataset.noteId;
  });
  boundElements.add(root);
}

function bindSpellSlotSelectors() {
  document.querySelectorAll("[data-spell-slot-select]").forEach((select) => {
    if (boundElements.has(select)) return;
    select.addEventListener("change", () => {
      if (!isActiveSheetTarget(select)) return;
      const panel = select.closest("[data-panel]");
      if (panel && !panel.classList.contains("is-active")) return;
      const spellId = select.dataset.spellSlotSelect;
      const slotLevel = Number(select.value);
      setSpellSlotChoice(spellId, slotLevel, getState().profile?.id ?? "aurelia");
      const button = select.closest(".spell-card")?.querySelector('[data-action="spell-cast"][data-spell-mode="slot"]');
      if (button) button.dataset.slotLevel = String(slotLevel);
      const state = getState();
      const spell = buildCharacterSpellCollections(state).spells.find((entry) => entry.id === spellId);
      const hint = select.closest(".spell-card")?.querySelector(".spell-personal-hint");
      if (spell && hint) {
        hint.textContent = getSpellPersonalHint(spell, getDerivedStats(state), slotLevel) ?? "";
      }
    });
    boundElements.add(select);
  });
}

function bindUi(root = document) {
  bindEditableFields(root);
  bindActionButtons(root);
  bindInventoryFields(root);
  bindEffectFields(root);
  bindSpellsControls(root);
  bindMeleeControls(root);
  bindLoreNoteControls();
  bindArtificerResourceControls();
  bindSpellSlotSelectors();
  bindSaraFilters();
}

function bindProfileRoot(profile) {
  if (profile && profile.dataset.saraSkillSearchBound !== "true") {
    profile.addEventListener("input", (event) => {
      handleLegacySkillSearchInput(profile, event);
    });
    profile.addEventListener("click", (event) => {
      const button = event.target.closest("[data-open-character-roll]");
      if (!button || !profile.contains(button) || !isActiveSheetTarget(button)) return;
      const result = openSaraBattleCommand("character-roll", button, {
        rollPreset: { kind: button.dataset.rollKind, id: button.dataset.rollId },
      });
      if (!result.ok) showPersistenceWarning(`Не удалось открыть бросок: ${result.reason}`);
    });
    profile.dataset.saraSkillSearchBound = "true";
  }
  applyLegacySkillSearchOnRender(profile);
}

function bindSaraFilters() {
  bindProfileRoot(document.getElementById("profilePanel"));
  bindProfileRoot(document.getElementById("sheetPanel"));
  const inventory = document.getElementById("inventoryPanel");
  if (inventory && inventory.dataset.saraInventorySearchBound !== "true") {
    inventory.addEventListener("input", (event) => {
      const input = event.target.closest("[data-sara-inventory-search]");
      if (!input || input.closest("[hidden]")) return;
      updateInventorySearchVisibility(inventory);
    });
    inventory.addEventListener("click", (event) => {
      handleInventoryFilterClick(event, inventory);
    });
    inventory.dataset.saraInventorySearchBound = "true";
  }
  if (inventory) {
    updateInventorySearchVisibility(inventory);
  }
}

function renderSpellLibraryIfNeeded(state, derived) {
  const panel = document.getElementById("spellLibraryPanel");
  const tabPanel = panel?.closest('[data-panel="spell-library"]');

  if (!panel || !tabPanel || tabPanel.hidden) {
    spellLibraryDirty = true;
    return;
  }

  renderSpellLibrary(panel, state, derived);
  bindSpellLibraryControls(panel);
  spellLibraryDirty = false;
}

function syncLoreBackButton(tabId) {
  const page = document.querySelector(".page");
  if (tabId !== "lore" && page) delete page.dataset.loreFrom;
  const button = document.querySelector("[data-action='hero-back']");
  if (button) button.hidden = !(tabId === "lore" && page?.dataset.loreFrom === "hero");
}

function handleTabActivation(tabId) {
  syncLoreBackButton(tabId);
  const state = getState();
  if (getClassModule(state.profile?.id) === "monk") {
    renderSaraTab(tabId, state, getDerivedStats(state));
    return;
  }
  if (isSheetVisible && legacyDirtyPanels.has(tabId)) {
    renderLegacyPanel(tabId, state, getDerivedStats(state));
    bindUi(document);
  }
  if (tabId !== "spell-library" || !spellLibraryDirty) {
    return;
  }

  renderSpellLibraryIfNeeded(state, getDerivedStats(state));
}

function renderProfilePanels(state, derived) {
  renderProfile(document.getElementById("profilePanel"), state, derived, { part: "summary" });
  renderProfile(document.getElementById("sheetPanel"), state, derived, { part: "sheet" });
}

if (typeof document !== "undefined") {
  bindHeroActions();
  document.addEventListener?.("sara:hero-pins-changed", () => {
    const state = getState();
    renderProfilePanels(state, getDerivedStats(state));
    bindUi(document);
  });
}

function renderSaraTab(tabId, state, derived) {
  if (tabId === "profile") {
    renderProfile(document.getElementById("profilePanel"), state, derived, { part: "summary" });
  } else if (tabId === "sheet") {
    renderProfile(document.getElementById("sheetPanel"), state, derived, { part: "sheet" });
  } else if (tabId === "melee") {
    const meleePanel = document.getElementById("meleePanel");
    renderMeleePanel(state, derived);
    bindBattleConsole(meleePanel ?? document, {
      onNavigate: (tabId) => {
        if (!activeTabsController?.(tabId, true)) {
          throw new Error("Выбранная вкладка недоступна.");
        }
      },
    });
  } else if (tabId === "techniques") {
    renderTechniquesPanel(state);
  } else if (tabId === "technique-book") {
    renderTechniqueBookPanel(state);
  } else if (tabId === "inventory") {
    renderInventoryPanel(state);
  } else if (tabId === "lore") {
    renderLorePanel(state);
  }
  bindUi(document);
}

function renderLegacyPanel(tabId, state, derived) {
  if (tabId === "profile") {
    const profilePanel = document.getElementById("profilePanel");
    renderProfile(profilePanel, state, derived, { part: "summary" });
    const armorBreakdown = renderArmorClassBreakdown(state, derived);
    if (profilePanel && armorBreakdown) {
      profilePanel.insertAdjacentHTML("beforeend", armorBreakdown);
    }
  } else if (tabId === "sheet") {
    renderProfile(document.getElementById("sheetPanel"), state, derived, { part: "sheet" });
  } else if (tabId === "infusions") {
    const infusionsPanel = document.getElementById("infusionsPanel");
    if (infusionsPanel) {
      const infusionMarkup = renderInfusionsPanel(state);
      if (infusionsPanel.innerHTML !== infusionMarkup) infusionsPanel.innerHTML = infusionMarkup;
    }
  } else if (tabId === "melee") {
    renderMeleePanel(state, derived);
    bindBattleConsole(document.getElementById("meleePanel") ?? document);
  } else if (tabId === "techniques") {
    renderTechniquesPanel(state);
  } else if (tabId === "technique-book") {
    renderTechniqueBookPanel(state);
  } else if (tabId === "spells") {
    renderSpells(document.getElementById("spellsPanel"), state, derived);
  } else if (tabId === "inventory") {
    renderInventoryPanel(state);
  } else if (tabId === "lore") {
    renderLorePanel(state);
  }
  legacyDirtyPanels.delete(tabId);
}

function renderApp() {
  spellLibraryDirty = true;
  const state = getState();
  if (!isSheetVisible) return;
  const derived = getDerivedStats(state);

  const profilePanel = document.getElementById("profilePanel");
  const spellsPanel = document.getElementById("spellsPanel");
  const page = document.querySelector(".page");
  if (page) page.toggleAttribute("data-task-open",
    hasCapability(state.profile?.id, "battleConsole") && isWorkspaceOpen());

  renderHeader(state, derived);
  syncThemePreferenceControl(state.profile?.id);
  renderPortraitMedia(state);
  bindHeroPortrait();
  renderHeroPortrait(state);
  renderQuickStats(state, derived);
  renderSidebarSummary(state);

  if (getClassModule(state.profile?.id) === "monk") {
    const owner = getSessionContext();
    const controls = document.querySelector("[data-sara-task-scene-controls]");
    const controlMarkup = renderSaraEndBattleButton(state, owner);
    if (controls && controls.innerHTML !== controlMarkup) controls.innerHTML = controlMarkup;
    updateSaraHudRegion(
      document.querySelector("[data-sara-task-dock] [data-sara-task-hud]"),
      getSaraHudModel(state, derived),
      { presentation: "task" },
    );
    if (!page?.hasAttribute("data-task-open")) {
      renderSaraTab(page?.dataset.activeTab ?? "profile", state, derived);
    }
    initPortraitControls();
    return;
  }
  const sceneControls = document.querySelector("[data-sara-task-scene-controls]");
  if (sceneControls) sceneControls.replaceChildren();

  const activeTab = page?.dataset.activeTab;
  if (activeTab === "spell-library" || LEGACY_PANEL_IDS.includes(activeTab)) {
    LEGACY_PANEL_IDS.forEach((tabId) => legacyDirtyPanels.add(tabId));
    if (activeTab !== "spell-library") renderLegacyPanel(activeTab, state, derived);
  } else {
    LEGACY_PANEL_IDS.forEach((tabId) => renderLegacyPanel(tabId, state, derived));
  }
  renderSpellLibraryIfNeeded(state, derived);

  bindUi(document);
  bindBattleConsole(document.getElementById("meleePanel") ?? document);
  initPortraitControls();
}

function syncThemePreferenceControl(characterId) {
  const control = document.getElementById("themePreference");
  if (!characterId) return;
  const preferences = readAppPreferences();
  const selectedTheme = getSelectedCharacterTheme(
    characterId,
    preferences.status === "loaded" ? preferences.preferences : null,
  );
  if (control) control.value = selectedTheme;
  const page = document.querySelector(".page");
  if (getClassModule(characterId) === "monk" && page) {
    page.dataset.saraTheme = selectedTheme === "character" ? "reference" : selectedTheme;
  }
  const status = document.getElementById("themePreferenceStatus");
  if (status && preferences.status !== "loaded" && preferences.status !== "missing") {
    status.textContent = preferences.status === "invalid"
      ? "Сохранённые настройки оформления повреждены. Текущая тема выбрана временно; исходные настройки не изменены."
      : "Настройки оформления недоступны. Текущая тема выбрана временно.";
    status.hidden = false;
  } else if (status && !status.dataset.themeWriteFailure) {
    status.textContent = "";
    status.hidden = true;
  }
}

function handleThemePreferenceChange(control) {
  const characterId = getState().profile?.id;
  const status = document.getElementById("themePreferenceStatus");
  if (!characterId || !["character", "teal-slate", "wine-gold", "steel-brass"].includes(control.value)) {
    if (status) {
      status.textContent = "Не удалось изменить оформление: выбрана неизвестная тема.";
      status.hidden = false;
    }
    return;
  }
  const themeId = control.value === "character" ? null : control.value;
  setRuntimeCharacterThemeOverride(characterId, themeId);
  const preferences = readAppPreferences();
  applyResolvedTheme(resolveCharacterTheme(
    characterId,
    preferences.status === "loaded" ? preferences.preferences : null,
  ));
  if (getClassModule(characterId) === "monk") {
    const page = document.querySelector(".page");
    if (page) page.dataset.saraTheme = themeId ?? "reference";
  }
  if (preferences.status === "invalid" || preferences.status === "unavailable") {
    if (status) {
      status.textContent = preferences.status === "invalid"
        ? "Настройки оформления повреждены. Тема действует до перезапуска; сохранённые настройки не изменены."
        : "Настройки оформления недоступны. Тема действует до перезапуска.";
      status.hidden = false;
    }
    return;
  }
  const nextPreferences = preferences.status === "loaded"
    ? preferences.preferences : {};
  const themeOverrides = { ...(nextPreferences.themeOverrides ?? {}) };
  if (themeId == null) delete themeOverrides[characterId];
  else themeOverrides[characterId] = themeId;
  const saved = saveAppPreferences({ ...nextPreferences, themeOverrides });
  if (!saved.ok) {
    if (status) {
      status.textContent = "Оформление действует до перезапуска, но настройку не удалось сохранить.";
      status.hidden = false;
      status.dataset.themeWriteFailure = "true";
    }
    return;
  }
  clearRuntimeCharacterThemeOverride(characterId);
  if (status) {
    status.textContent = "";
    status.hidden = true;
    delete status.dataset.themeWriteFailure;
  }
}

function isActiveSheetTarget(target) {
  return isSheetVisible && target?.isConnected &&
    document.querySelector(".page")?.dataset.screen === "sheet" &&
    !target.closest("[hidden]");
}

function isVisibleSheetField(element) {
  const panel = element.closest("[data-panel]");
  return isActiveSheetTarget(element) && (!panel || panel.classList.contains("is-active"));
}

function hasActiveComposition() {
  return document.activeElement?.dataset?.composing === "true" ||
    Boolean(document.querySelector("[data-composing='true']:focus"));
}

function flushEditableFields() {
  if (hasActiveComposition()) {
    showPersistenceWarning("Завершите ввод текста и дождитесь окончания IME-композиции перед переключением.");
    return false;
  }
  const context = getSessionContext();
  const bindings = [...document.querySelectorAll("[data-bind]")]
    .filter(isVisibleSheetField)
    .map((element) => ({ path: element.dataset.bind, value: parseInputValue(element) }));
  const itemFields = [...document.querySelectorAll("[data-bind-item-field]")]
    .filter(isVisibleSheetField)
    .map((element) => ({
      itemId: element.dataset.itemId,
      field: element.dataset.bindItemField,
      value: element.type === "number" || element.dataset?.number === "true"
          ? (element.value === "" ? 0 : Number(element.value)) : element.value
    }));
  const effectFields = [...document.querySelectorAll("[data-bind-effect-field]")]
    .filter(isVisibleSheetField)
    .map((element) => ({
      effectId: element.dataset.effectId,
      field: element.dataset.bindEffectField,
      value: element.value
    }));
  const noteFields = [...document.querySelectorAll("#loreNotesRoot [data-note-field]")]
    .filter(isVisibleSheetField)
    .map((element) => ({
      noteId: element.dataset.noteId,
      field: element.dataset.noteField,
      value: element.value
    }));
  const saraBindingError = bindings
    .map(({ path, value }) => getSaraBoundValueError(getState(), path, value))
    .find(Boolean);
  if (saraBindingError) {
    showPersistenceWarning(saraBindingError);
    return false;
  }
  const invalidQuantity = itemFields.find((entry) =>
    entry.field === "quantity" &&
    (!Number.isInteger(entry.value) || entry.value < 0));
  if (invalidQuantity) {
    showPersistenceWarning("Количество предмета должно быть неотрицательным целым числом.");
    return false;
  }
  const invalidBoundItem = itemFields.find((entry) =>
    entry.field === "attuned" && typeof entry.value !== "boolean");
  if (invalidBoundItem) {
    showPersistenceWarning("Состояние настройки предмета должно быть выбрано.");
    return false;
  }
  if (bindings.length || itemFields.length || effectFields.length || noteFields.length) {
    const result = updateSessionState(context, (draft) => {
      bindings.forEach(({ path, value }) => setByPathOnObject(draft, path, value));
      itemFields.forEach(({ itemId, field, value }) => {
        const item = ensureInventoryState(draft).items.find((entry) => entry.id === itemId);
        if (item) setByPathOnObject(item, field, value);
      });
      effectFields.forEach(({ effectId, field, value }) => {
        const effect = ensureEffectsState(draft).find((entry) => entry.id === effectId);
        if (effect) effect[field] = value;
      });
      noteFields.forEach(({ noteId, field, value }) => {
        const updated = updateNoteEntry(draft.lore.noteEntries, noteId, field, value);
        if (!updated.issue) draft.lore.noteEntries = updated.entries;
      });
      return draft;
    }, { metadata: { kind: "switch-input-flush" } });
    if (result.status !== "applied") {
      showPersistenceWarning("Не удалось завершить ввод перед переключением.");
      return false;
    }
    if (!result.persistence.ok) {
      showPersistenceWarning("Последние поля введены, но не сохранены. Переключение отменено.");
      return false;
    }
  }
  return true;
}

function getAllowedTabs(characterId) {
  return getCharacterDescriptor(characterId).tabs;
}

function configureTabs(characterId) {
  const context = getSessionContext();
  activeTabsController = initTabs(handleTabActivation, {
    tabs: getAllowedTabs(characterId),
    characterId,
    sessionGeneration: context.sessionGeneration,
    beforeActivate: (fromTab, toTab) => {
      flushLoreNotes();
      prepareWorkspaceTabTransition(fromTab, toTab);
      if (fromTab === "melee" && toTab !== "melee") {
        clearBattleConsolePresentation(document.getElementById("meleePanel"));
      }
    },
    getLastTab: (id) => {
      const saved = readAppPreferences();
      return saved.status === "loaded" ? saved.preferences.lastTab?.[id] : null;
    },
    onTabChange: (id, tabId, generation) => {
      if (generation !== getSessionContext().sessionGeneration) return;
      persistPreferences({
        lastCharacterId: id,
        lastTab: { [id]: tabId }
      });
    }
  });
  return activeTabsController;
}

function showPicker(message = "", isError = false) {
  resetProfileEditing();
  const meleePanel = document.getElementById("meleePanel");
  clearBattleConsolePresentation(meleePanel);
  resetSceneUi(meleePanel);
  const page = document.querySelector(".page");
  const picker = document.getElementById("characterPicker");
  const status = document.getElementById("characterPickerStatus");
  const choices = document.getElementById("characterChoices");
  if (!page || !picker || !status || !choices) return;
  isSheetVisible = false;
  presentationOwner = null;
  configureSaraPresentation(null);
  page.dataset.screen = "characters";
  syncSaraUxClass();
  picker.hidden = false;
  document.title = "Выбор персонажа — D&D";
  status.textContent = message;
  status.classList.toggle("character-picker__error", isError);
  choices.replaceChildren();
  listCharacterChoices().forEach((choice) => {
    choices.append(renderCharacterChoice(choice, {
      onOpen: () => selectCharacter(choice.id),
      onPortraitSaved: resetPortraitForCharacter,
    }));
  });
}

function showSaraSetup(context) {
  const choices = document.getElementById("characterChoices");
  const status = document.getElementById("characterPickerStatus");
  if (!choices || !status) return;
  const state = getState();
  const derived = getDerivedStats(state);
  status.textContent = "Новое сохранение Сары: выберите восстановление после отдыха или вручную укажите остатки. До подтверждения сохранение не создаётся.";
  choices.innerHTML = `
    <form class="character-setup" id="saraSetupForm">
      <label class="field-label">Начальное состояние
        <select class="input" name="mode">
          <option value="rest">После отдыха</option>
          <option value="manual">Указать остатки</option>
        </select>
      </label>
      <div class="character-setup__fields">
        <label class="field-label">ХП<input class="input" name="hp" type="number" min="0" max="${derived.maxHitPoints}" step="1" value="${derived.maxHitPoints}"></label>
        <label class="field-label">Ци<input class="input" name="ki" type="number" min="0" max="${derived.monk.kiMaximum}" step="1" value="${derived.monk.kiMaximum}"></label>
        <label class="field-label">Отработано<input class="input" name="practiced" type="number" min="0" max="${derived.monk.practicedMaximum}" step="1" value="${derived.monk.practicedMaximum}"></label>
        <label class="field-label">Внушение<input class="input" name="suggestion" type="number" min="0" max="1" step="1" value="1"></label>
        <label class="field-label">Оставшиеся кости хитов<input class="input" name="hitDice" type="number" min="0" max="${state.profile.level}" step="1" value="${state.profile.level}"></label>
      </div>
      <button class="btn" type="submit">Подтвердить создание листа Сары</button>
      <button class="btn btn--utility" type="button" data-setup-retry hidden>Повторить сохранение</button>
      <button class="btn btn--utility" type="button" data-setup-cancel>Отмена</button>
      <p class="character-setup__status" role="status"></p>
    </form>
  `;
  const form = document.getElementById("saraSetupForm");
  const retry = form.querySelector("[data-setup-retry]");
  const formStatus = form.querySelector(".character-setup__status");
  let confirmedInMemory = false;
  form.querySelector("[data-setup-cancel]").addEventListener("click", () => {
    showPicker("Создание Сары отменено; сохранение не создано.");
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (confirmedInMemory || !isCurrentSession(context)) return;
    const data = new FormData(form);
    const maximums = {
      hp: derived.maxHitPoints,
      ki: derived.monk.kiMaximum,
      practiced: derived.monk.practicedMaximum,
      suggestion: 1,
      hitDice: state.profile.level
    };
    const values = {};
    if (data.get("mode") === "manual") {
      for (const [field, maximum] of Object.entries(maximums)) {
        const value = Number(data.get(field));
        if (!Number.isInteger(value) || value < 0 || value > maximum) {
          formStatus.textContent = `${field}: введите целое число от 0 до ${maximum}.`;
          return;
        }
        values[field] = value;
      }
    } else {
      values.hp = derived.maxHitPoints;
      values.ki = derived.monk.kiMaximum;
      values.practiced = derived.monk.practicedMaximum;
      values.suggestion = 1;
      values.hitDice = state.profile.level;
    }
    const confirmed = await openConfirmSheet({
      title: "Создать лист Сары?",
      message: "Будет создано и сохранено начальное состояние листа.",
      confirmLabel: "Создать",
      cancelLabel: "Отмена",
    });
    if (!confirmed || !isCurrentSession(context)) return;
    const result = updateSessionState(context, (draft) => {
      draft.combat.hp.current = values.hp;
      draft.combat.hp.temp = 0;
      draft.combat.ki.current = values.ki;
      draft.combat.practiced.current = values.practiced;
      draft.combat.hitDice.remaining = values.hitDice;
      draft.spellcasting.racialSpells.find((spell) => spell.id === "suggestion-2014").uses.current = values.suggestion;
      return draft;
    }, {
      operationId: `create-sara:${context.sessionGeneration}`,
      metadata: { kind: "sara-create" }
    });
    if (result.status !== "applied") {
      formStatus.textContent = result.reason;
      return;
    }
    confirmedInMemory = true;
    if (!result.persistence.ok) {
      formStatus.textContent = "Состояние создано в памяти, но сохранение не удалось. Повторите запись без повторного создания.";
      retry.hidden = false;
      form.querySelector("[data-setup-cancel]").disabled = true;
      return;
    }
    completeCharacterOpen(context.characterId);
  });
  retry.addEventListener("click", () => {
    if (!confirmedInMemory || !isCurrentSession(context)) return;
    const result = retryPersistedState();
    if (!result.ok) {
      formStatus.textContent = "Сохранение не удалось; попробуйте ещё раз.";
      return;
    }
    completeCharacterOpen(context.characterId);
  });
}

function configureSaraPresentation(characterId) {
  const page = document.querySelector(".page");
  const menu = document.querySelector(".service-menu");
  const menuSummary = menu?.querySelector("summary");
  const menuContent = menu?.querySelector(".service-menu__content");
  const portrait = document.querySelector(".sidebar-section--portrait");
  const summary = document.querySelector(".sidebar-section--summary");
  const sidebar = document.querySelector(".sidebar");
  const mediaSlot = document.getElementById("saraProfileMediaSlot");
  const isSheetShell = usesSheetShell(characterId, "sheet");
  const isBattleConsole = hasCapability(characterId, "battleConsole");
  const isMonk = getClassModule(characterId) === "monk";
  const actionsTab = document.querySelector('.tab-btn[data-tab="melee"]');
  if (page) {
    if (characterId) {
      page.dataset.characterId = characterId;
      page.dataset.shell = isSheetShell ? "sheet" : "legacy";
    } else {
      delete page.dataset.characterId;
      delete page.dataset.shell;
    }
    syncSaraUxClass();
    if (isMonk) {
      const preferences = readAppPreferences();
      const selectedTheme = getSelectedCharacterTheme(
        characterId,
        preferences.status === "loaded" ? preferences.preferences : null,
      );
      page.dataset.saraTheme = selectedTheme === "character" ? "reference" : selectedTheme;
    } else {
      delete page.dataset.saraTheme;
      page.removeAttribute("data-task-open");
    }

    if (isMonk && !saraFocusModeBound) {
      document.addEventListener("focusin", (event) => {
        const target = event.target;
        if (target?.matches?.("input, textarea, select")) {
          target.dataset.saraEditStart = target.value;
          delete target.dataset.saraDirty;
        }
      });
      document.addEventListener("input", (event) => {
        const target = event.target;
        if (target?.matches?.("input, textarea, select") &&
            document.querySelector(".page")?.contains(target)) {
          target.dataset.saraDirty = "true";
        }
      });
      const update = () => {
        const currentPage = document.querySelector(".page");
        const active = document.activeElement;
        const isTextEditor = usesSheetShell(currentPage?.dataset.characterId, "sheet") &&
          active?.matches?.("input:not([type=button]):not([type=submit]), textarea, select") &&
          currentPage.contains(active) &&
          !active.closest("[data-task-open]");
        currentPage?.toggleAttribute("data-sara-text-entry", Boolean(isTextEditor));
      };
      document.addEventListener("focusin", update);
      document.addEventListener("focusout", (event) => requestAnimationFrame(() => {
        if (!document.activeElement?.matches?.("input, textarea, select")) {
          delete event.target.dataset.saraDirty;
          delete event.target.dataset.saraEditStart;
        }
        update();
      }));
      saraFocusModeBound = true;
    }
  }
  if (menu) menu.open = !isSheetShell;
  if (menuSummary) menuSummary.hidden = !isSheetShell;
  if (menuContent) menuContent.hidden = false;
  applyShellSidebarPresentation({
    sidebar,
    summary,
    portrait,
    mediaSlot,
    actionsTab,
    isBattleConsole,
  });
  const warning = document.getElementById("saveWarning");
  const warningRegion = isSheetShell
    ? document.getElementById("saraSaveStatus")
    : document.querySelector(".topbar");
  if (warning && warningRegion) warningRegion.append(warning);
}

function completeCharacterOpen(characterId, warning = "") {
  resetProfileEditing(characterId);
  const meleePanel = document.getElementById("meleePanel");
  clearBattleConsolePresentation(meleePanel);
  resetSceneUi(meleePanel);
  const context = getSessionContext();
  presentationOwner = {
    characterId: context.characterId,
    sessionGeneration: context.sessionGeneration,
  };
  const page = document.querySelector(".page");
  const picker = document.getElementById("characterPicker");
  if (picker) picker.hidden = true;
  if (page) page.dataset.screen = "sheet";
  syncSaraUxClass();
  isSheetVisible = true;
  configureSaraPresentation(characterId);
  const preferences = readAppPreferences();
  applyResolvedTheme(resolveCharacterTheme(
    characterId,
    preferences.status === "loaded" ? preferences.preferences : null,
  ));
  clearTechniqueDrafts(characterId);
  activateLoreCharacter(characterId);
  showPersistenceWarning("");
  configureTabs(characterId);
  if (warning) showPersistenceWarning(warning);
  renderApp();
  if (preferences.status === "invalid" || preferences.status === "unavailable") {
    const status = document.getElementById("themePreferenceStatus");
    if (status) {
      status.textContent = preferences.status === "invalid"
        ? "Настройки оформления повреждены; сохранённые настройки не изменены."
        : "Настройки оформления недоступны; тема действует только в текущем сеансе.";
      status.hidden = false;
    }
  }
}

async function selectCharacter(characterId) {
  if (switchingCharacter) return;
  switchingCharacter = true;
  closeConfirmationSheet();
  try {
    try {
      await ensureCharacterLoaded(characterId);
    } catch (error) {
      const reason = `Не удалось загрузить персонажа ${characterId}: ${error?.message ?? "ошибка загрузки"}`;
      if (isSheetVisible) showPersistenceWarning(reason);
      else showPicker(reason, true);
      return;
    }
    const activeContext = getSessionContext();
    if (!isCurrentSession(activeContext)) return;
    const discardChangedDraft = isSheetVisible && hasChangedTechniqueDraft(activeContext)
      ? await openConfirmSheet({
          title: "Отбросить черновик техник?",
          message: "Изменённый черновик техник будет отброшен перед переходом.",
          confirmLabel: "Отбросить и перейти",
          cancelLabel: "Остаться",
          tone: "danger",
        })
      : false;
    if (!isCurrentSession(activeContext)) return;
    if (isSheetVisible && hasChangedTechniqueDraft(activeContext) && !discardChangedDraft) return;
    let workspaceTransition;
    if (isSheetVisible && hasDirtyWorkspaceInput()) {
      const confirmed = await openConfirmSheet({
        title: "Закрыть незавершённый ввод?",
        message: "Незавершённый ввод в рабочей панели будет закрыт без применения.",
        confirmLabel: "Закрыть без применения",
        cancelLabel: "Остаться",
        tone: "danger",
      });
      if (!confirmed || !isCurrentSession(activeContext)) return;
      workspaceTransition = prepareWorkspaceCharacterTransition(characterId, null, { confirmed: true });
    } else {
      workspaceTransition = prepareWorkspaceCharacterTransition(characterId);
    }
    if (!workspaceTransition.ok) {
      showPersistenceWarning(workspaceTransition.reason);
      return;
    }
    if (isSheetVisible) {
      if (!flushEditableFields()) return;
      const saved = retryPersistedState();
      if (!saved.ok) {
        showPersistenceWarning("Не удалось сохранить текущего персонажа. Переключение отменено; повторите сохранение.");
        return;
      }
    }
    const opened = openCharacterSession(characterId, loadCharacterState);
    if (opened.status === "invalid" || opened.status === "unavailable") {
      if (isSheetVisible) {
        showPersistenceWarning(`Не удалось открыть ${characterId}: ${opened.reason}. Текущий лист оставлен без изменений.`);
      } else {
        showPicker(`Не удалось открыть ${characterId}: ${opened.reason}`, true);
      }
      return;
    }
    if (discardChangedDraft) clearTechniqueDrafts(activeContext.characterId);
    const shouldPersistOpenState = opened.status === "missing" ||
      opened.migrations?.includes("sara-starter-manifest");
    let openWarning = "";
    if (shouldPersistOpenState) {
      const persisted = retryPersistedState();
      if (!persisted.ok) {
        openWarning = usesSheetShell(characterId, "sheet")
          ? "Сара открыта в памяти, но её начальное состояние или принятие инвентаря не сохранено. Повторите сохранение."
          : "Аурелия открыта, но defaults не сохранены. Повторите сохранение.";
      }
    }
    const preferences = readAppPreferences();
    const oldCharacterId = preferences.status === "loaded"
      ? preferences.preferences.lastCharacterId
      : null;
    if (oldCharacterId && oldCharacterId !== characterId) clearTechniqueDrafts(oldCharacterId);
    completeCharacterOpen(characterId, openWarning);
  } finally {
    switchingCharacter = false;
  }
}

async function returnToCharacterPicker() {
  if (switchingCharacter || !isSheetVisible) return;
  switchingCharacter = true;
  closeConfirmationSheet();
  try {
    const context = getSessionContext();
    if (!isCurrentSession(context)) return;
    const discardChangedDraft = hasChangedTechniqueDraft(context);
    if (discardChangedDraft) {
      const confirmed = await openConfirmSheet({
        title: "Отбросить черновик техник?",
        message: "Изменённый черновик техник будет отброшен перед переходом.",
        confirmLabel: "Отбросить и перейти",
        cancelLabel: "Остаться",
        tone: "danger",
      });
      if (!confirmed) return;
      if (!isCurrentSession(context)) return;
    }
    let workspaceTransition;
    if (hasDirtyWorkspaceInput()) {
      const confirmed = await openConfirmSheet({
        title: "Закрыть незавершённый ввод?",
        message: "Незавершённый ввод в рабочей панели будет закрыт без применения.",
        confirmLabel: "Закрыть без применения",
        cancelLabel: "Остаться",
        tone: "danger",
      });
      if (!confirmed || !isCurrentSession(context)) return;
      workspaceTransition = prepareWorkspaceCharacterTransition(null, null, { confirmed: true });
    } else {
      workspaceTransition = prepareWorkspaceCharacterTransition(null);
    }
    if (!workspaceTransition.ok) {
      showPersistenceWarning(workspaceTransition.reason);
      return;
    }
    if (!flushEditableFields()) return;
    const saved = retryPersistedState();
    if (!saved.ok) {
      showPersistenceWarning("Не удалось сохранить текущего персонажа. Выбор персонажей не открыт.");
      return;
    }
    if (discardChangedDraft) clearTechniqueDrafts(context.characterId);
    showPersistenceWarning("");
    disposeWorkspaceOwner(context, "character-picker");
    showPicker();
  } finally {
    switchingCharacter = false;
  }
}

function bindAppControls() {
  document.querySelectorAll("[data-app-action]").forEach((button) => {
    if (boundElements.has(button)) return;
    button.addEventListener("click", () => {
      if (!button.isConnected) return;
      if (button.dataset.appAction === "choose-characters") returnToCharacterPicker();
      if (button.dataset.appAction === "retry-save") {
        const result = retryPersistedState();
        showPersistenceWarning(result.ok ? "" : "Сохранение не удалось. Попробуйте ещё раз.");
      }
    });
    boundElements.add(button);
  });
  document.querySelectorAll("[data-theme-preference]").forEach((control) => {
    if (boundElements.has(control)) return;
    control.addEventListener("change", () => {
      if (control.isConnected) handleThemePreferenceChange(control);
    });
    boundElements.add(control);
  });
}

function getTelegramWebApp() {
  return window.Telegram?.WebApp ?? null;
}

function initTelegramWebApp() {
  const tg = getTelegramWebApp();

  if (!tg) {
    console.warn("Telegram WebApp SDK is unavailable");
    return null;
  }

  try {
    tg.ready();
    tg.expand();

    document.documentElement.style.setProperty(
      "--tg-bg-color",
      tg.themeParams?.bg_color || "",
    );
    document.documentElement.style.setProperty(
      "--tg-text-color",
      tg.themeParams?.text_color || "",
    );
  } catch (error) {
    console.error("Failed to initialize Telegram WebApp", error);
    return null;
  }

  return tg;
}

function initApp() {
  initTelegramWebApp();
  initActionWorkspace();
  if (typeof document !== "undefined" && document.body && !isConfirmationTestMode()) {
    setConfirmationMode("sheet");
  }
  bindScrollTop();
  bindAppControls();
  bindHeaderMenus();
  const preferences = readAppPreferences();
  if (preferences.status === "loaded" && preferences.preferences.lastCharacterId) {
    selectCharacter(preferences.preferences.lastCharacterId);
    return;
  }
  if (preferences.status === "invalid" || preferences.status === "unavailable") {
    showPicker(
      "Настройки приложения повреждены или недоступны. Выберите персонажа вручную; сохранённые настройки не изменены.",
      true,
    );
  } else {
    showPicker();
  }
}

function debugDerived(character) {
  const derived = getDerivedStats(character);

  console.group("Derived debug");
  console.log("hasJackOfAllTrades", derived.hasJackOfAllTrades);
  console.log("abilityModifiers", derived.abilityModifiers);
  console.log("abilityChecks", derived.abilityChecks);
  console.log("savingThrows", derived.savingThrows);
  console.log("skills", derived.skills);
  console.log("spellSaveDc", derived.spellStats?.spellSaveDc);
  console.log("spellAttackBonus", derived.spellStats?.spellAttackBonus);
  console.log("initiative", derived.initiative);
  console.log("passivePerception", derived.passivePerception);
  console.groupEnd();
}

window.debug = {
  getState: () => getState(),
  getDerivedStats: (state) => getDerivedStats(state),
  debugDerived: (state) => debugDerived(state),
  subscribe: (listener) => subscribe(listener),
};

subscribe((_state, metadata) => {
  const context = getSessionContext();
  if (!isSheetVisible || !presentationOwner ||
      presentationOwner.characterId !== context.characterId ||
      presentationOwner.sessionGeneration !== context.sessionGeneration) return;
  reconcileWorkspaceAfterStateChange(_state, metadata);
  if (metadata?.kind === "lore-note-edit") {
    const key = `${_state.profile?.id ?? "aurelia"}:${metadata.noteId}`;
    if (metadata.persistenceResult?.ok) failedLoreNoteIds.delete(key);
    else failedLoreNoteIds.add(key);
    updateLoreNoteEditView(metadata);
    return;
  }
  if (metadata?.persistenceResult?.ok === false) {
    showPersistenceWarning("Изменения применены в памяти, но не сохранены. Повторите сохранение.");
  }
  if (metadata?.kind === "persistence-retry" && metadata.persistenceResult?.ok) {
    showPersistenceWarning("");
  }
  if (metadata?.kind === "reset") {
    resetProfileEditing(metadata.characterId);
    disposeWorkspaceOwner(getSessionContext(), "character-reset");
    clearTechniqueDrafts(metadata.characterId);
    resetPortraitForCharacter(metadata.characterId);
    activateLoreCharacter(metadata.characterId);
    configureTabs(metadata.characterId);
  }
  renderApp();
});

document.addEventListener("action-workspace-visibility-changed", (event) => {
  if (event.detail?.verificationRequired) {
    showPersistenceWarning("Не удалось подтвердить завершение боя. Повторное выполнение не выполнялось.");
  }
  if (event.detail?.reason === "battle-ended") {
    const panel = document.getElementById("meleePanel");
    clearBattleConsolePresentation(panel);
    resetSceneUi(panel);
    if (event.detail.persistenceFailed || event.detail.persistenceUnconfirmed) {
      showPersistenceWarning("Бой завершён в памяти. Повторите сохранение.");
    }
  }
  if (isSheetVisible) renderApp();
});

window.addEventListener("pagehide", flushLoreNotes);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushLoreNotes();
});

initApp();

let accountMenu = null;
let syncUpdates = null;
let decisionUi = null;

startSync({
  subscribeToState: subscribe,
  confirmUserSwitch: confirmAccountSwitch,
  onSynced: () => syncUpdates?.refresh(),
  onError: (error) => console.warn("Sync error", error),
})
  .then((running) => {
    if (running.status !== "running") return;
  const nameOf = (key) => getCharacterDescriptor(key)?.defaults?.profile?.name ?? key;
  decisionUi = mountDecisions({
    getDecisions: () => running.engine.getDecisions(),
    resolve: (characterId, choice) => running.engine.resolve(characterId, choice),
    nameOf,
    onResolved: async () => {
      await syncUpdates.update();
      running.engine
        .sync()
        .then(() => running.engine.sync())
        .then(() => syncUpdates.refresh())
        .catch((error) => console.warn("Sync error", error));
    },
    onClosed: () => syncUpdates?.refresh().catch((error) => console.warn("Sync update error", error)),
    onError: (error) => console.warn("Decision error", error),
  });
    syncUpdates = mountSyncUpdates({
      engine: running.engine,
      isSheetOpen: () => isSheetVisible,
      checkRemote: async () =>
        Boolean(
          await findRemoteUpdate({
            store: running.store,
            clientKey: getSessionContext().characterId,
          }),
        ),
      applyRemote: () =>
        applyRemoteIfAny({
          store: running.store,
          context: getSessionContext(),
          getState,
          updateSessionState,
          mergeCharacterState,
          getCharacterDescriptor,
        }),
      subscribeToState: subscribe,
      nameOf,
      onNoticesChanged: () => accountMenu?.refresh?.(),
      onOpenDecisions: () => decisionUi.open(),
      onSettled: () => {
        running.engine.sync().catch((error) => console.warn("Sync error", error));
      },
      onError: (error) => console.warn("Sync update error", error),
    });
    accountMenu = mountAccountMenu({
      account: running.account,
      getNotices: () => syncUpdates.notices(),
      getDecisionCount: () => syncUpdates.decisionCount(),
      onDecide: () => decisionUi.open(),
    });
    return syncUpdates.refresh();
  })
  .catch((error) => console.warn("Sync is unavailable", error));