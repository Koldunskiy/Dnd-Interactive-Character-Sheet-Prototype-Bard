// Manifest of characters that are loaded lazily by id.
// An entry describes a character without importing its data module:
// {
//   id: "example-id",
//   title: "Display name",
//   subtitle: "Class · Subclass",
//   exportName: "example",             // named export of the data module
//   load: () => import("../data/example.js"),
//   descriptor: {                      // everything except id and defaults
//     storageKey, rulesetId, dataModule, classModule, ui, capabilities, tabs, persistence,
//   },
// }
// The three built-in characters stay in CHARACTER_DESCRIPTORS (scripts/characters.js).
export const CHARACTER_MANIFEST = Object.freeze([]);
