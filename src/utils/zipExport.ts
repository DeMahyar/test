import JSZip from 'jszip';
import type { RigMetadataDocument } from './rigAssets';
import { getPartAssetUrl } from './rigAssets';

export async function downloadSingleFile(url: string, filename: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${filename}`);
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, filename);
}

export function downloadJsonMetadata(doc: RigMetadataDocument): void {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, 'jamshid_rig_metadata.json');
}

export async function downloadCompleteAssetZip(
  doc: RigMetadataDocument,
  onProgress?: (pct: number) => void
): Promise<void> {
  const zip = new JSZip();
  const root = zip.folder('Jamshid_Character_Assets');
  if (!root) {
    throw new Error('Could not initialize ZIP folder');
  }

  const totalSteps = doc.parts.length + 2;
  let completed = 0;

  for (const part of doc.parts) {
    const res = await fetch(getPartAssetUrl(part.file));
    if (!res.ok) {
      throw new Error(`Missing asset file: ${part.file}`);
    }
    const buf = await res.arrayBuffer();
    root.file(part.file, buf);
    completed += 1;
    onProgress?.(Math.round((completed / totalSteps) * 90));
  }

  const previewRes = await fetch('/Jamshid_Character_Assets/Preview/jamshid_parts_preview.png');
  if (previewRes.ok) {
    root.file('Preview/jamshid_parts_preview.png', await previewRes.arrayBuffer());
  }
  completed += 1;
  onProgress?.(Math.round((completed / totalSteps) * 90));

  root.file('Metadata/jamshid_rig_metadata.json', JSON.stringify(doc, null, 2));
  completed += 1;
  onProgress?.(95);

  const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  onProgress?.(100);
  triggerBlobDownload(zipBlob, 'Jamshid_Character_Assets.zip');
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}
