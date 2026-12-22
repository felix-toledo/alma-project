/** Case, accents and spacing do not make two names different (device and app names, AC-1.5, AC-3.4). */
export const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
