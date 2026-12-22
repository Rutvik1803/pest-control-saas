/** The body of a photo upload: a form with one field, "file" (the server's own name for it). */
export function photoForm(photo: Blob): FormData {
  const form = new FormData()
  form.append('file', photo, 'photo.jpg')
  return form
}
