export function downloadFile(file: { name: string; blob: Blob }) {
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    // Allow the browser to start reading the file before releasing its URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
