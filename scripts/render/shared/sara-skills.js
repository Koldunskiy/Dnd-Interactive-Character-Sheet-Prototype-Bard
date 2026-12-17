export const SKILL_GROUPS = [
  ["strength", "Сила", ["athletics"]],
  ["dexterity", "Ловкость", ["acrobatics", "sleightOfHand", "stealth"]],
  ["intelligence", "Интеллект", ["arcana", "history", "investigation", "nature", "religion"]],
  ["wisdom", "Мудрость", ["animalHandling", "insight", "medicine", "perception", "survival"]],
  ["charisma", "Харизма", ["deception", "intimidation", "performance", "persuasion"]],
];

export const SARA_SKILL_ORDER = [
  "athletics",
  "acrobatics",
  "sleightOfHand",
  "stealth",
  "arcana",
  "history",
  "investigation",
  "nature",
  "religion",
  "animalHandling",
  "insight",
  "medicine",
  "perception",
  "survival",
  "deception",
  "intimidation",
  "performance",
  "persuasion",
];

export function getSaraSkillDisplayOrder(skills = [], values = {}) {
  const skillMap = new Map(
    (Array.isArray(skills) ? skills : []).map((skill) => [skill?.id, skill]),
  );
  const valueMap = values && typeof values === "object" ? values : {};
  const rank = (skillId) => {
    const skill = skillMap.get(skillId);
    if (skill?.expertise) return 2;
    if (skill?.proficient) return 1;
    return 0;
  };
  return [...SARA_SKILL_ORDER].sort((left, right) => {
    const proficiencyDiff = rank(right) - rank(left);
    if (proficiencyDiff !== 0) return proficiencyDiff;
    const leftValue = Number(valueMap[left] ?? 0);
    const rightValue = Number(valueMap[right] ?? 0);
    if (leftValue !== rightValue) return rightValue - leftValue;
    return SARA_SKILL_ORDER.indexOf(left) - SARA_SKILL_ORDER.indexOf(right);
  });
}
