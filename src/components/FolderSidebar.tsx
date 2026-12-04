import { Folder, FolderOpen, FileJson, Image as ImageIcon } from 'lucide-react';
import {
  CATEGORY_LABELS_FA,
  CATEGORY_ORDER,
  type CategoryFilter,
} from '../utils/rigAssets';

interface FolderSidebarProps {
  activeCategory: CategoryFilter;
  counts: Record<CategoryFilter, number>;
  activeTab: 'parts' | 'preview' | 'metadata';
  onSelectCategory: (cat: CategoryFilter) => void;
  onSelectTab: (tab: 'parts' | 'preview' | 'metadata') => void;
}

export function FolderSidebar({
  activeCategory,
  counts,
  activeTab,
  onSelectCategory,
  onSelectTab,
}: FolderSidebarProps) {
  return (
    <aside
      aria-label="ساختار پوشه‌های خروجی"
      className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-l border-slate-800 bg-[#111722] p-4 flex flex-col gap-6 lg:sticky lg:top-[57px] lg:h-[calc(100vh-57px)] lg:overflow-y-auto"
    >
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold text-slate-400">ساختار پوشه تحویلی</h2>
          <span className="font-mono text-[11px] text-slate-500">19 PNG</span>
        </div>

        <div className="font-mono text-xs text-amber-400/90 mb-2 px-2 py-1.5 bg-slate-900/70 border border-slate-800 rounded-md text-left" dir="ltr">
          Jamshid_Character_Assets/
        </div>

        <nav className="flex flex-col gap-1" aria-label="فیلتر پوشه‌های قطعات">
          <button
            type="button"
            onClick={() => {
              onSelectTab('parts');
              onSelectCategory('All');
            }}
            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-md text-sm transition-colors text-right ${
              activeTab === 'parts' && activeCategory === 'All'
                ? 'bg-amber-500/15 text-amber-300 font-semibold'
                : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              {activeTab === 'parts' && activeCategory === 'All' ? (
                <FolderOpen className="w-4 h-4 shrink-0 text-amber-400" />
              ) : (
                <Folder className="w-4 h-4 shrink-0 text-slate-500" />
              )}
              <span className="truncate">{CATEGORY_LABELS_FA.All}</span>
            </span>
            <span className="font-mono text-xs text-slate-400 shrink-0">{counts.All}</span>
          </button>

          {CATEGORY_ORDER.map((cat) => {
            const isActive = activeTab === 'parts' && activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  onSelectTab('parts');
                  onSelectCategory(cat);
                }}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-md text-sm transition-colors text-right ${
                  isActive
                    ? 'bg-amber-500/15 text-amber-300 font-semibold'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  {isActive ? (
                    <FolderOpen className="w-4 h-4 shrink-0 text-amber-400" />
                  ) : (
                    <Folder className="w-4 h-4 shrink-0 text-slate-500" />
                  )}
                  <span className="truncate">{CATEGORY_LABELS_FA[cat]}</span>
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                    {cat}/
                  </span>
                  <span className="font-mono text-xs text-slate-400 w-4 text-left">
                    {counts[cat]}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-800/80 pt-4">
        <h2 className="text-xs font-semibold text-slate-400 mb-2">خروجی‌های تکمیلی</h2>
        <div className="flex flex-col gap-1">
          <button
            type="button"
            onClick={() => onSelectTab('preview')}
            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-md text-sm transition-colors text-right ${
              activeTab === 'preview'
                ? 'bg-amber-500/15 text-amber-300 font-semibold'
                : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <ImageIcon className="w-4 h-4 shrink-0 text-slate-400" />
              <span className="truncate">تصویر Preview</span>
            </span>
            <span className="font-mono text-[11px] text-slate-500" dir="ltr">
              Preview/
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('metadata')}
            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-md text-sm transition-colors text-right ${
              activeTab === 'metadata'
                ? 'bg-amber-500/15 text-amber-300 font-semibold'
                : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <FileJson className="w-4 h-4 shrink-0 text-slate-400" />
              <span className="truncate">متادیتای ریگ JSON</span>
            </span>
            <span className="font-mono text-[11px] text-slate-500" dir="ltr">
              Metadata/
            </span>
          </button>
        </div>
      </div>

      <div className="mt-auto border-t border-slate-800/80 pt-4 text-xs text-slate-400 space-y-1.5 leading-relaxed">
        <div className="font-semibold text-slate-300">استاندارد فنی قطعات</div>
        <p>فرمت PNG-32 با پس‌زمینه کاملاً شفاف</p>
        <p>مقیاس یکپارچه کاراکتر (۱۰۲۴ پیکسل)</p>
        <p>هم‌پوشانی استاندارد در ۱۵ مفصل اصلی</p>
      </div>
    </aside>
  );
}
