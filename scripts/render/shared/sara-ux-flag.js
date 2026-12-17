let saraUxV12 = false;

export function isSaraUxV12() {
  return saraUxV12;
}

export function setSaraUxV12(enabled = false) {
  saraUxV12 = Boolean(enabled);
  return saraUxV12;
}
