import test from "node:test";
import assert from "node:assert/strict";
import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { sara } from "../../data/sara.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
const GOLDEN={aurelia:{character:aurelia,level:12,proficiencyBonus:4,armorClass:18,maxHitPoints:111,initiative:6,passivePerception:12,spellSaveDc:17,spellAttackBonus:9},edvin:{character:edvin,level:13,proficiencyBonus:5,armorClass:25,maxHitPoints:133,initiative:2,passivePerception:15,spellSaveDc:18,spellAttackBonus:10},sara:{character:sara,level:13,proficiencyBonus:5,armorClass:19,maxHitPoints:134,initiative:5,passivePerception:14,spellSaveDc:17,spellAttackBonus:9}};
for(const [name,golden] of Object.entries(GOLDEN)){test(`golden derived numbers stay unchanged: ${name}`,()=>{const derived=getDerivedStats(structuredClone(golden.character));for(const key of ["level","proficiencyBonus","armorClass","maxHitPoints","initiative","passivePerception","spellSaveDc","spellAttackBonus"]){assert.equal(derived[key],golden[key],`${name}: ${key}`);}});}
