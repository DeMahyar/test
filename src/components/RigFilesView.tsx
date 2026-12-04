import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode, FileJson, FileText, Globe } from 'lucide-react';
import { downloadJamshidRigZip } from '../utils/rigZipExport';

interface RigFileEntry {
  folder: string;
  path: string;
  label_fa: string;
  kind: 'json' | 'ts' | 'html' | 'md';
}

const RIG_DELIVERABLES: RigFileEntry[] = [
  {
    folder: 'Metadata/',
    path: 'Metadata/jamshid_game_integration.json',
    label_fa: 'متادیتای یکپارچه بازی (نام‌گذاری، لایه‌های دوپاس، سوکت موتور و ۸ حالت انیمیشن)',
    kind: 'json',
  },
  {
    folder: 'Skeleton/',
    path: 'Skeleton/jamshid_skeleton.json',
    label_fa: 'اطلاعات اسکلت ۱۷ استخوان و سلسله‌مراتب والد-فرزند',
    kind: 'json',
  },
  {
    folder: 'Rig_Config/',
    path: 'Rig_Config/jamshid_rig_config.json',
    label_fa: 'تنظیمات مفاصل، Pivotها، لایه‌های جلو/عقب و ۹ پوز (شامل سواری روی موتور)',
    kind: 'json',
  },
  {
    folder: 'Character_Controller/',
    path: 'Character_Controller/jamshidRigController.ts',
    label_fa: 'موتور کنترل اسکلت دوبعدی (FK Solver & Rig Controller)',
    kind: 'ts',
  },
  {
    folder: 'Preview/',
    path: 'Preview/jamshid_rig_preview.html',
    label_fa: 'فایل مستقل پیش‌نمایش و تست اسکلت روی Canvas',
    kind: 'html',
  },
  {
    folder: 'Metadata/',
    path: 'Metadata/jamshid_rig_bindings.json',
    label_fa: 'گزارش ممیزی مرحله ۱ و نگاشت قطعات به استخوان‌ها',
    kind: 'json',
  },
  {
    folder: 'Documentation/',
    path: 'Documentation/JAMSHID_RIG_DOCUMENTATION.md',
    label_fa: 'مستندات کامل ساختار Rig و آماده‌سازی مرحله سوم',
    kind: 'md',
  },
];

export function RigFilesView() {
  const [selectedPath, setSelectedPath] = useState<string>(RIG_DELIVERABLES[0].path);
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [downloadingZip, setDownloadingZip] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/Jamshid_Rig/${selectedPath}`)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error('فایل یافت نشد'))))
      .then((text) => {
        if (!cancelled) {
          setContent(text);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setContent('خطا در بارگذاری محتوای فایل');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPath]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadZip = async () => {
    setDownloadingZip(true);
    try {
      await downloadJamshidRigZip();
    } finally {
      setDownloadingZip(false);
    }
  };

  const selectedEntry = RIG_DELIVERABLES.find((f) => f.path === selectedPath) ?? RIG_DELIVERABLES[0];

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-white">
            ساختار خروجی مرحله دوم — پوشه Jamshid_Rig
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            تمام فایل‌های اسکلت، پیکربندی مفاصل، کنترلر TypeScript، پیش‌نمایش مستقل و مستندات فنی
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={downloadingZip}
          className="px-4 py-2 text-xs font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 disabled:opacity-60 rounded-md transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          <span>{downloadingZip ? 'در حال آماده‌سازی...' : 'دانلود بسته Jamshid_Rig.zip'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <nav aria-label="فایل‌های پوشه Jamshid_Rig" className="lg:col-span-4 space-y-2">
          <div className="font-mono text-xs text-amber-400/90 px-3 py-2 bg-slate-900/70 border border-slate-800 rounded-md" dir="ltr">
            Jamshid_Rig/
          </div>
          {RIG_DELIVERABLES.map((item) => {
            const isActive = item.path === selectedPath;
            const Icon =
              item.kind === 'json'
                ? FileJson
                : item.kind === 'ts'
                  ? FileCode
                  : item.kind === 'html'
                    ? Globe
                    : FileText;
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => setSelectedPath(item.path)}
                className={`w-full text-right p-3 rounded-lg border transition-colors flex items-start gap-2.5 ${
                  isActive
                    ? 'border-amber-400 bg-amber-500/12 text-white'
                    : 'border-slate-800 bg-[#111722] text-slate-300 hover:border-slate-600'
                }`}
              >
                <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${isActive ? 'text-amber-400' : 'text-slate-500'}`} />
                <div className="min-w-0">
                  <div className="font-mono text-xs text-amber-300/90 truncate" dir="ltr">
                    {item.path}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                    {item.label_fa}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        <section className="lg:col-span-8 border border-slate-800 rounded-lg bg-[#0a0f17] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-800 bg-[#111722] flex items-center justify-between gap-3">
            <span className="font-mono text-xs text-slate-300 truncate" dir="ltr">
              Jamshid_Rig/{selectedEntry.path}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="px-2.5 py-1 text-xs text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'کپی شد' : 'کپی محتوا'}</span>
            </button>
          </div>
          <pre
            dir={selectedEntry.kind === 'md' ? 'rtl' : 'ltr'}
            className={`p-4 text-xs overflow-auto max-h-[640px] leading-relaxed ${
              selectedEntry.kind === 'md'
                ? 'font-sans whitespace-pre-wrap text-slate-200'
                : 'font-mono text-slate-300'
            }`}
          >
            {loading ? 'در حال بارگذاری...' : content}
          </pre>
        </section>
      </div>
    </div>
  );
}
