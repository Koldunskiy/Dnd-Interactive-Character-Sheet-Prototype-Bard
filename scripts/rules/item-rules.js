// Rules for items whose behaviour cannot be derived from the saved item fields.
// Saved item arrays replace the defaults as a whole, so flags are resolved by item id at render time.
export const ITEM_RULES = Object.freeze({
  "amulet-of-health": Object.freeze({ equippable: true, attunable: true }),
  "dragonhide-belt-plus-2": Object.freeze({ equippable: true, attunable: true }),
  "insignia-of-claws": Object.freeze({ equippable: true }),
  "arcane-armor-boots": Object.freeze({ equippable: true, attunable: true }),
  "arcane-armor-helm": Object.freeze({ equippable: true, attunable: true }),
  "floating-sphere": Object.freeze({ equippable: true }),
  "living-gloves": Object.freeze({ equippable: true }),
});

export const DEFAULT_ATTUNEMENT_LIMIT = 3;

export function isEquippableItem(item) {
  if (!item) return false;
  return Boolean(item.weapon || item.armor || item.focus) ||
    ["weapon", "armor", "focus"].includes(item.type) ||
    item.requiresAttunement === true ||
    ITEM_RULES[item.id]?.equippable === true;
}

export function isAttunableItem(item) {
  if (!item) return false;
  return item.requiresAttunement === true || ITEM_RULES[item.id]?.attunable === true;
}

export function getAttunementLimit(state) {
  const limit = Number(state?.artificer?.attunementLimit ?? state?.inventory?.attunementLimit);
  return Number.isInteger(limit) && limit > 0 ? limit : DEFAULT_ATTUNEMENT_LIMIT;
}
