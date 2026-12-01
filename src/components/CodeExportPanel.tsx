import React, { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import {
  CODE_FILES,
  generateCodeForFile,
  type CodeFileId,
} from '../physics/codeTemplates';
import type { PhysicsConfig } from '../physics/types';

interface CodeExportPanelProps {
  config: PhysicsConfig;
}

export const CodeExportPanel: React.FC<CodeExportPanelProps> = ({ config }) => {
  const [engine, setEngine] = useState<'unity' | 'godot'>('unity');
  const [selectedFile, setSelectedFile] = useState<CodeFileId>('unity_suspension');
  const [copied, setCopied] = useState(false);

  const engineFiles = useMemo(
    () => CODE_FILES.filter((f) => f.engine === engine),
    [engine]
  );

  const activeDescriptor = useMemo(() => {
    const found = engineFiles.find((f) => f.id === selectedFile);
    return found ?? engineFiles[0];
  }, [engineFiles, selectedFile]);

  const code = useMemo(
    () => generateCodeForFile(activeDescriptor.id, config),
    [activeDescriptor.id, config]
  );

  const handleEngineSwitch = (nextEngine: 'unity' | 'godot') => {
    setEngine(nextEngine);
    const first = CODE_FILES.find((f) => f.engine === nextEngine);
    if (first) setSelectedFile(first.id);
    setCopied(false);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback copy via textarea for sandboxed iframes
      const el = document.createElement('textarea');
      el.value = code;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeDescriptor.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col h-full gap-3 pb-4">
      <div className="space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">Production Physics Scripts</h2>
          <div
            className="inline-flex items-center p-0.5 bg-[#0A101A] border border-[#1E2B3E] rounded-md"
            role="group"
            aria-label="Target code language"
          >
            <button
              type="button"
              onClick={() => handleEngineSwitch('unity')}
              className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                engine === 'unity'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Unity C#
            </button>
            <button
              type="button"
              onClick={() => handleEngineSwitch('godot')}
              className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                engine === 'godot'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Godot 4 GDScript
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          Scripts automatically embed your current tuned mass, spring frequency, damping ratio, and
          weight-shift constants.
        </p>

        {/* Script File Selector */}
        <div className="flex flex-wrap gap-1.5">
          {engineFiles.map((file) => {
            const active = file.id === activeDescriptor.id;
            return (
              <button
                key={file.id}
                type="button"
                onClick={() => {
                  setSelectedFile(file.id);
                  setCopied(false);
                }}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#162336] border-sky-400/60 text-sky-200'
                    : 'bg-[#0C131F] border-[#1B273A] text-slate-400 hover:text-slate-200'
                }`}
              >
                {file.label}
              </button>
            );
          })}
        </div>

        {/* File Header Bar + Copy / Download */}
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0A101A] border border-[#1B273A] rounded-t-md">
          <span className="font-mono text-xs text-slate-300 truncate">
            {activeDescriptor.filename}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="h-7 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-200 bg-[#152031] hover:bg-[#1E2E46] rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              aria-label={`Download ${activeDescriptor.filename}`}
              className="h-7 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-200 bg-[#152031] hover:bg-[#1E2E46] rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Code Block */}
      <div className="flex-1 min-h-[280px] -mt-3 border border-t-0 border-[#1B273A] rounded-b-md bg-[#080D15] overflow-auto eng-scroll">
        <pre className="p-3.5 text-[11.5px] leading-[1.6] font-mono text-slate-200 whitespace-pre">
          <code>{code}</code>
        </pre>
      </div>
    </div>
  );
};
