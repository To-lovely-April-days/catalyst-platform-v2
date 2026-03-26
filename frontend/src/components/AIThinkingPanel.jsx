import React, { useState, useEffect, useRef } from 'react';
import {
  Brain, ChevronDown, ChevronUp, Target, MapPin,
  BookOpen, Lightbulb, Zap, ArrowLeftRight, CheckCircle2,
} from 'lucide-react';

/* ── JSON 结构化解析 ── */
function parseThinkingJSON(text) {
  if (!text?.trim()) return null;
  const result = {
    analysis: null, strategy: null,
    parameters: [], interactions: [], literature: [],
  };
  let hasContent = false;

  const pick = (key) => {
    const m = text.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
    return m?.[1] ?? null;
  };

  if ((result.analysis = pick('analysis'))) hasContent = true;
  if ((result.strategy  = pick('strategy')))  hasContent = true;

  for (const pm of text.matchAll(/"param"\s*:\s*"([^"]+)"/g)) {
    const slice   = text.substring(pm.index, pm.index + 900);
    const reasonM = slice.match(/"reason"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const rangeM  = slice.match(/"suggested_range"\s*:\s*\[([^\]]+)\]/);
    const priorM  = slice.match(/"priority"\s*:\s*(\d+)/);
    result.parameters.push({
      param:    pm[1],
      reason:   reasonM?.[1] ?? '',
      range:    rangeM?.[1]  ?? null,
      priority: priorM?.[1]  ?? null,
    });
    hasContent = true;
  }

  const interStart = text.indexOf('"interaction_effects"');
  if (interStart !== -1) {
    const arrStart = text.indexOf('[', interStart);
    if (arrStart !== -1) {
      let depth = 0, arrEnd = -1;
      for (let i = arrStart; i < text.length; i++) {
        if (text[i] === '[') depth++;
        else if (text[i] === ']') { depth--; if (depth === 0) { arrEnd = i; break; } }
      }
      const arrContent = arrEnd !== -1
        ? text.substring(arrStart + 1, arrEnd)
        : text.substring(arrStart + 1);
      const objBlocks = [...arrContent.matchAll(/\{([\s\S]*?)\}/g)];
      if (objBlocks.length > 0) {
        for (const ob of objBlocks) {
          const p1 = ob[1].match(/"param1"\s*:\s*"([^"]+)"/);
          const p2 = ob[1].match(/"param2"\s*:\s*"([^"]+)"/);
          const ef = ob[1].match(/"effect"\s*:\s*"((?:[^"\\]|\\.)*)"/);
          if (p1 && p2) {
            result.interactions.push({ param1: p1[1], param2: p2[1], effect: ef?.[1] ?? '' });
            hasContent = true;
          }
        }
      } else {
        for (const sm of arrContent.matchAll(/"((?:[^"\\]|\\.){6,})"/g)) {
          result.interactions.push({ simple: sm[1] });
          hasContent = true;
        }
      }
    }
  }

  for (const m of text.matchAll(/"finding"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
    result.literature.push({ type: 'finding', text: m[1] }); hasContent = true;
  }
  for (const m of text.matchAll(/"implication"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
    result.literature.push({ type: 'implication', text: m[1] }); hasContent = true;
  }

  return hasContent ? result : null;
}

/* ── 标签组件 ── */
function SectionTag({ icon: Icon, label, color = 'red' }) {
  const styles = {
    red:     ['bg-red-50',     'border-red-200',     'text-red-600'],
    zinc:    ['bg-zinc-50',    'border-zinc-200',    'text-zinc-600'],
    emerald: ['bg-emerald-50', 'border-emerald-200', 'text-emerald-600'],
    amber:   ['bg-amber-50',   'border-amber-200',   'text-amber-600'],
  };
  const [bg, border, text] = styles[color] ?? styles.zinc;
  return (
    <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg
      border text-[11px] font-bold uppercase tracking-widest ${bg} ${border} ${text}`}>
      <Icon className="w-3 h-3" />
      {label}
    </div>
  );
}

function ParamCard({ param, index }) {
  return (
    <div className="rounded-xl border border-zinc-200 overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2
        bg-zinc-50 border-b border-zinc-200">
        <div className="flex items-center gap-2">
          <span className="w-5 h-5 rounded-full bg-red-100 text-red-700
            text-[11px] font-bold flex items-center justify-center">
            {param.priority ?? index + 1}
          </span>
          <span className="text-sm font-semibold text-zinc-800">{param.param}</span>
        </div>
        {param.range && (
          <code className="text-[11px] text-zinc-500 bg-white border
            border-zinc-200 px-2 py-0.5 rounded-md font-mono">
            [{param.range}]
          </code>
        )}
      </div>
      {param.reason && (
        <p className="px-3 py-2 text-[13px] text-zinc-600 leading-relaxed">
          {param.reason}
        </p>
      )}
    </div>
  );
}

function InteractionCard({ interaction }) {
  if (interaction.simple) {
    return (
      <div className="flex gap-2 items-start py-2 border-b border-zinc-100 last:border-0">
        <Zap className="w-3.5 h-3.5 text-red-400 mt-0.5 shrink-0" />
        <p className="text-[13px] text-zinc-600 leading-relaxed">{interaction.simple}</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-zinc-200 overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 bg-zinc-100">
        <span className="px-2 py-0.5 text-xs font-semibold text-zinc-800
          bg-zinc-200 rounded-md">{interaction.param1}</span>
        <ArrowLeftRight className="w-3.5 h-3.5 text-red-400 shrink-0" />
        <span className="px-2 py-0.5 text-xs font-semibold text-zinc-800
          bg-zinc-200 rounded-md">{interaction.param2}</span>
      </div>
      {interaction.effect && (
        <p className="px-3 py-2 text-[13px] text-zinc-600 leading-relaxed">
          {interaction.effect}
        </p>
      )}
    </div>
  );
}

function StructuredView({ data, streaming }) {
  return (
    <div className="space-y-5">
      {data.analysis && (
        <section className="space-y-2">
          <SectionTag icon={Brain} label="整体分析" color="red" />
          <p className="text-[13px] text-zinc-600 leading-relaxed pl-1">{data.analysis}</p>
        </section>
      )}
      {data.strategy && (
        <section className="space-y-2">
          <SectionTag icon={Target} label="实验策略" color="zinc" />
          <p className="text-[13px] text-zinc-600 leading-relaxed pl-1">{data.strategy}</p>
        </section>
      )}
      {data.parameters.length > 0 && (
        <section className="space-y-2">
          <SectionTag icon={MapPin} label={`关键参数 ×${data.parameters.length}`} color="emerald" />
          <div className="space-y-2">
            {data.parameters.map((p, i) => <ParamCard key={i} param={p} index={i} />)}
          </div>
        </section>
      )}
      {data.interactions.length > 0 && (
        <section className="space-y-2">
          <SectionTag icon={Zap} label={`交互效应 ×${data.interactions.length}`} color="zinc" />
          <div className="space-y-2">
            {data.interactions.map((it, i) => <InteractionCard key={i} interaction={it} />)}
          </div>
        </section>
      )}
      {data.literature.length > 0 && (
        <section className="space-y-2">
          <SectionTag icon={BookOpen} label="文献支撑" color="amber" />
          <div className="space-y-1.5">
            {data.literature.map((lit, i) => (
              <div key={i} className={`flex gap-2 items-start p-2.5 rounded-xl ${
                lit.type === 'finding'
                  ? 'bg-amber-50 border border-amber-100'
                  : 'bg-zinc-50 border border-zinc-100'
              }`}>
                {lit.type === 'finding'
                  ? <BookOpen  className="w-3.5 h-3.5 text-amber-500 mt-0.5 shrink-0" />
                  : <Lightbulb className="w-3.5 h-3.5 text-zinc-500 mt-0.5 shrink-0" />
                }
                <p className="text-[13px] text-zinc-600 leading-relaxed">{lit.text}</p>
              </div>
            ))}
          </div>
        </section>
      )}
      {streaming && (
        <div className="flex items-center gap-2 text-[12px] text-red-400 pt-1">
          {[0, 150, 300].map(d => (
            <span key={d} className="w-1.5 h-1.5 bg-red-400 rounded-full animate-pulse"
              style={{ animationDelay: `${d}ms` }} />
          ))}
          <span>正在深度推理中…</span>
        </div>
      )}
    </div>
  );
}

/* ── 主组件 ── */
export default function AIThinkingPanel({
  thinking  = '',
  streaming = false,
  title     = 'AI 推理过程',
  onComplete = null,
}) {
  const [expanded, setExpanded]   = useState(true);
  const bodyRef                   = useRef(null);
  const prevStreaming              = useRef(streaming);

  useEffect(() => {
    if (prevStreaming.current && !streaming && thinking) onComplete?.();
    prevStreaming.current = streaming;
  }, [streaming, thinking, onComplete]);

  useEffect(() => {
    if (streaming && bodyRef.current)
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [thinking, streaming]);

  if (!thinking && !streaming) return null;

  // 提取 <think>…</think> 内容
  let thinkContent = thinking;
  if (thinking.includes('<think>') || thinking.includes('</think>')) {
    const s = thinking.includes('<think>')
      ? thinking.indexOf('<think>') + 7 : 0;
    const e = thinking.includes('</think>')
      ? thinking.indexOf('</think>') : thinking.length;
    thinkContent = thinking.substring(s, e).trim();
  }

  const structuredData = parseThinkingJSON(thinkContent);

  return (
    <div className="border border-zinc-200 rounded-2xl overflow-hidden
      bg-white shadow-sm">
      {/* Header */}
      <button
        onClick={() => setExpanded(o => !o)}
        className="w-full flex items-center justify-between px-4 py-3
          bg-gradient-to-r from-zinc-50 to-red-50/40
          hover:to-red-100/40 transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
            streaming ? 'bg-red-100 animate-pulse' : 'bg-emerald-100'
          }`}>
            {streaming
              ? <Brain         className="w-4 h-4 text-red-500" />
              : <CheckCircle2  className="w-4 h-4 text-emerald-500" />
            }
          </div>
          <div className="text-left">
            <p className="text-sm font-semibold text-zinc-800">{title}</p>
            <p className={`text-[11px] ${streaming ? 'text-red-400' : 'text-emerald-500'}`}>
              {streaming ? '推理中，实验设计等待完成后启动…' : '推理完成，方案已就绪'}
            </p>
          </div>
        </div>
        {expanded
          ? <ChevronUp   className="w-4 h-4 text-zinc-400" />
          : <ChevronDown className="w-4 h-4 text-zinc-400" />
        }
      </button>

      {/* Body */}
      {expanded && (
        <div ref={bodyRef}
          className="border-t border-zinc-100 p-4 max-h-96 overflow-y-auto">
          {structuredData ? (
            <StructuredView data={structuredData} streaming={streaming} />
          ) : streaming ? (
            <div className="flex items-center justify-center gap-3 py-8">
              {[0, 150, 300].map(d => (
                <span key={d}
                  className="w-2.5 h-2.5 bg-red-200 rounded-full animate-bounce"
                  style={{ animationDelay: `${d}ms` }} />
              ))}
              <span className="text-sm text-zinc-400">AI 正在分析实验参数空间…</span>
            </div>
          ) : (
            <p className="text-xs text-zinc-500 leading-relaxed whitespace-pre-wrap">
              {thinkContent}
            </p>
          )}
        </div>
      )}
    </div>
  );
}