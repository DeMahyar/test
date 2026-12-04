import { useState } from 'react';
import { Crosshair, Download, ZoomIn, ZoomOut } from 'lucide-react';
import { getPartAssetUrl, type RigPartMetadata } from '../utils/rigAssets';
import { downloadSingleFile } from '../utils/zipExport';

type BackdropMode = 'checker-dark' | 'checker-light' | 'solid-dark';

interface PartInspectorProps {
  part: RigPartMetadata;
  onSelectPartById: (id: string) => void;
}

export function PartInspector({ part, onSelectPartById }: PartInspectorProps) {
  const [backdrop, setBackdrop] = useState<BackdropMode>('checker-dark');
  const [showMarkers, setShowMarkers] = useState(true);
  const [zoom, setZoom] = useState(100);
  const [downloading, setDownloading] = useState(false);

  const assetUrl = getPartAssetUrl(part.file);
  const filename = part.file.split('/').pop() ?? `${part.id}.png`;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadSingleFile(assetUrl, filename);
    } finally {
      setDownloading(false);
    }
  };

  const backdropClass =
    backdrop === 'checker-dark'
      ? 'checker-dark'
      : backdrop === 'checker-light'
        ? 'checker-light'
        : 'bg-[#0b0f17]';

  return (
    <section
      aria-label="بازرس فنی قطعه انتخاب‌شده"
      className="w-full xl:w-[400px] shrink-0 border-t xl:border-t-0 xl:border-r border-slate-800 bg-[#111722] flex flex-col xl:sticky xl:top-[57px] xl:h-[calc(100vh-57px)]"
    >
      <div className="p-4 border-b border-slate-800 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-white truncate">{part.name_fa}</h2>
          <p className="font-mono text-xs text-slate-400 mt-0.5 truncate" dir="ltr">
            {part.file}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownload}
          disabled={downloading}
          className="px-3 py-1.5 text-xs font-medium text-slate-950 bg-amber-400 hover:bg-amber-300 disabled:opacity-60 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{downloading ? 'در حال دریافت...' : 'دانلود PNG'}</span>
        </button>
      </div>

      <div className="px-4 py-2 border-b border-slate-800 flex items-center justify-between gap-2 bg-[#0f141e]">
        <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-md border border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setBackdrop('checker-dark')}
            className={`px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
              backdrop === 'checker-dark'
                ? 'bg-slate-700 text-white font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            شطرنجی تیره
          </button>
          <button
            type="button"
            onClick={() => setBackdrop('checker-light')}
            className={`px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
              backdrop === 'checker-light'
                ? 'bg-slate-700 text-white font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            شطرنجی روشن
          </button>
          <button
            type="button"
            onClick={() => setBackdrop('solid-dark')}
            className={`px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
              backdrop === 'solid-dark'
                ? 'bg-slate-700 text-white font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            تیره
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowMarkers((prev) => !prev)}
          aria-pressed={showMarkers}
          className={`px-2.5 py-1 text-[11px] rounded-md border transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            showMarkers
              ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
              : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
          }`}
        >
          <Crosshair className="w-3.5 h-3.5" />
          <span>مفاصل و Pivot</span>
        </button>
      </div>

      {/* Transparent PNG Stage */}
      <div
        data-testid="inspector-stage"
        className={`relative h-[272px] shrink-0 overflow-hidden flex items-center justify-center border-b border-slate-800 ${backdropClass}`}
      >
        <div
          className="relative inline-flex items-center justify-center transition-transform duration-150"
          style={{ transform: `scale(${zoom / 100})` }}
        >
          <img
            src={assetUrl}
            alt={`${part.name_fa} (${part.name})`}
            referrerPolicy="no-referrer"
            className="max-h-[248px] max-w-[320px] w-auto h-auto object-contain select-none"
          />

          {showMarkers && (
            <>
              {/* Primary Pivot Marker */}
              <div
                title={`Pivot: (${part.pivot.pixel.x}, ${part.pivot.pixel.y})`}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                style={{
                  left: `${part.pivot.normalized.x * 100}%`,
                  top: `${part.pivot.normalized.y * 100}%`,
                }}
              >
                <div className="w-5 h-5 rounded-full border-2 border-amber-400 bg-slate-950/60 flex items-center justify-center">
                  <div className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                </div>
              </div>

              {/* Child Joint Markers */}
              {part.child_joints.map((joint) => (
                <div
                  key={joint.name}
                  title={`Joint ${joint.name} -> ${joint.target_part}`}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                  style={{
                    left: `${joint.normalized.x * 100}%`,
                    top: `${joint.normalized.y * 100}%`,
                  }}
                >
                  <div className="w-4 h-4 rotate-45 border-2 border-emerald-400 bg-slate-950/70" />
                </div>
              ))}
            </>
          )}
        </div>

        {/* Zoom Controls */}
        <div className="absolute bottom-3 left-3 flex items-center gap-1 bg-slate-950/85 border border-slate-700/80 rounded-md px-1.5 py-1">
          <button
            type="button"
            aria-label="کاهش بزرگنمایی"
            onClick={() => setZoom((z) => Math.max(60, z - 20))}
            className="p-1 text-slate-300 hover:text-white"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[11px] text-slate-300 px-1 min-w-[38px] text-center">
            {zoom}%
          </span>
          <button
            type="button"
            aria-label="افزایش بزرگنمایی"
            onClick={() => setZoom((z) => Math.min(180, z + 20))}
            className="p-1 text-slate-300 hover:text-white"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        {showMarkers && (
          <div className="absolute bottom-3 right-3 bg-slate-950/85 border border-slate-700/80 rounded-md px-2.5 py-1 text-[11px] text-slate-300 flex items-center gap-3">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full border border-amber-400 bg-amber-400/30 inline-block" />
              <span>محور Pivot</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rotate-45 border border-emerald-400 bg-emerald-400/30 inline-block" />
              <span>مفصل فرزند</span>
            </span>
          </div>
        )}
      </div>

      {/* Technical Rig Metadata */}
      <div className="p-4 space-y-4 text-sm overflow-y-auto">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-slate-800/80 pb-4">
          <div>
            <div className="text-xs text-slate-400">ابعاد تصویر (پیکسل)</div>
            <div className="font-mono text-sm text-slate-100 mt-0.5" dir="ltr">
              {part.dimensions.width} × {part.dimensions.height} px
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">ترتیب لایه‌بندی (Z-Order)</div>
            <div className="font-mono text-sm text-slate-100 mt-0.5">
              لایه {part.z_order} از ۱۹
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">مختصات Pivot (پیکسل)</div>
            <div className="font-mono text-sm text-amber-300 mt-0.5" dir="ltr">
              ({part.pivot.pixel.x}, {part.pivot.pixel.y})
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">مختصات Pivot (نرمال)</div>
            <div className="font-mono text-sm text-slate-200 mt-0.5" dir="ltr">
              ({part.pivot.normalized.x.toFixed(2)}, {part.pivot.normalized.y.toFixed(2)})
            </div>
          </div>
        </div>

        <div className="space-y-2.5 border-b border-slate-800/80 pb-4">
          <div className="text-xs font-semibold text-slate-300">نقاط اتصال مفصل (Joint Connections)</div>

          <div className="flex items-center justify-between text-xs py-1">
            <span className="text-slate-400">مفصل ورودی:</span>
            <span className="font-mono text-slate-200" dir="ltr">
              {part.connection_joint}
            </span>
          </div>

          <div className="flex items-center justify-between text-xs py-1">
            <span className="text-slate-400">قطعه والد (Parent):</span>
            {part.parent_part ? (
              <button
                type="button"
                onClick={() => onSelectPartById(part.parent_part!)}
                className="font-mono text-amber-300 hover:underline"
                dir="ltr"
              >
                {part.parent_part}
              </button>
            ) : (
              <span className="font-mono text-slate-400">Root (مرجع اسکلت)</span>
            )}
          </div>

          {part.child_joints.length > 0 && (
            <div className="pt-1 space-y-1.5">
              <div className="text-xs text-slate-400">مفاصل خروجی به قطعات فرزند:</div>
              {part.child_joints.map((cj) => (
                <div
                  key={cj.name}
                  className="flex items-center justify-between text-xs bg-slate-900/60 border border-slate-800 rounded px-2.5 py-1.5"
                >
                  <span className="font-mono text-emerald-300" dir="ltr">
                    {cj.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectPartById(cj.target_part)}
                    className="font-mono text-slate-200 hover:text-amber-300 hover:underline"
                    dir="ltr"
                  >
                    {cj.target_part} ({cj.pixel.x}, {cj.pixel.y})
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="text-xs font-semibold text-slate-300 mb-1">
            طراحی هم‌پوشانی مفصل (Overlap Preparation)
          </div>
          <p className="text-xs text-slate-400 leading-relaxed font-latin" dir="ltr">
            {part.overlap_notes}
          </p>
        </div>
      </div>
    </section>
  );
}
