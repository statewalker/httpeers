/** Small things a visitor typed, kept for the next visit; a browser that refuses just asks again. */
export function readSaved(key: string): string {
  try {
    return localStorage.getItem(`httpeers-album:${key}`) ?? "";
  } catch {
    return "";
  }
}

export function save(key: string, value: string): void {
  try {
    localStorage.setItem(`httpeers-album:${key}`, value);
  } catch {
    // Asked again next time.
  }
}
