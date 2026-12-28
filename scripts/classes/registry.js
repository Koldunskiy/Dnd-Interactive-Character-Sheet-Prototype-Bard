import { artificerClass } from "./artificer.js";
import { bardClass } from "./bard.js";
import { genericClass } from "./generic.js";
import { monkClass } from "./monk.js";

const definitions = new Map();

export function registerClassDefinition(definition) {
  if (!definition || typeof definition.id !== "string" || !definition.id) {
    throw new Error("Class definition needs a string id.");
  }
  if (typeof definition.resources !== "function") {
    throw new Error(`Class definition needs resources(): ${definition.id}.`);
  }
  if (definitions.has(definition.id)) {
    throw new Error(`Class definition is already registered: ${definition.id}.`);
  }
  definitions.set(definition.id, definition);
  return definition;
}

export function getClassDefinition(classId) {
  return definitions.get(classId) ?? null;
}

export function listClassDefinitions() {
  return [...definitions.values()];
}

export function getClassResources(classId, character, derived) {
  const definition = getClassDefinition(classId);
  if (!definition) return [];
  const resources = definition.resources(character, derived);
  return Array.isArray(resources) ? resources : [];
}

export function clampClassState(classId, nextState, getDerived) {
  const definition = getClassDefinition(classId);
  if (typeof definition?.clampState !== "function") return;
  definition.clampState(nextState, getDerived(nextState));
}

for (const definition of [bardClass, monkClass, artificerClass, genericClass]) registerClassDefinition(definition);
