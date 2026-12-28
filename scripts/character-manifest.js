// Manifest of characters that are loaded lazily by id.
// An entry describes a character without importing its data module:
// {
//   id: "example-id",
//   title: "Display name",
//   subtitle: "Class · Subclass",
//   level: 13,                          // optional, integer 1-20: card badge before the data loads
//   media: { type, src, poster, alt },  // optional: default portrait of the card (same shape as profile.media)
//   exportName: "example",             // named export of the data module
//   load: () => import("../data/example.js"),
//   descriptor: {                      // everything except id and defaults
//     storageKey, rulesetId, dataModule, classModule, ui, capabilities, tabs, persistence,
//   },
// }
// level and media must match profile.level and profile.media in the data module.
// The three built-in characters stay in CHARACTER_DESCRIPTORS (scripts/characters.js).
export const CHARACTER_MANIFEST = Object.freeze([]);
