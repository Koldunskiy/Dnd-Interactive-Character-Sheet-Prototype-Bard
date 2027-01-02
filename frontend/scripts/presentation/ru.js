import { MONK_TECHNIQUE_BY_ID } from "../../data/monk-techniques.js";
import { MONK_SUPPORT_SPELLS } from "../../data/monk-support-spells.js";
import { resolveSpellById, buildCharacterSpellCollections } from "../selectors/spellcasting.js";

export const RU_LABELS = Object.freeze({
  hp: "Хиты",
  tempHp: "Временные хиты",
  ki: "Ци",
  practiced: "Отработанные удары",
  hitDice: "Кости хитов",
  martialArts: "Боевые искусства",
  signatureTechniques: "Техники подкласса",
  core: "Основной каталог",
  expanded: "Дополнение",
  action: "Действие",
  bonusAction: "Бонусное действие",
  reaction: "Реакция",
  hit: "После попадания",
  replaceAttack: "Вместо атаки",
  passive: "Пассивная способность",
  unarmed: "Безоружная атака",
  weaponMelee: "Рукопашная атака оружием",
  otherMelee: "Другая рукопашная атака",
  weaponRanged: "Дальнобойная атака оружием",
  otherRanged: "Другая дальнобойная атака / атака заклинанием",
  dash: "Рывок",
  disengage: "Отход",
  blinded: "Ослепление",
  deafened: "Глухота",
  unableToSpeak: "Невозможность говорить",
  stunned: "Ошеломление",
  incapacitated: "Недееспособность",
  prone: "Ничком",
  frightened: "Испуг",
  charmed: "Очарование",
  poisoned: "Отравлен",
  afterRoll: "После броска",
  onMiss: "При промахе"
});

export const TECHNIQUE_TARGET_SAVE = Object.freeze({
  "ll-monk:arresting-strike": "dexterity",
  "ll-monk:crippling-strike": "constitution",
  "ll-monk:dazing-strike": "wisdom",
  "ll-monk:empowered-strike": "strength",
  "ll-monk:typhoon-strike": "dexterity",
  "ll-monk:slowing-strike": "wisdom",
  "ll-monk:stunning-strike": "constitution",
  "ll-monk:quivering-palm": "constitution",
  "ll-monk:envenomed-strike": "constitution",
  "ll-monk:gale-rush": "dexterity",
  "ll-monk:impairing-strike": "charisma",
  "ll-monk:befuddling-strike": "intelligence",
  "ll-monk:tremor-strike": "strength",
  "ll-monk:banishing-strike": "charisma",
  "ll-monk:word-of-creation": "charisma",
});

export function getTechniqueTargetSave(techniqueId) {
  const normalized = String(techniqueId ?? "").replace(/^ll-monk:/, "");
  if (!normalized) return null;
  return TECHNIQUE_TARGET_SAVE[`ll-monk:${normalized}`] ?? null;
}

export const RU_FEATURE_TITLES = Object.freeze({
  Foresight: "Предвидение",
  "Gentling Touch": "Усыпляющее прикосновение",
  "Seeking Strike": "Ищущий удар",
  "Martial Arts": "Боевые искусства",
  "Unarmored Defense": "Защита без доспехов",
  "Flurry of Blows": "Шквал ударов",
  "Unarmored Movement": "Движение без доспехов",
  "Extra Attack": "Дополнительная атака",
  "Enlightened Strikes": "Просветлённые удары",
  Evasion: "Увёртливость",
  "Spirit of Tranquility": "Дух спокойствия",
  "Warrior's Spirit": "Воинский дух",
  "Warrior’s Spirit": "Воинский дух",
  "Ebb & Flow": "Прилив и отлив",
  "Open Hand Strike": "Удар открытой ладони",
  "Master of Many Forms": "Мастер многих форм",
  "Poison Spray": "Ядовитые брызги",
  "Animal Friendship": "Дружба с животными",
  Suggestion: "Внушение"
});

export const RU_SPELL_TITLES = Object.freeze({
  "Hypnotic Pattern": "Гипнотический узор",
  Guidance: "Указание",
  Light: "Свет",
  Mending: "Починка",
  Resistance: "Сопротивление",
  "Sacred Flame": "Священное пламя",
  "Spare the Dying": "Уход за умирающим",
  Thaumaturgy: "Чудотворство",
  "Toll the Dead": "Погребальный звон",
  "Word of Radiance": "Слово сияния",
  "Poison Spray": "Ядовитые брызги",
  "Animal Friendship": "Дружба с животными",
  Suggestion: "Внушение",
  "Summon Celestial": "Призыв небожителя",
  Commune: "Общение",
  "Commune with Nature": "Общение с природой"
});

const ACTIVATIONS = Object.freeze({
  action: RU_LABELS.action,
  "bonus-action": RU_LABELS.bonusAction,
  reaction: RU_LABELS.reaction,
  hit: RU_LABELS.hit,
  "replace-attack": RU_LABELS.replaceAttack,
  passive: RU_LABELS.passive,
  "after-roll": RU_LABELS.afterRoll,
  "on-miss": RU_LABELS.onMiss
});

const PAYMENTS = Object.freeze({
  "—": "Без затрат ци",
  "0 Ki": "Без затрат ци",
  "1 Ki": "1 ци",
  "2 Ki": "2 ци",
  "0 Ki / 1 Ki": "Без затрат ци / 1 ци"
});

const SUBCHOICE_LABELS = Object.freeze({
  "ll-style:archery": "Стрельба",
  "ll-style:blind-warrior": "Слепой воин",
  "ll-style:balanced-fighting": "Сбалансированный бой",
  "ll-style:featherweight-fighting": "Лёгкий бой",
  "ll-style:hurler": "Метатель",
  "ll-style:versatile-fighting": "Универсальный бой",
  "ll-style:polearm-fighting": "Бой древковым оружием"
});

const FIGHTING_STYLE_PRESENTATION = Object.freeze({
  "ll-style:archery": {
    prerequisites: ["Ловкость 13"],
    text: "+1 к дальнобойным атакам оружием; игнорируйте укрытие наполовину, а укрытие на три четверти считайте укрытием наполовину."
  },
  "ll-style:blind-warrior": {
    prerequisites: ["Владение Восприятием"],
    text: "Владение Восприятием; слепое зрение на расстоянии 5 × бонус мастерства футов с учётом полного укрытия и скрытности."
  },
  "ll-style:balanced-fighting": {
    prerequisites: [],
    text: "+2 к урону оружием ближнего боя в одной руке и без другого оружия; щит разрешён, безоружные удары бонуса не получают."
  },
  "ll-style:featherweight-fighting": {
    prerequisites: ["Ловкость 13", "Акробатика"],
    text: "Без доспехов или в лёгком доспехе: при безоружных атаках или с одним лёгким оружием скорость увеличивается на 10 футов; лёгкое оружие ближнего боя и безоружные атаки наносят на 1 урон больше."
  },
  "ll-style:hurler": {
    prerequisites: ["Сила 11 или Ловкость 11"],
    text: "Извлекайте метательное оружие как часть атаки и удваивайте дальность его броска. Если вы держите только метательное оружие, можете совершить бонусную дальнобойную атаку метательным оружием."
  },
  "ll-style:polearm-fighting": {
    prerequisites: ["Сила 11", "Ловкость 11"],
    text: "Только с глефой, алебардой, пикой, боевым посохом или копьём и без щита: +1 к урону; провоцируйте атаку, когда существо входит в вашу досягаемость или перемещается внутри неё."
  },
  "ll-style:versatile-fighting": {
    prerequisites: ["Сила 11 или Ловкость 11"],
    text: "С одним универсальным оружием и без щита получайте +1 к атаке; бонусным действием можете схватить, толкнуть или взаимодействовать с предметом."
  }
});

export function techniqueTitle(entry) {
  return entry.nameRu || RU_FEATURE_TITLES[entry.nameEn] || entry.nameEn;
}

export function featureTitle(name) {
  return RU_FEATURE_TITLES[name] ?? name;
}

export function spellTitle(name) {
  return RU_SPELL_TITLES[name] ?? name;
}

export function concentrationLabelRu(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const technique = MONK_TECHNIQUE_BY_ID.get(raw);
  if (technique) return technique.nameRu || technique.nameEn || raw;
  const support = MONK_SUPPORT_SPELLS.find((spell) => spell.id === raw);
  if (support) return spellTitle(support.name);
  const spell = resolveSpellById(raw);
  if (spell) return spellTitle(spell.nameRu ?? spell.name ?? raw);
  return raw;
}

export function activationLabel(value) {
  return ACTIVATIONS[value] ?? value;
}

export function paymentLabel(value) {
  return PAYMENTS[value] ?? value.replace(/\bKi\b/g, RU_LABELS.ki);
}

export function sourceLabel(sourceId) {
  return sourceId === "laserllama-core" ? RU_LABELS.core : RU_LABELS.expanded;
}

export function subchoiceLabel(id) {
  return SUBCHOICE_LABELS[id] ?? id;
}

export function fightingStylePresentation(style) {
  const presentation = FIGHTING_STYLE_PRESENTATION[style.id];
  return {
    title: subchoiceLabel(style.id),
    prerequisites: presentation?.prerequisites ?? style.prerequisites,
    text: presentation?.text ?? style.text
  };
}

export const SARA_PROFILE_FEATS = Object.freeze([
  Object.freeze({ name: "Боевые искусства", level: 1, text: "Безоружные удары и допустимое рукопашное оружие используют Ловкость и кость Боевых искусств (к10) при выполнении условий; дротики остаются дальнобойным оружием." }),
  Object.freeze({ name: "Защита без доспехов", level: 1, text: "Без брони и щита КД = 10 + модификатор Ловкости + модификатор Мудрости." }),
  Object.freeze({ name: "Ци", level: 2, text: "Максимум ци равен уровню монаха + модификатору Мудрости. Текущее значение меняется только явными действиями и отдыхом." }),
  Object.freeze({ name: "Техники", level: 2, text: "Обычные техники и техники подкласса доступны по правилам листа (вкладка «Техники»)." }),
  Object.freeze({ name: "Шквал ударов", level: 2, text: "Бонусным действием потратьте 1 ци, чтобы совершить два безоружных удара; предварительное действие «Атака» не требуется." }),
  Object.freeze({ name: "Движение без доспехов", level: 2, text: "Бонус скорости действует только без брони и щита; на 12 уровне он равен 20 футам." }),
  Object.freeze({ name: "Отработанные удары", level: 3, text: "Ограниченный ресурс для подходящих ударов после безоружного попадания в свой ход, один раз за ход, без траты ци. Восстанавливается долгим отдыхом. Максимум равен модификатору Мудрости (не меньше 1)." }),
  Object.freeze({ name: "Дополнительная атака", level: 5, text: "Две атаки в рамках одного действия «Атака». После «Рывка» или «Отхода» доступна бонусная атака Боевых искусств." }),
  Object.freeze({ name: "Просветлённые удары", level: 6, text: "Удары учитывают правила выбранного ruleset Alternate Monk." }),
  Object.freeze({ name: "Прилив и отлив", level: 6, text: "Реакция на видимый промах рукопашной атаки: ответный безоружный удар или спасбросок Ловкости цели. При провале цель опрокидывается, её скорость становится 0 до конца её хода." }),
  Object.freeze({ name: "Увёртливость", level: 7, text: "Только против эффектов со спасброском Ловкости на половину урона: при успехе урона нет, при провале половина." }),
  Object.freeze({ name: "Дух спокойствия", level: 9, text: "При провале спасброска потратьте 1 ци и добавьте модификатор Мудрости к результату. Реакция не тратится." }),
  Object.freeze({ name: "Удар открытой ладони", level: 10, text: "При критическом попадании безоружной атакой цель совершает с помехой спасбросок, вызванный именно этой атакой." }),
  Object.freeze({ name: "Мастер многих форм", level: 10, text: "После 10 минут практики во время долгого отдыха можно заменить одну обычную технику. Техники подкласса меняются только по правилу повышения уровня." }),
  Object.freeze({ name: "Воинский дух", level: 11, text: "Если вы не недееспособны, в начале своего хода в бою восстанавливаете 1 ци (не выше максимума). Вне боя ци так не восстанавливается." }),
  Object.freeze({ name: "Чистота тела", level: 13, text: "Иммунитет к болезням и состоянию «Отравлен», владение спасбросками Телосложения; не иммунитет к урону ядом. В приложении пока не автоматизируется." }),
]);

export function getSaraProfileRaceReference(raceDetails, level = 13) {
  return {
    source: "Monsters of the Multiverse",
    size: "Средний",
    speedFeet: Number(raceDetails?.speedFeet ?? 30),
    level,
  };
}

export function getSaraProfileBackgroundReference() {
  return {
    source: "Player’s Handbook 2014",
    skills: "Обман, Скрытность",
    tools: "Воровские инструменты, Игральные карты",
    feature: "Связи в преступном мире",
    featureText: "Есть надёжный контакт, который связывает вас с сетью других преступников. Вы знаете, как передавать ему сообщения и получать их, даже на больших расстояниях: через местных посыльных, продажных караванщиков и подозрительных моряков.",
    specialization: "Шантажистка",
    specializationText: "Тайны для вас валюта: вы умеете находить рычаги давления, но старые жертвы могут вспомнить о вас.",
  };
}

export function getSongOfRestDie(level) {
  const numericLevel = Number(level);
  if (numericLevel >= 17) return "1к12";
  if (numericLevel >= 13) return "1к10";
  if (numericLevel >= 9) return "1к8";
  if (numericLevel >= 2) return "1к6";
  return null;
}

export function getSpellPersonalHint(spell, derived, slotLevel = spell?.level) {
  const id = spell?.id;
  const level = Number(slotLevel);
  const characterLevel = Number(derived?.level ?? 1);
  const scaling = (base, step, die, threshold) => {
    const count = base + (characterLevel >= 17 ? 3 : characterLevel >= 11 ? 2 : characterLevel >= 5 ? 1 : 0);
    return `${count}к${die} (уровень персонажа ${threshold})`;
  };
  if (id === "vicious-mockery-2014") {
    return `Урон: ${scaling(1, 1, 4, "1/5/11/17")}.`;
  }
  if (id === "mind-sliver-2014") {
    return `Урон: ${scaling(1, 1, 6, "1/5/11/17")}.`;
  }
  if (id === "healing-word-2014" && Number.isInteger(level) && level >= 1) {
    return `Лечение: ${level}к4 ${derived?.abilityModifiers?.charisma >= 0 ? "+" : "−"} ${Math.abs(Number(derived?.abilityModifiers?.charisma ?? 0))} (модификатор Харизмы).`;
  }
  if (id === "dissonant-whispers-2014" && Number.isInteger(level) && level >= 1) {
    return `Урон: ${level + 2}к6.`;
  }
  if (id === "spray-of-cards-2014" && Number.isInteger(level) && level >= 2) {
    return `Урон: ${level}к10.`;
  }
  if (id === "raulothims-psychic-lance-2014" && Number.isInteger(level) && level >= 4) {
    return `Урон: ${level + 3}к6.`;
  }
  if (id === "synaptic-static-2014") return "Урон: 8к6 независимо от выбранной ячейки.";
  if (id === "minor-illusion-2014" && spell?.source === "racial") {
    return "Расовый заговор наследия Малболга; базовая характеристика — Харизма.";
  }
  if (id === "disguise-self-2014" && spell?.source === "racial") {
    return "Расовое наложение 2 круга · 1 применение после долгого отдыха.";
  }
  if (id === "invisibility-2014" && spell?.source === "racial") {
    return "Расовое наложение 2 круга · только на себя · 1 применение после долгого отдыха.";
  }
  if (id === "counterspell-2014" || id === "dispel-magic-2014") {
    const check = Number(derived?.abilityChecks?.charisma);
    const formatted = Number.isFinite(check) ? `${check >= 0 ? "+" : ""}${check}` : "—";
    return `Проверка Харизмы ${formatted}; СЛ = 10 + уровень отменяемого заклинания.`;
  }
  return null;
}

const BLADE_FLOURISH_REFERENCES = [
  {
    id: "flourish-оборонительный-росчерк",
    name: "Оборонительный росчерк",
    effect: (die) => `Один бросок ${die} добавьте к урону этого попадания; результат того же броска добавьте к КД до начала следующего хода самого барда.`,
  },
  {
    id: "flourish-режущий-росчерк",
    name: "Режущий росчерк",
    effect: (die) => `Один бросок ${die} добавьте к урону основной цели. Затем выберите любое число других видимых существ в пределах 5 футов от барда; каждое получает дополнительный урон, равный результату этого броска. Это не полный урон оружия.`,
  },
  {
    id: "flourish-мобильный-росчерк",
    name: "Мобильный росчерк",
    effect: (die) => `Нанесите цели дополнительный урон, равный результату броска ${die}, и оттолкните её от себя на расстояние до 5 + результат броска футов. Затем можно потратить реакцию и переместиться на расстояние до скорости ходьбы; конечное свободное место в пределах 5 футов от цели.`,
  },
];

export function getBladeFlourishReference(feature, derived) {
  const reference = BLADE_FLOURISH_REFERENCES.find(
    (entry) => feature?.id === entry.id || feature?.name === entry.name,
  );
  if (!reference) return null;

  const die = String(derived?.bardicInspiration?.dice || "кость Вдохновения");
  return {
    headline: `${reference.name} · ${die}`,
    details: `После попадания оружием в составе действия Атака в свой ход бард может потратить одно использование Вдохновения барда (кость ${die}) на один росчерк. Не более одного росчерка за ход. ${reference.effect(die)} Бонус КД, толчок, перемещение и расход реакции выполняются вручную.`,
  };
}

export function getFeatureReference(feature, character, derived) {
  const name = feature?.name;
  const level = Number(character?.profile?.level ?? 1);
  const inspiration = derived?.bardicInspiration;
  const flourishReference = getBladeFlourishReference(feature, derived);
  const skills = (character?.skills ?? [])
    .filter((skill) => skill?.expertise)
    .map((skill) => skill.name)
    .filter(Boolean);

  if (flourishReference) return flourishReference;
  if (name === "Песнь отдыха") {
    const die = getSongOfRestDie(level);
    return die ? {
      headline: `Песнь отдыха · ${die}`,
      details: `С короткого отдыха уровня 2 бард и дружественные существа, слышащие исполнение и потратившие хотя бы одну Кость Хитов на восстановление хитов в конце отдыха, получают ещё один бросок ${die}. Один бросок на получателя за отдых, независимо от числа потраченных Костей Хитов. Шкала: 2–8 1к6, 9–12 1к8, 13–16 1к10, 17–20 1к12. Лечение учитывается вручную.`,
    } : null;
  }
  if (name === "Вдохновение барда") {
    return {
      headline: `Вдохновение барда · ${inspiration?.dice ?? "1к6"} · ${inspiration?.max ?? 1} применений`,
      details: `Бонусным действием передайте кость одному другому слышащему существу в пределах 60 футов на 10 минут. После броска d20, но до объявления исхода, её можно добавить к проверке характеристики, броску атаки или спасброску. У существа одновременно одна такая кость; после использования она исчезает. Применений: модификатор Харизмы (минимум 1). Восстановление: ${inspiration?.refresh ?? "долгий отдых"}. Кость зависит от уровня: 1–4 к6, 5–9 к8, 10–14 к10, 15–20 к12.`,
    };
  }
  if (name === "Мастер на все руки") {
    const half = Math.floor(Number(derived?.proficiencyBonus ?? 0) / 2);
    return {
      headline: `Мастер на все руки · ${half >= 0 ? "+" : ""}${half}`,
      details: "Добавьте половину бонуса мастерства с округлением вниз к проверкам характеристик, где владение ещё не применяется. Это также учитывается в инициативе и проверках базовой характеристики заклинаний; не добавляется к спасброскам, атакам и уже proficient-проверкам.",
    };
  }
  if (name === "Компетентность") {
    return {
      headline: skills.length ? `Экспертность: ${skills.join(", ")}` : "Текущая экспертность не указана",
      details: `Экспертность удваивает бонус мастерства, а не весь итог проверки. Бард выбирает два навыка на 3 уровне и ещё два на 10 уровне. Текущий список берётся из навыков персонажа.${skills.length ? "" : " Добавьте отмеченные навыки в данные персонажа, чтобы отобразить текущие выборы."}`,
    };
  }
  if (name === "Дополнительные владения") {
    return {
      headline: "Средние доспехи и скимитары",
      details: "Коллегия Мечей даёт владение средними доспехами и скимитарами. Простое или воинское оружие ближнего боя, которым бард владеет, может служить фокусировкой его заклинаний барда. Это не распространяет фокусировку на расовые заклинания; материальный компонент с ценой или расходованием всё равно требуется, а фокус сам по себе не заменяет соматический компонент без материального.",
    };
  }
  if (name === "Боевой стиль: Дуэлянт") {
    return {
      headline: "Дуэлянт · +2 к урону",
      details: "Бонус действует при атаке рукопашным оружием в одной руке, если в другой руке нет другого оружия. Щит сам по себе не является вторым оружием.",
    };
  }
  if (name === "Росчерк клинка") {
    return {
      headline: "Атака: скорость +10 футов; один росчерк за ход за одно вдохновение",
      details: "При действии Атака в свой ход скорость увеличивается на 10 футов до конца хода независимо от попадания и траты вдохновения. После попадания оружием в этой атаке можно потратить одно вдохновение и выбрать не более одного росчерка за ход. Оборонительный добавляет один бросок к урону и КД до начала следующего хода барда. Режущий добавляет бросок к урону основной цели и дополнительный урон выбранным видимым существам в 5 футах от барда. Мобильный добавляет бросок к урону и позволяет оттолкнуть цель до 5 + результат броска футов; затем можно потратить реакцию, чтобы переместиться на скорость ходьбы в свободное место в пределах 5 футов от цели. Автоматические эффекты не применяются.",
    };
  }
  if (name === "Источник вдохновения") {
    return {
      headline: "Источник вдохновения · восстановление после короткого или долгого отдыха",
      details: "Начиная с 5 уровня все потраченные использования Вдохновения барда восстанавливаются после короткого или долгого отдыха.",
    };
  }
  if (name === "Дополнительная атака") {
    return {
      headline: "Две атаки действием Атака",
      details: "Начиная с 6 уровня бард может совершить две атаки вместо одной, когда использует действие Атака. Это не добавляет вторую атаку к каждой атаке возможности.",
    };
  }
  if (name === "Магические тайны") {
    const collection = buildCharacterSpellCollections(character);
    const selected = collection.spells
      .filter((spell) => spell.source === "magical-secret")
      .map((spell) => spell.name);
    return {
      headline: selected.length ? `Текущий выбор: ${selected.join(", ")}` : "Текущий выбор берётся из магии персонажа",
      details: "На 10 уровне выберите два заклинания любых классов — заговоры или доступного круга. Они считаются заклинаниями барда и входят в общий лимит известных. Ещё по два доступны на 14 и 18 уровнях. Для этого барда не применяется дополнительный выбор Коллегии Знаний.",
    };
  }
  if (name === "Контрчары" || name === "Countercharm") {
    return {
      headline: "Контрзаговор · действие",
      details: "До конца следующего своего хода исполняйте мелодию. Вы и дружественные существа в пределах 30 футов, слышащие вас, совершаете с преимуществом спасброски против испуганного и очарованного. Эффект заканчивается, если вы становитесь недееспособны или беззвучны, либо прекращаете его без действия.",
    };
  }
  return null;
}

export function getItemRuleReference(item) {
  const rules = {
    "sun-blade": "Требует настройки. Бонусным действием включите или выключите клинок. Даёт +2 к броскам атаки и урона; наносит излучением вместо рубящего; против нежити наносит дополнительный 1к8 излучением. Яркий свет 15 футов и тусклый ещё 15 футов; действием меняйте каждый радиус на 5 футов в пределах 10–30 футов. Фехтовальное. +2 уже отражено в расчёте оружия и повторно не применяется; дополнительный урон нежити условный.",
    "serpent-scale-armor": "Средний доспех: КД 14 + полный модификатор Ловкости, без обычного ограничения +2. Не накладывает помеху на Скрытность. Настройка не требуется.",
    "living-gloves": "Требуют настройки. Выберите один навык Ловкость рук, воровские инструменты, один ремесленный инструмент или музыкальный инструмент. Даёт владение и удвоенный бонус мастерства к соответствующим проверкам. Текущая конфигурация листа: воровские инструменты; при проверке Ловкости +4 и удвоенном мастерстве +8 получается +12. Не даёт автоматически экспертность Ловкости рук. Нельзя снять или добровольно прекратить настройку; заклинание, прекращающее проклятие, завершает настройку и позволяет снять.",
    "amulet-of-health": "Требует настройки. Телосложение становится 19, если без амулета оно ниже; естественное значение 19 или выше не уменьшается. Текущее Телосложение 19 и максимум хитов 111 уже записаны в листе. Снятие предмета не пересчитывает их автоматически.",
    "healing-potion": "Одна доза восстанавливает 2к4 + 2 хита, не выше максимума. Применение, восстановление хитов и расход количества предметов выполняются вручную.",
  };
  return rules[item?.id] ?? null;
}

export function getRaceTraitReference(trait) {
  if (trait?.name === "Тёмное зрение") {
    return "Тёмное зрение 60 футов (18 м): при тусклом свете видит как при ярком, в темноте — как при тусклом; в темноте различает только оттенки серого.";
  }
  if (trait?.name === "Адское сопротивление") {
    return "Сопротивление урону огнём. Лист не уменьшает автоматически введённый урон.";
  }
  if (trait?.name === "Наследие Малболга") {
    return "Харизма — базовая характеристика. Малая иллюзия доступна с 1 уровня как заговор. Маскировка доступна с 3 уровня и накладывается расово как заклинание 2 круга один раз за долгий отдых. Невидимость доступна с 5 уровня и накладывается расово как заклинание 2 круга один раз за долгий отдых, только на себя. Применения расходуются раздельно.";
  }
  if (trait?.name === "Социальная стигма") {
    return "Отыгрыш: возможны настороженность или предубеждение; автоматического штрафа нет.";
  }
  return null;
}

export const ABILITY_LABELS_RU = {
  strength: "Сила",
  dexterity: "Ловкость",
  constitution: "Телосложение",
  intelligence: "Интеллект",
  wisdom: "Мудрость",
  charisma: "Харизма",
};

export const SKILL_LABELS_RU = Object.freeze({
  athletics: "Атлетика",
  acrobatics: "Акробатика",
  sleightOfHand: "Ловкость рук",
  stealth: "Скрытность",
  arcana: "Магия",
  history: "История",
  investigation: "Расследование",
  nature: "Природа",
  religion: "Религия",
  animalHandling: "Уход за животными",
  insight: "Проницательность",
  medicine: "Медицина",
  perception: "Восприятие",
  survival: "Выживание",
  deception: "Обман",
  intimidation: "Запугивание",
  performance: "Выступление",
  persuasion: "Убеждение",
});

export const TURN_TRACKER_LABELS_RU = [
  { key: "actionUsed", label: "Действие", readyLabel: "Готово", usedLabel: "Потрачено" },
  { key: "bonusActionUsed", label: "Бонусное действие", readyLabel: "Готово", usedLabel: "Потрачено" },
  { key: "reactionUsed", label: "Реакция", readyLabel: "Готово", usedLabel: "Потрачено" },
];

const AC_SOURCE_LABELS_RU = Object.freeze({
  unarmored: "Без доспеха",
  dexterity: "Ловкость",
  acSource: "Источник КД",
});

const MONK_TURN_LABELS_RU = Object.freeze({
  actionUsed: { label: "Действие", usedLabel: "Использовано", readyLabel: "Готово" },
  bonusActionUsed: { label: "Бонусное действие", usedLabel: "Использовано", readyLabel: "Готово" },
  reactionUsed: { label: "Реакция", usedLabel: "Использована", readyLabel: "Готова" },
});

export function localizeDerivedStatsRu(derived, { monk = false, artificer = false } = {}) {
  if (!monk && !artificer) return derived;
  const turnLabels = monk ? MONK_TURN_LABELS_RU
    : Object.fromEntries(TURN_TRACKER_LABELS_RU.map((item) => [item.key, item]));
  const result = {
    ...derived,
    turnTracker: {
      ...derived.turnTracker,
      items: derived.turnTracker.items.map((item) => {
        const labels = turnLabels[item.key];
        return {
          key: item.key,
          label: labels.label,
          used: item.used,
          ready: item.ready,
          stateLabel: item.used ? labels.usedLabel : labels.readyLabel,
        };
      }),
    },
  };
  if (monk) result.unarmedDamage = `${derived.unarmedDamage} дробящего`;
  if (artificer) {
    result.acSources = derived.acSources.map((source) => {
      const { nameKey, ...entry } = source;
      return { ...entry, name: source.name ?? AC_SOURCE_LABELS_RU[nameKey] ?? AC_SOURCE_LABELS_RU.acSource };
    });
    result.combatCards = {
      ...derived.combatCards,
      features: derived.combatCards.features.map((feature) => ({ ...feature, tags: ["Бронник"] })),
    };
  }
  return result;
}

export const LEGACY_RULE_VALUES_RU = Object.freeze({
  activeInfusionStatus: "Активна",
  extraAttackFeatureName: "Дополнительная атака",
});
