import JSZip from 'jszip';

const RIG_FILES = [
  'Metadata/jamshid_game_integration.json',
  'Skeleton/jamshid_skeleton.json',
  'Rig_Config/jamshid_rig_config.json',
  'Character_Controller/jamshidRigController.ts',
  'Preview/jamshid_rig_preview.html',
  'Metadata/jamshid_rig_bindings.json',
  'Documentation/JAMSHID_RIG_DOCUMENTATION.md',
];

export async function downloadJamshidRigZip(
  onProgress?: (pct: number) => void
): Promise<void> {
  const zip = new JSZip();
  const root = zip.folder('Jamshid_Rig');
  if (!root) {
    throw new Error('Could not initialize Jamshid_Rig ZIP archive');
  }

  let done = 0;
  for (const relPath of RIG_FILES) {
    const res = await fetch(`/Jamshid_Rig/${relPath}`);
    if (!res.ok) {
      throw new Error(`Missing rig file: ${relPath}`);
    }
    const text = await res.text();
    root.file(relPath, text);
    done += 1;
    onProgress?.(Math.round((done / RIG_FILES.length) * 88));
  }

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  onProgress?.(100);

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = 'Jamshid_Rig.zip';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}
