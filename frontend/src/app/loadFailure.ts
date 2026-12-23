/** Did a screen fail to DOWNLOAD (no signal, or the app was updated and its old pieces are gone), rather than fail while drawing? */
export function isLoadFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return error.name === 'ChunkLoadError' || /dynamically imported module|Importing a module script failed|error loading dynamically imported/i.test(error.message)
}
