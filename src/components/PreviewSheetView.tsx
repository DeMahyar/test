import { useState } from 'react';
import { Download } from 'lucide-react';
import { downloadSingleFile } from '../utils/zipExport';

const PREVIEW_SHEET_URL = '/Jamshid_Character_Assets/Preview/jamshid_parts_preview.png';
const REFERENCE_IMAGE_URL = new URL('../../artwork/aistudio/file_00000000b3bc820eaa1c555e7b379a95_bc079a07.png', import.meta.url).href;

export function PreviewSheetView() {
  const [downloading, setDownloading] = useState(false);

  const handleDownloadPreview = async () => {
    setDownloading(true);
    try {
      await downloadSingleFile(PREVIEW_SHEET_URL, 'jamshid_parts_preview.png');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="p-6 space-y-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-white">
            تصویر پیش‌نمایش تمام قطعات جداشده (Preview Sheet)
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            نمایش مرتب تمام ۱۹ قطعه مستقل جمشید با نشانگر Pivot و ابعاد واقعی در کنار تصویر مرجع اصلی
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadPreview}
          disabled={downloading}
          className="px-4 py-2 text-xs font-medium text-slate-950 bg-amber-400 hover:bg-amber-300 disabled:opacity-60 rounded-md transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          <span>{downloading ? 'در حال دانلود...' : 'دانلود تصویر Preview PNG'}</span>
        </button>
      </div>

      <section className="space-y-2">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>خروجی تولیدشده: شیت پیش‌نمایش قطعات</span>
          <span className="font-mono" dir="ltr">
            Jamshid_Character_Assets/Preview/jamshid_parts_preview.png · 2000×1480 px
          </span>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#0b1018] overflow-hidden">
          <img
            src={PREVIEW_SHEET_URL}
            alt="شیت پیش‌نمایش تمام ۱۹ قطعه جداشده کاراکتر جمشید"
            referrerPolicy="no-referrer"
            className="w-full h-auto block"
          />
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>تصویر مرجع اصلی کاراکتر جمشید (برای تطبیق هویت بصری)</span>
          <span className="font-mono" dir="ltr">
            Reference Sheet · 1536×1024 px
          </span>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#181e2a] overflow-hidden p-4">
          <img
            src={REFERENCE_IMAGE_URL}
            alt="تصویر مرجع اصلی کاراکتر جمشید"
            referrerPolicy="no-referrer"
            className="w-full max-w-4xl mx-auto h-auto rounded block"
          />
        </div>
      </section>
    </div>
  );
}
