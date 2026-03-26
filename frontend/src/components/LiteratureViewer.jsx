import React, { useState } from 'react';
import {
  BookOpen, ExternalLink, ChevronDown, ChevronUp, X,
} from 'lucide-react';

export default function LiteratureViewer({ refs = [], open, onClose }) {
  const [expanded, setExpanded] = useState(null);

  if (!open) return null;

  const validRefs = refs.filter(r => r?.title);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4
      bg-zinc-900/50 backdrop-blur-sm">
      <div className="bg-white border border-zinc-200 rounded-2xl w-full
        max-w-2xl flex flex-col shadow-xl"
        style={{ maxHeight: '80vh' }}>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4
          border-b border-zinc-100 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 bg-red-100 rounded-lg flex items-center justify-center">
              <BookOpen className="w-3.5 h-3.5 text-red-600" />
            </div>
            <span className="text-sm font-semibold text-zinc-900">引用文献</span>
            <span className="px-2 py-0.5 bg-red-50 text-red-600 border
              border-red-200 rounded-full text-xs font-mono">
              {validRefs.length}
            </span>
          </div>
          <button onClick={onClose}
            className="w-7 h-7 flex items-center justify-center rounded-lg
              text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 p-4 space-y-2">
          {validRefs.length === 0 && (
            <p className="text-center py-12 text-zinc-400 text-sm">暂无文献引用</p>
          )}
          {validRefs.map((lit, i) => (
            <div key={i}
              className="border border-zinc-200 rounded-xl overflow-hidden bg-white
                hover:border-red-200 transition-colors">
              <button
                className="w-full flex items-start gap-3 px-4 py-3
                  text-left hover:bg-zinc-50 transition-colors"
                onClick={() => setExpanded(expanded === i ? null : i)}
              >
                <span className="text-xs text-zinc-400 font-mono pt-0.5
                  shrink-0 w-7 text-right">
                  [{i + 1}]
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-zinc-800 leading-snug">
                    {lit.title}
                  </p>
                  <p className="text-xs text-zinc-400 font-mono mt-0.5">
                    {Array.isArray(lit.authors)
                      ? lit.authors.slice(0, 3).join(', ')
                      : lit.authors}
                    {lit.journal && ` · ${lit.journal}`}
                    {lit.year    && ` · ${lit.year}`}
                    {lit.source  && (
                      <span className="ml-1.5 px-1.5 py-0.5 bg-zinc-100
                        text-zinc-500 rounded text-[10px]">
                        {lit.source}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
                  {lit.doi && (
                    <a
                      href={`https://doi.org/${lit.doi}`}
                      target="_blank" rel="noreferrer"
                      className="text-red-500 hover:text-red-700 p-0.5 rounded
                        hover:bg-red-50 transition-colors"
                      onClick={e => e.stopPropagation()}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {lit.pdf_url && (
                    <a
                      href={lit.pdf_url}
                      target="_blank" rel="noreferrer"
                      className="text-emerald-600 hover:text-emerald-800 p-0.5
                        rounded hover:bg-emerald-50 transition-colors"
                      onClick={e => e.stopPropagation()}
                      title="开放获取 PDF"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {expanded === i
                    ? <ChevronUp   className="w-3.5 h-3.5 text-zinc-400" />
                    : <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                  }
                </div>
              </button>
              {expanded === i && lit.abstract && (
                <div className="px-4 py-3 border-t border-zinc-100 bg-zinc-50">
                  <p className="text-xs text-zinc-600 leading-relaxed">
                    {typeof lit.abstract === 'string'
                      ? lit.abstract.replace(/<[^>]+>/g, '')
                      : JSON.stringify(lit.abstract)}
                  </p>
                  {lit.doi && (
                    <a href={`https://doi.org/${lit.doi}`}
                      target="_blank" rel="noreferrer"
                      className="inline-flex items-center gap-1 mt-2 text-xs
                        text-red-600 hover:underline">
                      阅读全文 <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}