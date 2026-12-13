export const ICON_PATHS = {
  "heart": "<path d=\"M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z\"/>",
  "ki": "<path d=\"M12 3c3 3 5 5.2 5 8.5a5 5 0 0 1-10 0C7 9 8.5 7.5 9.5 6c.7 1.3 1.5 2 2.5 2 0-2 0-3.2 0-5z\"/>",
  "shield": "<path d=\"M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6l-7-3z\"/>",
  "fist": "<path d=\"M7 11V7a1.5 1.5 0 0 1 3 0v3m0-2a1.5 1.5 0 0 1 3 0v2m0-1.5a1.5 1.5 0 0 1 3 0V11m0-.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-3l-2-3a1.6 1.6 0 0 1 2.6-1.8L7 14\"/>",
  "wind": "<path d=\"M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7\"/>",
  "react": "<path d=\"M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5\"/>",
  "d20": "<path d=\"M12 2 3 7v10l9 5 9-5V7l-9-5zM3 7l9 5 9-5M12 12v10M3 17l9-5 9 5\"/>",
  "user": "<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21a8 8 0 0 1 16 0\"/>",
  "swords": "<path d=\"M5 4l9 9M4 5l1 3 3 1M20 4l-9 9M19 5l-1 3-3 1M8 15l-3 3M16 15l3 3M6 20l-2-2M18 20l2-2\"/>",
  "bag": "<path d=\"M6 8h12l1 12H5L6 8zM9 8V6a3 3 0 0 1 6 0v2\"/>",
  "scroll": "<path d=\"M8 4h11v13a3 3 0 0 1-3 3H6a3 3 0 0 0 3-3V4zM8 4a3 3 0 0 0-3 3v1h3M12 9h4M12 13h4\"/>",
  "cam": "<path d=\"M4 8h3l2-3h6l2 3h3v11H4V8z\"/><circle cx=\"12\" cy=\"13\" r=\"3.5\"/>",
  "dots": "<circle cx=\"5\" cy=\"12\" r=\"1.3\"/><circle cx=\"12\" cy=\"12\" r=\"1.3\"/><circle cx=\"19\" cy=\"12\" r=\"1.3\"/>",
  "check": "<path d=\"M5 12.5l4.5 4.5L19 7.5\"/>",
  "moon": "<path d=\"M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z\"/>",
  "log": "<path d=\"M5 5h14M5 10h14M5 15h9M5 20h6\"/>",
  "flag": "<path d=\"M6 21V4m0 1h11l-2 4 2 4H6\"/>",
  "drop": "<path d=\"M12 3s6 6.2 6 10.5a6 6 0 0 1-12 0C6 9.2 12 3 12 3z\"/>",
  "wrench": "<path d=\"M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5 2.5-2.5z\"/>",
  "save": "<path d=\"M5 4h11l3 3v13H5V4zM8 4v5h7V4M8 20v-6h8v6\"/>",
  "timer": "<circle cx=\"12\" cy=\"13\" r=\"7\"/><path d=\"M12 9v4l2.5 1.5M9 3h6\"/>",
  "close": "<path d=\"M6 6l12 12M18 6L6 18\"/>",
  "plus": "<path d=\"M12 5v14M5 12h14\"/>",
  "minus": "<path d=\"M5 12h14\"/>"
};

export const ICON_NAMES = Object.freeze(Object.keys(ICON_PATHS));

export function icon(name, { size = "md", className = "" } = {}) {
  if (!Object.prototype.hasOwnProperty.call(ICON_PATHS, name)) {
    throw new Error(`Unknown icon: ${name}`);
  }
  if (!["sm", "md", "lg"].includes(size)) {
    throw new Error(`Unknown icon size: ${size}`);
  }
  if (!/^[A-Za-z0-9_ -]*$/.test(className)) {
    throw new Error("Invalid icon className");
  }
  const paths = ICON_PATHS[name];
  return `<svg class="i i--${size}${className ? " " + className : ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`;
}
