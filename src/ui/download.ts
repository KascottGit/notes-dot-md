/** Save text or a file's bytes through the browser's download (Files on iPhone). */
export function downloadFile(name: string, data: string | Blob, type: string): void {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  // Safari starts the download after click() returns, so keep the URL a while.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
