import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { RigMetadataDocument } from '../utils/rigAssets';
import { downloadJsonMetadata } from '../utils/zipExport';

interface MetadataViewProps {
  metadata: RigMetadataDocument;
  onInspectPart: (id: string) => void;
}

export function MetadataView({ metadata, onInspectPart }: MetadataViewProps) {
  const [copied, setCopied] = useState(false);

  const formattedJson = JSON.stringify(metadata, null, 2);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formattedJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const sortedByLayer = [...metadata.parts].sort((a, b) => a.z_order - b.z_order);

  return (
    <div className="p-6 space-y-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-white">
            اطلاعات فنی ریگ و فایل JSON متادیتا
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            ترتیب لایه‌بندی (Z-Order)، مختصات Pivot، ابعاد دقیق و نقشه اتصال ۱۵ مفصل استاندارد اسکلت دوبعدی
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'کپی شد' : 'کپی JSON'}</span>
          </button>
          <button
            type="button"
            onClick={() => downloadJsonMetadata(metadata)}
            className="px-3.5 py-2 text-xs font-medium text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>دانلود jamshid_rig_metadata.json</span>
          </button>
        </div>
      </div>

      {/* Layer Order & Joint Matrix Table */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-200">
          جدول ترتیب لایه‌بندی و نقاط اتصال قطعات (از عقب به جلو)
        </h2>
        <div className="overflow-x-auto border border-slate-800 rounded-lg bg-[#111722]">
          <table className="w-full text-right border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/70 text-slate-400">
                <th className="py-2.5 px-3 font-medium">لایه (Z)</th>
                <th className="py-2.5 px-3 font-medium">نام قطعه</th>
                <th className="py-2.5 px-3 font-medium">مسیر فایل</th>
                <th className="py-2.5 px-3 font-medium text-left">ابعاد (px)</th>
                <th className="py-2.5 px-3 font-medium text-left">Pivot (px)</th>
                <th className="py-2.5 px-3 font-medium text-left">مفصل اتصال</th>
                <th className="py-2.5 px-3 font-medium text-left">والد</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {sortedByLayer.map((part) => (
                <tr key={part.id} className="hover:bg-slate-800/40 transition-colors">
                  <td className="py-2.5 px-3 font-mono text-amber-300">{String(part.z_order).padStart(2, '0')}</td>
                  <td className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => onInspectPart(part.id)}
                      className="text-slate-100 hover:text-amber-300 font-medium transition-colors text-right"
                    >
                      {part.name_fa}
                    </button>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-400" dir="ltr">
                    {part.file}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-200 text-left" dir="ltr">
                    {part.dimensions.width}×{part.dimensions.height}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-300 text-left" dir="ltr">
                    ({part.pivot.pixel.x}, {part.pivot.pixel.y})
                  </td>
                  <td className="py-2.5 px-3 font-mono text-emerald-300 text-left" dir="ltr">
                    {part.connection_joint}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-400 text-left" dir="ltr">
                    {part.parent_part ?? 'ROOT'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Raw JSON Code View */}
      <section className="space-y-3">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span className="font-semibold text-slate-200">محتوای کامل فایل JSON</span>
          <span className="font-mono" dir="ltr">
            Jamshid_Character_Assets/Metadata/jamshid_rig_metadata.json
          </span>
        </div>
        <pre
          dir="ltr"
          className="p-4 rounded-lg border border-slate-800 bg-[#0a0f17] text-xs font-mono text-slate-300 overflow-x-auto max-h-[480px] leading-relaxed"
        >
          {formattedJson}
        </pre>
      </section>
    </div>
  );
}
