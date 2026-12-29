import { fetchAuthorizedBlob } from './api';

async function convertImageBlobToPng(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to create 2D canvas context');
    ctx.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((png) => {
        if (png) resolve(png);
        else reject(new Error('Failed to encode PNG for clipboard'));
      }, 'image/png');
    });
  } finally {
    bitmap.close();
  }
}

export async function copyAttachmentImageToClipboard(
  attachmentId: string,
  token: string
): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  try {
    const rawBlob = await fetchAuthorizedBlob(`/api/attachments/${attachmentId}`, token);
    const pngBlob = await convertImageBlobToPng(rawBlob);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

export async function downloadAttachmentFile(
  attachmentId: string,
  originalName: string,
  token: string
): Promise<void> {
  const blob = await fetchAuthorizedBlob(`/api/attachments/${attachmentId}`, token);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = originalName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
