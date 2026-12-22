/** A tool that ships with Windows, by its full path, so a planted copy earlier on the PATH is never the one that runs. */
export function system32(file: string): string {
  return `${process.env.SystemRoot || 'C:\\Windows'}\\System32\\${file}`
}
