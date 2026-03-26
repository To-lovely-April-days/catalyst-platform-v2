// SynthesisModule.jsx — 完整替换
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  FlaskConical, Search, BookOpen, Loader2, Square,
  Copy, Check, Clock, Zap, RotateCcw, ChevronRight,
  Thermometer, Timer, Beaker, AlertTriangle,
  PenLine, ExternalLink, ChevronDown, ChevronUp,
  AlertCircle, BarChart2, Activity,
} from 'lucide-react';
import { searchLiterature } from '../api';
import MoleculeDrawer from './MoleculeDrawer';
import { MathSpan, splitMath } from './MathBlock';

const API = import.meta.env.VITE_API_URL || '';

const EXAMPLES = [
  { name: 'Cp2ZrCl2',          desc: '二氯二茂锆' },
  { name: 'rac-Et(Ind)2ZrCl2', desc: '外消旋乙撑双茚基氯化锆' },
  { name: '(C5Me5)2ZrCl2',     desc: '二氯二(五甲基茂)锆' },
  { name: 'Cp2TiCl2',          desc: '二氯二茂钛' },
  { name: 'VOCl3',             desc: '三氯氧钒' },
];

/* ═══════════════════════════════════════════════════════════════
   1. 化学式渲染 — 核心修复
   规则：仅在 [A-Za-z\)\]] 之后的连续数字加 <sub>，其余不处理
═══════════════════════════════════════════════════════════════ */
function renderChem(rawText) {
  if (!rawText) return null;
  const s = String(rawText);
  const out = [];
  let i = 0;
  while (i < s.length) {
    // 上标 ^N
    if (s[i] === '^' && i + 1 < s.length) {
      let sup = '';
      i++;
      while (i < s.length && /[\d+\-]/.test(s[i])) sup += s[i++];
      if (sup) out.push(<sup key={`su${i}`} className="text-[0.72em] leading-none">{sup}</sup>);
      continue;
    }
    // 下标：仅当前字符是数字 且 前一个字符是拉丁字母或 ) ]
    if (/\d/.test(s[i])) {
      const prev = i > 0 ? s[i - 1] : '';
      if (/[A-Za-z\)\]]/.test(prev)) {
        let num = '';
        while (i < s.length && /\d/.test(s[i])) num += s[i++];
        out.push(<sub key={`sb${i}`} className="text-[0.72em] leading-none">{num}</sub>);
        continue;
      }
    }
    out.push(s[i]);
    i++;
  }
  return out;
}

/** 是否包含化学反应箭头 */
function isChemEq(text) {
  return /[→⟶]/.test(text);
}

/** 渲染单个化合物片段（系数 + 化学式） */
function renderCompound(frag) {
  // 系数：行首独立数字 "2 " 或 "n " 后接字母
  const coeff = frag.match(/^(\d+(?:\.\d+)?)\s+(?=[A-Za-z\(])/);
  if (coeff) {
    return (
      <>
        <span className="mr-0.5 text-zinc-600">{coeff[1]}</span>
        <span>{renderChem(frag.slice(coeff[0].length))}</span>
      </>
    );
  }
  return <span>{renderChem(frag)}</span>;
}

/* 化学方程式展示框 */
function ChemEquationBox({ raw }) {
  const parts = raw.split(/\s*[→⟶]\s*/);
  const reactants = parts[0] || '';
  const products  = parts[1] || '';

  const splitPlus = (s) =>
    s.split(/\s*\+\s*/).map(t => t.trim()).filter(Boolean);

  return (
    <div className="my-3 overflow-x-auto">
      <div className="inline-flex items-baseline flex-wrap gap-y-1
        px-5 py-3 rounded-lg border border-slate-200 bg-slate-50/60
        font-mono text-[0.85rem] leading-6 text-zinc-800 shadow-sm">
        {/* 反应物 */}
        {splitPlus(reactants).map((frag, i) => (
          <React.Fragment key={`r${i}`}>
            {i > 0 && (
              <span className="mx-2 text-slate-400 font-sans text-base select-none">+</span>
            )}
            <span className="whitespace-nowrap">{renderCompound(frag)}</span>
          </React.Fragment>
        ))}
        {/* 箭头 */}
        <span className="mx-3 text-slate-600 font-sans font-normal text-lg
          leading-none shrink-0 select-none">→</span>
        {/* 产物 */}
        {splitPlus(products).map((frag, i) => (
          <React.Fragment key={`p${i}`}>
            {i > 0 && (
              <span className="mx-2 text-slate-400 font-sans text-base select-none">+</span>
            )}
            <span className="whitespace-nowrap">{renderCompound(frag)}</span>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   2. 数据提取 — 逐步解析 AI 输出
═══════════════════════════════════════════════════════════════ */
function extractStepData(text) {
  if (!text) return null;

  // 将 RT/室温 统一为 25，便于数字提取
  const norm = text
    .replace(/\bRT\b|\br\.t\.\b/g, '25°C')
    .replace(/室温/g, '25°C');

  const stepRe = /###\s*步骤\s*(\d+)[：:。]?\s*(.*?)(?=###\s*步骤|\n##\s|$)/gs;
  const steps = [];
  let m;
  while ((m = stepRe.exec(norm)) !== null) {
    const num   = parseInt(m[1]);
    const block = m[0];
    const title = m[2].split('\n')[0].replace(/\*\*/g, '').trim();

    // 温度范围
    let tempLo, tempHi;
    const tR = block.match(
      /(?:温度|[Tt]emp)[^\n]*?(-?\d+(?:\.\d+)?)\s*°C?\s*[~～至—到-]\s*(-?\d+(?:\.\d+)?)\s*°C/
    );
    const tS = block.match(/(?:温度|[Tt]emp)[^\n]*?(-?\d+(?:\.\d+)?)\s*°C/);
    if (tR) { tempLo = parseFloat(tR[1]); tempHi = parseFloat(tR[2]); }
    else if (tS) { tempLo = tempHi = parseFloat(tS[1]); }

    // 时间
    let timeVal, timeUnit;
    const tmM = block.match(
      /(?:时间|[Tt]ime)[^\n]*?(\d+(?:\.\d+)?)\s*(小时|h(?:our)?s?|分钟|min(?:ute)?s?)/i
    );
    if (tmM) {
      timeVal  = parseFloat(tmM[1]);
      timeUnit = /小时|h/i.test(tmM[2]) ? 'h' : 'min';
    }

    // 收率
    let yieldLo, yieldHi;
    const yR = block.match(
      /(?:收率|产率|[Yy]ield)[^\n]*?(\d+(?:\.\d+)?)\s*[%％~～至—-]\s*(\d+(?:\.\d+)?)\s*[%％]/
    );
    const yS = block.match(/(?:收率|产率|[Yy]ield)[^\n]*?[≈~约]?\s*(\d+(?:\.\d+)?)\s*[%％]/);
    if (yR) { yieldLo = parseFloat(yR[1]); yieldHi = parseFloat(yR[2]); }
    else if (yS) { yieldLo = yieldHi = parseFloat(yS[1]); }

    // 溶剂
    const solM = block.match(/溶剂[^\n]*?[：:]\s*([^\n，,]{1,20})/);
    const solvent = solM ? solM[1].replace(/\*\*/g, '').trim() : '—';

    // 气氛
    const atmM = block.match(/气氛[^\n]*?[：:]\s*([^\n，,]{1,20})/);
    const atm = atmM ? atmM[1].replace(/\*\*/g, '').trim() : '—';

    if (tempLo !== undefined || timeVal !== undefined || yieldLo !== undefined) {
      steps.push({ num, title, tempLo, tempHi, timeVal, timeUnit,
                   yieldLo, yieldHi, solvent, atm });
    }
  }

  // 参数表格
  const lines = text.split('\n');
  let tHeaders = [], tRows = [], inTbl = false, pastSep = false;
  for (const ln of lines) {
    const t = ln.trim();
    if (t.startsWith('|') && t.endsWith('|')) {
      if (/^[\s|:-]+$/.test(t)) { pastSep = true; continue; }
      const cells = t.split('|')
        .filter((_, j, a) => j > 0 && j < a.length - 1)
        .map(c => c.trim().replace(/\*\*/g, ''));
      if (!pastSep) { tHeaders = cells; inTbl = true; }
      else if (inTbl) tRows.push(cells);
    } else if (inTbl && t && !t.startsWith('|')) {
      inTbl = false; pastSep = false;
    }
  }

  return { steps, tHeaders, tRows };
}

/* ═══════════════════════════════════════════════════════════════
   3. 学术 SVG 图表
═══════════════════════════════════════════════════════════════ */

/** 通用学术柱状图（纯 SVG，支持误差棒） */
function AcademicBarChart({
  data,           // [{label, lo, hi}]
  yLabel = '',
  color  = '#1d4ed8',
  maxY,           // 可选固定上限（用于收率 100%）
  refLine,        // 可选参考线 {value, label}
}) {
  if (!data || data.length === 0) return null;

  const W = 300, H = 170;
  const mL = 46, mR = 14, mT = 22, mB = 38;
  const cW = W - mL - mR;
  const cH = H - mT - mB;

  const allVals = data.flatMap(d => [d.lo, d.hi]);
  const dataMin = Math.min(...allVals, 0);
  const dataMax = Math.max(...allVals, 1);
  const rawMax  = maxY !== undefined ? maxY : dataMax * 1.18;
  const rawMin  = dataMin >= 0 ? 0 : dataMin * 1.15;
  const yRange  = rawMax - rawMin || 1;

  const toY = v => mT + cH - ((v - rawMin) / yRange) * cH;

  // 漂亮的 tick 间隔
  const roughStep = yRange / 4;
  const mag  = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const nice = [1, 2, 2.5, 5, 10].map(f => f * mag)
    .find(s => yRange / s <= 6) || mag;
  const tStart = Math.ceil(rawMin / nice) * nice;
  const ticks  = [];
  for (let v = tStart; v <= rawMax + 1e-9; v = parseFloat((v + nice).toFixed(10))) {
    ticks.push(parseFloat(v.toFixed(6)));
    if (ticks.length > 8) break;
  }

  const slotW = cW / data.length;
  const barW  = Math.min(slotW * 0.52, 32);
  const zeroY = toY(0);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="overflow-visible select-none">
      {/* Gridlines */}
      {ticks.map((v, i) => {
        const y = toY(v);
        return (
          <g key={i}>
            <line x1={mL} y1={y} x2={mL + cW} y2={y}
              stroke={v === 0 ? '#94a3b8' : '#e2e8f0'}
              strokeWidth={v === 0 ? 1 : 0.8}
              strokeDasharray={v === 0 ? '' : '3 3'} />
            <text x={mL - 5} y={y + 3.5} textAnchor="end"
              fontSize="8.5" fill="#64748b" fontFamily="ui-monospace,monospace">
              {Math.abs(v) >= 100 ? v.toFixed(0)
               : Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1)}
            </text>
          </g>
        );
      })}

      {/* Reference line */}
      {refLine && (
        <g>
          <line x1={mL} y1={toY(refLine.value)} x2={mL + cW} y2={toY(refLine.value)}
            stroke="#dc2626" strokeWidth="1" strokeDasharray="5 3" />
          <text x={mL + cW + 3} y={toY(refLine.value) + 3.5}
            fontSize="8" fill="#dc2626" fontFamily="ui-monospace,monospace">
            {refLine.label}
          </text>
        </g>
      )}

      {/* Axes */}
      <line x1={mL} y1={mT} x2={mL} y2={mT + cH}
        stroke="#374151" strokeWidth="1.5" />
      <line x1={mL} y1={mT + cH} x2={mL + cW} y2={mT + cH}
        stroke="#374151" strokeWidth="1.5" />

      {/* Y label */}
      {yLabel && (
        <text x={11} y={mT + cH / 2} textAnchor="middle"
          fontSize="8.5" fill="#64748b" fontFamily="ui-monospace,monospace"
          transform={`rotate(-90,11,${mT + cH / 2})`}>
          {yLabel}
        </text>
      )}

      {/* Bars */}
      {data.map((d, i) => {
        const x   = mL + i * slotW + (slotW - barW) / 2;
        const lo  = d.lo  ?? d.value ?? 0;
        const hi  = d.hi  ?? d.value ?? lo;
        const yLo = toY(lo);
        const yHi = toY(hi);
        const midVal = (lo + hi) / 2;
        const barTop    = Math.min(yLo, yHi);
        const barBottom = Math.max(yLo, yHi, zeroY);
        const barH = Math.max(Math.abs(barBottom - barTop), 2);

        const isSingle = lo === hi;
        const labelTxt = isSingle
          ? `${lo}`
          : `${lo}–${hi}`;

        return (
          <g key={i}>
            {/* Main bar */}
            <rect x={x} y={isSingle ? yLo - 2 : Math.min(yHi, zeroY)}
              width={barW}
              height={isSingle ? barBottom - yLo + 2 : Math.abs(yLo - yHi)}
              fill={color} opacity="0.80" />

            {/* Range cap lines */}
            {!isSingle && (
              <>
                <line x1={x + 2} y1={yHi} x2={x + barW - 2} y2={yHi}
                  stroke={color} strokeWidth="2.5" />
                <line x1={x + 2} y1={yLo} x2={x + barW - 2} y2={yLo}
                  stroke={color} strokeWidth="2.5" />
              </>
            )}

            {/* Value label */}
            <text x={x + barW / 2} y={Math.min(yHi, zeroY) - 5}
              textAnchor="middle" fontSize="8.5"
              fill="#111827" fontFamily="ui-monospace,monospace" fontWeight="700">
              {labelTxt}
            </text>

            {/* X axis label */}
            <text x={x + barW / 2} y={mT + cH + 14}
              textAnchor="middle" fontSize="9.5"
              fill="#374151" fontFamily="ui-monospace,monospace">
              {d.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** 时间散点图 (dot + line) */
function TimeScatterChart({ data }) {
  if (!data || data.length === 0) return null;

  const W = 300, H = 140;
  const mL = 46, mR = 14, mT = 22, mB = 38;
  const cW = W - mL - mR;
  const cH = H - mT - mB;

  const vals = data.map(d => d.value);
  const maxV = Math.max(...vals) * 1.3 || 1;
  const toY  = v => mT + cH - (v / maxV) * cH;

  // ticks
  const rough = maxV / 3;
  const mag   = Math.pow(10, Math.floor(Math.log10(rough)));
  const nice  = [1,2,5,10].map(f=>f*mag).find(s => maxV/s <= 5) || mag;
  const ticks = [];
  for (let v = 0; v <= maxV + 1e-9; v = parseFloat((v + nice).toFixed(8))) {
    ticks.push(parseFloat(v.toFixed(6)));
    if (ticks.length > 6) break;
  }

  const slotW = cW / data.length;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="overflow-visible select-none">
      {ticks.map((v, i) => (
        <g key={i}>
          <line x1={mL} y1={toY(v)} x2={mL + cW} y2={toY(v)}
            stroke={v === 0 ? '#94a3b8' : '#e2e8f0'}
            strokeWidth={0.8} strokeDasharray="3 3" />
          <text x={mL - 5} y={toY(v) + 3.5} textAnchor="end"
            fontSize="8.5" fill="#64748b" fontFamily="ui-monospace,monospace">
            {v.toFixed(v < 1 ? 1 : 0)}
          </text>
        </g>
      ))}
      <line x1={mL} y1={mT} x2={mL} y2={mT + cH} stroke="#374151" strokeWidth="1.5" />
      <line x1={mL} y1={mT + cH} x2={mL + cW} y2={mT + cH} stroke="#374151" strokeWidth="1.5" />
      <text x={11} y={mT + cH / 2} textAnchor="middle"
        fontSize="8.5" fill="#64748b" fontFamily="ui-monospace,monospace"
        transform={`rotate(-90,11,${mT + cH / 2})`}>
        {data[0]?.unit === 'min' ? 'min' : 'h'}
      </text>
      {/* Connect line */}
      {data.length > 1 && (
        <polyline
          points={data.map((d, i) => {
            const x = mL + i * slotW + slotW / 2;
            return `${x},${toY(d.value)}`;
          }).join(' ')}
          fill="none" stroke="#92400e" strokeWidth="1.2"
          strokeDasharray="4 2" />
      )}
      {data.map((d, i) => {
        const x = mL + i * slotW + slotW / 2;
        const y = toY(d.value);
        return (
          <g key={i}>
            <circle cx={x} cy={y} r="4" fill="#92400e" />
            <circle cx={x} cy={y} r="4" fill="none" stroke="#fff" strokeWidth="1" />
            <text x={x} y={y - 8} textAnchor="middle"
              fontSize="8.5" fill="#92400e"
              fontFamily="ui-monospace,monospace" fontWeight="700">
              {d.value}{d.unit}
            </text>
            <text x={x} y={mT + cH + 14} textAnchor="middle"
              fontSize="9.5" fill="#374151" fontFamily="ui-monospace,monospace">
              {d.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* ── 步骤汇总学术表格 ── */
function StepSummaryTable({ steps }) {
  if (steps.length === 0) return null;
  const hasTemp  = steps.some(s => s.tempLo  !== undefined);
  const hasTime  = steps.some(s => s.timeVal !== undefined);
  const hasYield = steps.some(s => s.yieldLo !== undefined);

  const fmtTemp = s =>
    s.tempLo === undefined ? '—'
    : s.tempLo === s.tempHi ? `${s.tempLo} °C`
    : `${s.tempLo} ~ ${s.tempHi} °C`;

  const fmtYield = s =>
    s.yieldLo === undefined ? '—'
    : s.yieldLo === s.yieldHi ? `${s.yieldLo}%`
    : `${s.yieldLo}–${s.yieldHi}%`;

  const fmtTime = s =>
    s.timeVal === undefined ? '—' : `${s.timeVal} ${s.timeUnit || 'h'}`;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs border-collapse font-mono">
        <thead>
          <tr className="border-b-2 border-zinc-300">
            <th className="py-2 px-3 text-left text-zinc-500 font-semibold
              uppercase tracking-wider whitespace-nowrap">Step</th>
            <th className="py-2 px-3 text-left text-zinc-500 font-semibold
              uppercase tracking-wider">Description</th>
            <th className="py-2 px-3 text-left text-zinc-500 font-semibold
              uppercase tracking-wider">Solvent</th>
            {hasTemp  && <th className="py-2 px-3 text-right text-zinc-500 font-semibold
              uppercase tracking-wider whitespace-nowrap">Temp.</th>}
            {hasTime  && <th className="py-2 px-3 text-right text-zinc-500 font-semibold
              uppercase tracking-wider">Time</th>}
            {hasYield && <th className="py-2 px-3 text-right text-zinc-500 font-semibold
              uppercase tracking-wider">Yield</th>}
          </tr>
        </thead>
        <tbody>
          {steps.map((s, i) => (
            <tr key={i} className="border-b border-zinc-100 hover:bg-zinc-50/60">
              <td className="py-2.5 px-3 font-bold text-zinc-700">{s.num}</td>
              <td className="py-2.5 px-3 text-zinc-600 max-w-[180px] truncate"
                title={s.title}>{s.title || '—'}</td>
              <td className="py-2.5 px-3 text-zinc-500">{s.solvent}</td>
              {hasTemp  && (
                <td className="py-2.5 px-3 text-right text-blue-700 font-semibold">
                  {fmtTemp(s)}
                </td>
              )}
              {hasTime  && (
                <td className="py-2.5 px-3 text-right text-amber-700 font-semibold">
                  {fmtTime(s)}
                </td>
              )}
              {hasYield && (
                <td className="py-2.5 px-3 text-right font-semibold">
                  <span className={`${
                    (s.yieldHi ?? 0) >= 80 ? 'text-emerald-700'
                    : (s.yieldHi ?? 0) >= 50 ? 'text-amber-700'
                    : 'text-red-700'
                  }`}>{fmtYield(s)}</span>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ── AI 提取的工艺参数表（学术样式） ── */
function AcademicParamsTable({ headers, rows }) {
  if (!headers.length || !rows.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs border-collapse font-mono">
        <thead>
          <tr className="border-b-2 border-zinc-300">
            {headers.map((h, i) => (
              <th key={i} className="py-2 px-3 text-left text-zinc-500
                font-semibold uppercase tracking-wider whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className="border-b border-zinc-100 hover:bg-zinc-50/60">
              {row.map((cell, ci) => (
                <td key={ci} className={`py-2 px-3 ${
                  ci === 0 ? 'font-semibold text-zinc-700' : 'text-zinc-600'
                }`}>{cell || '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   4. 学术可视化总面板
═══════════════════════════════════════════════════════════════ */
function SynthesisVisualPanel({ text, formula }) {
  const d = useMemo(() => extractStepData(text), [text]);
  if (!d) return null;

  const { steps, tHeaders, tRows } = d;
  const hasSteps  = steps.length >= 1;
  const hasParams = tRows.length >= 2;
  if (!hasSteps && !hasParams) return null;

  // 图表数据
  const tempData = steps
    .filter(s => s.tempLo !== undefined)
    .map(s => ({ label: `S${s.num}`, lo: s.tempLo, hi: s.tempHi ?? s.tempLo }));

  const yieldData = steps
    .filter(s => s.yieldLo !== undefined)
    .map(s => ({ label: `S${s.num}`, lo: s.yieldLo, hi: s.yieldHi ?? s.yieldLo }));

  const timeData = steps
    .filter(s => s.timeVal !== undefined)
    .map(s => ({ label: `S${s.num}`, value: s.timeVal, unit: s.timeUnit }));

  // 总收率（连乘）
  const totalYield = yieldData.length > 1
    ? yieldData.reduce((acc, d) => acc * (d.hi / 100), 1) * 100
    : null;

  const chartCount = [tempData, yieldData, timeData].filter(a => a.length > 0).length;

  return (
    <div className="border border-zinc-200 rounded-xl overflow-hidden bg-white">
      {/* 标题栏 */}
      <div className="flex items-center justify-between px-5 py-3
        border-b border-zinc-200 bg-zinc-50/80">
        <div className="flex items-center gap-2.5">
          <BarChart2 className="w-4 h-4 text-zinc-500" />
          <p className="text-xs font-semibold text-zinc-600 font-mono tracking-wide uppercase">
            Synthesis Conditions Analysis
          </p>
        </div>
        <span className="text-[10px] text-zinc-400 font-mono border border-zinc-200
          px-2 py-0.5 rounded">{formula}</span>
      </div>

      <div className="p-5 space-y-5">
        {/* Panel (a): 步骤汇总表 */}
        {hasSteps && (
          <section>
            <p className="text-[10px] font-semibold text-zinc-400 uppercase
              tracking-widest mb-2 font-mono">
              Table 1 | Step-by-step synthesis parameters
            </p>
            <StepSummaryTable steps={steps} />
          </section>
        )}

        {/* Panel (b/c/d): 图表区 */}
        {chartCount > 0 && (
          <section className="pt-4 border-t border-zinc-100">
            <p className="text-[10px] font-semibold text-zinc-400 uppercase
              tracking-widest mb-3 font-mono">
              Fig. 1 | Reaction condition profiles
            </p>
            <div className={`grid gap-5 ${
              chartCount === 1 ? 'grid-cols-1 max-w-xs'
              : chartCount === 2 ? 'grid-cols-1 sm:grid-cols-2'
              : 'grid-cols-1 sm:grid-cols-3'
            }`}>
              {/* 温度 */}
              {tempData.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] font-semibold text-blue-700 font-mono">
                    (a) Temperature (°C)
                  </p>
                  <AcademicBarChart
                    data={tempData}
                    yLabel="°C"
                    color="#1d4ed8"
                    refLine={
                      tempData.some(t => t.lo < 0 && t.hi > 0)
                        ? { value: 0, label: '0°C' }
                        : undefined
                    }
                  />
                </div>
              )}
              {/* 收率 */}
              {yieldData.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] font-semibold text-emerald-700 font-mono">
                    (b) Yield (%)
                    {totalYield !== null && (
                      <span className="ml-2 text-zinc-400">
                        overall ≈ {totalYield.toFixed(0)}%
                      </span>
                    )}
                  </p>
                  <AcademicBarChart
                    data={yieldData}
                    yLabel="%"
                    color="#15803d"
                    maxY={100}
                    refLine={{ value: 80, label: '80%' }}
                  />
                </div>
              )}
              {/* 时间 */}
              {timeData.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] font-semibold text-amber-700 font-mono">
                    (c) Reaction Time ({timeData[0]?.unit || 'h'})
                  </p>
                  <TimeScatterChart data={timeData} />
                </div>
              )}
            </div>
          </section>
        )}

        {/* Panel (e): 工艺参数表 */}
        {hasParams && (
          <section className="pt-4 border-t border-zinc-100">
            <p className="text-[10px] font-semibold text-zinc-400 uppercase
              tracking-widest mb-2 font-mono">
              Table 2 | Process parameters
            </p>
            <AcademicParamsTable headers={tHeaders} rows={tRows} />
          </section>
        )}

        {/* Figure caption */}
        <p className="text-[10px] text-zinc-400 font-mono border-t border-zinc-100 pt-3
          leading-relaxed">
          <span className="font-semibold text-zinc-500">Note.</span>{' '}
          S<i>n</i> = Step <i>n</i>. Temperature ranges shown as min–max;
          yield bars show estimated range. Overall yield calculated as product of step yields.
          Data auto-extracted from AI analysis output.
        </p>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   5. 阶段进度条 (unchanged)
═══════════════════════════════════════════════════════════════ */
const PHASE_ORDER = [
  'idle','literature_searching','literature_failed',
  'literature_done','analyzing','streaming','done','error',
];
const phaseGe = (a, b) => PHASE_ORDER.indexOf(a) >= PHASE_ORDER.indexOf(b);

function AnalysisPhaseBar({ stage, refCount }) {
  const steps = [
    {
      label: '检索文献', active: stage === 'literature_searching',
      done: phaseGe(stage,'literature_done'), failed: stage === 'literature_failed',
      sub: phaseGe(stage,'literature_done') ? `${refCount} 篇`
         : stage === 'literature_failed' ? '检索失败' : '',
    },
    {
      label: '深度分析', active: stage === 'analyzing',
      done: phaseGe(stage,'streaming'), failed: false,
      sub: stage === 'analyzing' ? '读取文献中…' : '',
    },
    {
      label: '输出结果', active: stage === 'streaming',
      done: stage === 'done', failed: false, sub: '',
    },
  ];
  const lineColors = [
    phaseGe(stage,'analyzing') ? 'bg-emerald-400' : 'bg-zinc-200',
    phaseGe(stage,'streaming') ? 'bg-emerald-400' : 'bg-zinc-200',
  ];
  return (
    <div className="bg-white border border-zinc-200 rounded-xl px-5 py-4 shadow-sm">
      <div className="flex items-center">
        {steps.map((step, i) => (
          <React.Fragment key={i}>
            <div className="flex flex-col items-center gap-1.5 flex-1">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center
                border-2 transition-all duration-300 ${
                step.failed ? 'bg-amber-50 border-amber-300'
              : step.done   ? 'bg-emerald-500 border-emerald-500'
              : step.active ? 'bg-red-600 border-red-600'
                            : 'bg-white border-zinc-200'}`}>
                {step.failed  ? <AlertCircle className="w-4 h-4 text-amber-500" />
               : step.done    ? <Check    className="w-4 h-4 text-white" />
               : step.active  ? <Loader2  className="w-4 h-4 text-white animate-spin" />
                              : <span className="w-2 h-2 rounded-full bg-zinc-300" />}
              </div>
              <div className="text-center min-h-8">
                <p className={`text-xs font-semibold leading-tight ${
                  step.failed  ? 'text-amber-600'
                : step.done    ? 'text-emerald-600'
                : step.active  ? 'text-red-600'
                               : 'text-zinc-400'}`}>{step.label}</p>
                {step.sub && <p className="text-[10px] text-zinc-400 mt-0.5">{step.sub}</p>}
              </div>
            </div>
            {i < steps.length - 1 && (
              <div className={`h-0.5 flex-1 mb-7 mx-1 transition-all duration-500 ${lineColors[i]}`} />
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   6. PubChem 卡片
═══════════════════════════════════════════════════════════════ */
function PubChemCard({ info }) {
  if (!info) return null;
  const props = info.properties || {};
  const cid   = info.cid;
  if (!props.IUPACName && !cid) return null;
  return (
    <div className="bg-gradient-to-r from-red-50 to-zinc-50/60
      border border-red-200 rounded-xl p-4">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-bold text-red-500 uppercase tracking-widest">
          PubChem 数据库
        </span>
        {cid && (
          <a href={`https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`}
            target="_blank" rel="noreferrer"
            className="flex items-center gap-1 text-xs text-red-600 font-mono
              bg-white border border-red-200 px-2 py-0.5 rounded-lg
              hover:border-red-400 transition-colors">
            CID {cid} <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-mono text-zinc-700">
        {props.IUPACName && (
          <span><span className="text-zinc-400">IUPAC </span>{props.IUPACName}</span>
        )}
        {props.MolecularWeight && (
          <span><span className="text-zinc-400">MW </span>{props.MolecularWeight} g/mol</span>
        )}
        {props.MolecularFormula && (
          <span>
            <span className="text-zinc-400">式 </span>
            {renderChem(props.MolecularFormula)}
          </span>
        )}
      </div>
      {info.synonyms?.length > 0 && (
        <p className="mt-1 text-[10px] text-zinc-400">
          别名: {info.synonyms.slice(0,4).join(' · ')}
        </p>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   7. 文献卡片
═══════════════════════════════════════════════════════════════ */
function PaperCard({ lit, index }) {
  const [open, setOpen] = useState(false);
  if (!lit?.title) return null;
  const srcCls = lit.source === 'Semantic Scholar'
    ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
    : lit.source === 'arXiv'
    ? 'bg-blue-100 text-blue-700 border-blue-200'
    : 'bg-red-100 text-red-700 border-red-200';
  return (
    <div className="border border-zinc-200 rounded-xl overflow-hidden
      hover:border-red-200 hover:shadow-sm transition-all bg-white">
      <button onClick={() => setOpen(o => !o)}
        className="w-full flex items-start gap-3 px-4 py-3 text-left
          hover:bg-zinc-50/80 transition-colors">
        <span className="w-7 h-7 shrink-0 rounded-full bg-red-100 text-red-700
          text-xs font-bold flex items-center justify-center mt-0.5">{index}</span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-zinc-800 leading-snug line-clamp-2">
            {lit.title}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1.5">
            {lit.authors?.length > 0 && (
              <span className="text-xs text-zinc-400 font-mono truncate max-w-xs">
                {lit.authors.slice(0,3).join(', ')}{lit.authors.length > 3 && ' 等'}
              </span>
            )}
            {lit.journal && <span className="text-xs text-zinc-400 italic truncate max-w-xs">{lit.journal}</span>}
            {lit.year    && <span className="text-xs text-zinc-500 font-mono font-semibold">{lit.year}</span>}
            {lit.source  && <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${srcCls}`}>{lit.source}</span>}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 mt-1">
          {lit.doi && (
            <a href={`https://doi.org/${lit.doi}`} target="_blank" rel="noreferrer"
              onClick={e => e.stopPropagation()}
              className="flex items-center gap-1 px-2 py-1 bg-zinc-100
                hover:bg-red-100 hover:text-red-700 text-zinc-600
                border border-zinc-200 hover:border-red-300 rounded-lg
                text-xs font-mono transition-colors">
              DOI <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {lit.pdf_url && (
            <a href={lit.pdf_url} target="_blank" rel="noreferrer"
              onClick={e => e.stopPropagation()}
              className="flex items-center gap-1 px-2 py-1 bg-emerald-50
                hover:bg-emerald-100 text-emerald-700 border border-emerald-200
                rounded-lg text-xs transition-colors">
              PDF <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {open ? <ChevronUp className="w-4 h-4 text-zinc-400" />
                : <ChevronDown className="w-4 h-4 text-zinc-400" />}
        </div>
      </button>
      {open && lit.abstract && (
        <div className="px-4 py-3 border-t border-zinc-100 bg-zinc-50">
          <p className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">摘要</p>
          <p className="text-xs text-zinc-600 leading-relaxed">
            {typeof lit.abstract === 'string'
              ? lit.abstract.replace(/<[^>]+>/g, '')
              : JSON.stringify(lit.abstract)}
          </p>
          {lit.doi && (
            <a href={`https://doi.org/${lit.doi}`} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1 mt-2 text-xs text-red-600 hover:underline">
              阅读全文 <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   8. 文献面板
═══════════════════════════════════════════════════════════════ */
function AutoLitPanel({ refs, pubchem, open, onToggle, stage }) {
  const validRefs = refs.filter(r => r?.title);
  const isLive = ['literature_searching','analyzing','streaming'].includes(stage);
  return (
    <div className={`border rounded-xl overflow-hidden shadow-sm transition-colors ${
      isLive ? 'border-red-200 bg-white' : 'border-zinc-200 bg-white'}`}>
      <button onClick={onToggle}
        className="w-full flex items-center justify-between px-5 py-3.5
          bg-gradient-to-r from-red-50 to-zinc-50/40 hover:to-zinc-100/40 transition-colors">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-red-100 rounded-xl flex items-center justify-center">
            {stage === 'literature_searching'
              ? <Loader2  className="w-4 h-4 text-red-600 animate-spin" />
              : <BookOpen className="w-4 h-4 text-red-600" />}
          </div>
          <div className="text-left">
            <p className="text-sm font-semibold text-zinc-900">
              参考文献
              {validRefs.length > 0 && (
                <span className="ml-2 px-2 py-0.5 bg-red-100 text-red-700
                  border border-red-200 rounded-full text-xs font-mono">
                  {validRefs.length} 篇
                </span>
              )}
            </p>
            <p className="text-xs text-zinc-400 mt-0.5">
              CrossRef · Semantic Scholar · OpenAlex · arXiv · PubChem
              {isLive && stage !== 'literature_searching' && (
                <span className="ml-1 text-red-500 font-medium">· AI 正在参考</span>
              )}
            </p>
          </div>
        </div>
        {open ? <ChevronUp className="w-4 h-4 text-zinc-400" />
              : <ChevronDown className="w-4 h-4 text-zinc-400" />}
      </button>
      {open && (
        <div className="p-4 space-y-3 max-h-96 overflow-y-auto border-t border-red-100">
          {stage === 'literature_searching' ? (
            <div className="flex items-center justify-center gap-3 py-8">
              {[0,150,300].map(d => (
                <span key={d} className="w-2.5 h-2.5 bg-red-200 rounded-full animate-bounce"
                  style={{ animationDelay: `${d}ms` }} />
              ))}
              <span className="text-sm text-zinc-400">正在检索多个文献数据库…</span>
            </div>
          ) : (
            <>
              <PubChemCard info={pubchem} />
              {validRefs.length === 0 ? (
                <div className="text-center py-6 text-zinc-400 text-sm">
                  <BookOpen className="w-8 h-8 mx-auto mb-2 opacity-30" />
                  暂未找到匹配文献，AI 将基于化学理论进行分析
                </div>
              ) : (
                <div className="space-y-2">
                  {validRefs.map((lit, i) => <PaperCard key={i} lit={lit} index={i+1} />)}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   9. Markdown 渲染（含化学方程式识别）
═══════════════════════════════════════════════════════════════ */
function getSectionIcon(title) {
  if (/(安全|注意|风险|防护)/i.test(title)) return <AlertTriangle className="w-4 h-4 text-amber-500" />;
  if (/(温度|反应|合成|步骤|路线)/i.test(title)) return <Beaker className="w-4 h-4 text-red-500" />;
  if (/(参数|工艺|条件)/i.test(title)) return <Thermometer className="w-4 h-4 text-red-500" />;
  if (/(表征|分析|检测)/i.test(title)) return <Activity className="w-4 h-4 text-red-500" />;
  return null;
}

function renderInline(text) {
  if (!text) return null;

  // 先处理行内数学 \(...\)
  const mathSegs = splitMath(text);
  if (mathSegs.length > 1 || mathSegs[0]?.type !== 'text') {
    return mathSegs.map((seg, i) => {
      if (seg.type === 'inline') return <MathSpan key={i} tex={seg.content} display={false} />;
      if (seg.type === 'block')  return <MathSpan key={i} tex={seg.content} display={true}  />;
      // 文本段走原有粗体/斜体/代码逻辑
      return <React.Fragment key={i}>{renderPlainInline(seg.content)}</React.Fragment>;
    });
  }
  return renderPlainInline(text);
}
/* 原有的粗体/斜体/代码处理（重命名以避免递归） */
function renderPlainInline(text) {
  if (!text) return null;
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**'))
      return <strong key={i} className="font-semibold text-zinc-800">{p.slice(2,-2)}</strong>;
    if (p.startsWith('*') && p.endsWith('*'))
      return <em key={i} className="italic text-zinc-600">{p.slice(1,-1)}</em>;
    if (p.startsWith('`') && p.endsWith('`'))
      return <code key={i} className="px-1.5 py-0.5 bg-zinc-100 text-red-700
        rounded text-xs font-mono border border-zinc-200">{p.slice(1,-1)}</code>;
    return p;
  });
}


function MarkdownBlock({ text }) {
  if (!text) return null;
   // ── 预处理：将多行 \[...\] 合并为单行，便于后续处理 ────
  const normalized = text
    .replace(/\\\[\s*\n([\s\S]*?)\n\s*\\\]/g, (_, inner) =>
      `\\[${inner.trim()}\\]`
    )
    .replace(/([^\n])(#{1,6}\s)/g, '$1\n\n$2')
    .replace(/^#{1,6}\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n').trim();


  const lines    = normalized.split('\n');
  const elements = [];
  let tableRows = [], inTable = false;

  const flushTable = () => {
    const valid = tableRows.filter(r => Array.isArray(r));
    if (!valid.length) { tableRows = []; inTable = false; return; }
    const [header, ...body] = valid;
    elements.push(
      <div key={`t${elements.length}`}
        className="overflow-x-auto my-5 rounded-xl border border-zinc-200 shadow-sm">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-zinc-50 border-b border-zinc-200">
              {header.map((c, i) => (
                <th key={i} className="px-4 py-3 text-left text-xs font-semibold
                  text-zinc-500 uppercase tracking-wider">{c.trim()}</th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white">
            {body.map((row, ri) => (
              <tr key={ri} className={`border-b border-zinc-100 hover:bg-red-50/30
                transition-colors ${ri % 2 === 0 ? '' : 'bg-zinc-50/50'}`}>
                {row.map((c, ci) => (
                  <td key={ci} className={`px-4 py-3 text-sm ${
                    ci === 0 ? 'font-medium text-zinc-800' : 'text-zinc-600'
                  }`}>{renderInline(c.trim())}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
    tableRows = []; inTable = false;
  };

  lines.forEach((rawLine, i) => {
    const trimmed = rawLine.trim();
 // ── 块级 LaTeX \[...\] 单行形式 ──────────────────────────
  if (trimmed.startsWith('\\[') && trimmed.endsWith('\\]')) {
    const tex = trimmed.slice(2, -2).trim();
    elements.push(
      <div key={i} className="my-4 px-4 py-3 bg-slate-50 border
        border-slate-200 rounded-xl overflow-x-auto">
        <MathSpan tex={tex} display={true} />
      </div>
    );
    return;
  }
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      inTable = true;
      if (/^[\s|:-]+$/.test(trimmed)) { tableRows.push('SEP'); return; }
      const cells = trimmed.split('|')
        .filter((_, idx, a) => idx > 0 && idx < a.length - 1);
      tableRows.push(cells); return;
    }
    if (inTable) flushTable();

    if (!trimmed) { elements.push(<div key={i} className="h-2" />); return; }

    if (trimmed.startsWith('## ')) {
      const title = trimmed.slice(3).trim(); if (!title) return;
      const icon = getSectionIcon(title);
      elements.push(
        <div key={i} className="flex items-center gap-3 mt-8 mb-4">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-1 h-7 bg-red-500 rounded-full" />
            {icon}
            <h2 className="text-base font-bold text-zinc-900">{title}</h2>
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-zinc-200 to-transparent" />
        </div>
      ); return;
    }

    if (trimmed.startsWith('### ')) {
      const title = trimmed.slice(4).trim(); if (!title) return;
      const stepMatch = title.match(/^步骤\s*(\d+)[：:。]?\s*(.*)/);
      if (stepMatch) {
        elements.push(
          <div key={i} className="flex items-start gap-3 mt-6 mb-3 p-4
            bg-zinc-50 border border-zinc-200 rounded-xl">
            <span className="w-8 h-8 bg-red-600 text-white rounded-xl
              flex items-center justify-center text-sm font-bold shrink-0 shadow-sm">
              {stepMatch[1]}
            </span>
            <div className="pt-0.5">
              <span className="text-xs font-semibold text-red-500 uppercase tracking-wider">
                步骤 {stepMatch[1]}
              </span>
              {stepMatch[2] && (
                <p className="text-sm font-semibold text-zinc-800 mt-0.5">{stepMatch[2]}</p>
              )}
            </div>
          </div>
        );
      } else {
        elements.push(
          <div key={i} className="flex items-center gap-2 mt-5 mb-2.5">
            <div className="w-0.5 h-4 bg-red-300 rounded-full" />
            <h3 className="text-sm font-bold text-zinc-700">{title}</h3>
          </div>
        );
      }
      return;
    }

    if (trimmed.startsWith('#### ')) {
      const title = trimmed.slice(5).trim(); if (!title) return;
      elements.push(
        <div key={i} className="flex items-center gap-1.5 mt-3 mb-1.5 ml-2">
          <ChevronRight className="w-3.5 h-3.5 text-red-400 shrink-0" />
          <span className="text-xs font-semibold text-zinc-600 uppercase tracking-wide">
            {title}
          </span>
        </div>
      ); return;
    }

    if (trimmed.startsWith('# ')) {
      const title = trimmed.slice(2).trim(); if (!title) return;
      elements.push(
        <h1 key={i} className="text-lg font-bold text-zinc-900 mt-6 mb-3
          pb-2 border-b-2 border-red-200">{title}</h1>
      ); return;
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ') || trimmed.startsWith('• ')) {
      const content = trimmed.replace(/^[-*•]\s+/, '');
      const indent  = rawLine.search(/\S/);
      const nested  = indent >= 2;

      // **Label**：含箭头 → 方程式框
      const eqLabelMatch = content.match(/^\*\*([^*]+)\*\*[：:]\s*(.+)/);
      if (eqLabelMatch && isChemEq(eqLabelMatch[2])) {
        elements.push(
          <div key={i} className={`mb-3 ${nested ? 'ml-7' : 'ml-3'}`}>
            <span className="text-[11px] font-semibold text-zinc-500
              uppercase tracking-wider">{eqLabelMatch[1]}</span>
            <ChemEquationBox raw={eqLabelMatch[2].trim()} />
          </div>
        );
        return;
      }

      // 整行是方程式
      if (isChemEq(content)) {
        elements.push(
          <div key={i} className={`mb-3 ${nested ? 'ml-7' : 'ml-3'}`}>
            <ChemEquationBox raw={content} />
          </div>
        );
        return;
      }

      elements.push(
        <div key={i} className={`flex gap-2.5 mb-1.5 ${nested ? 'ml-7' : 'ml-3'}`}>
          <span className={`shrink-0 rounded-full mt-[7px] ${
            nested ? 'w-1 h-1 bg-zinc-300' : 'w-1.5 h-1.5 bg-red-400'}`} />
          <span className="text-sm text-zinc-700 leading-relaxed">
            {renderInline(content)}
          </span>
        </div>
      ); return;
    }

    if (/^\d+\.\s/.test(trimmed)) {
      const m = trimmed.match(/^(\d+)\.\s+(.*)/);
      if (m) {
        elements.push(
          <div key={i} className="flex gap-3 ml-3 mb-1.5">
            <span className="text-xs font-bold text-red-500 font-mono
              shrink-0 w-5 text-right mt-0.5">{m[1]}.</span>
            <span className="text-sm text-zinc-700 leading-relaxed">
              {renderInline(m[2])}
            </span>
          </div>
        ); return;
      }
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      elements.push(<hr key={i} className="my-4 border-zinc-200" />); return;
    }

    // 普通段落也检测方程式
    if (isChemEq(trimmed)) {
      elements.push(<ChemEquationBox key={i} raw={trimmed} />);
      return;
    }

    elements.push(
      <p key={i} className="text-sm text-zinc-700 leading-relaxed mb-1.5">
        {renderInline(trimmed)}
      </p>
    );
  });

  if (inTable) flushTable();
  return <>{elements}</>;
}

/* ═══════════════════════════════════════════════════════════════
   10. 主组件
═══════════════════════════════════════════════════════════════ */
export default function SynthesisModule() {
  const [formula,       setFormula]      = useState('');
  const [streamText,    setStreamText]   = useState('');
  const [streaming,     setStreaming]    = useState(false);
  const [analysisStage, setStage]        = useState('idle');
  const [autoRefs,      setAutoRefs]     = useState([]);
  const [pubchemAuto,   setPubchem]      = useState(null);
  const [litPanelOpen,  setLitOpen]      = useState(true);
  const [elapsed,       setElapsed]      = useState(0);
  const [tokens,        setTokens]       = useState(0);
  const [copied,        setCopied]       = useState(false);
  const [error,         setError]        = useState('');
  const [litLoading,    setLitLoading]   = useState(false);
  const [litResults,    setLitResults]   = useState(null);
  const [litManOpen,    setLitManOpen]   = useState(false);
  const [drawerOpen,    setDrawerOpen]   = useState(false);

  const outputRef = useRef(null);
  const abortRef  = useRef(null);
  const timerRef  = useRef(null);

  useEffect(() => {
    if (outputRef.current && streaming)
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
  }, [streamText, streaming]);

  useEffect(() => {
    if (streaming) {
      const t0 = Date.now();
      timerRef.current = setInterval(
        () => setElapsed(((Date.now() - t0) / 1000).toFixed(1)), 200
      );
    } else clearInterval(timerRef.current);
    return () => clearInterval(timerRef.current);
  }, [streaming]);

  const handleAnalyze = useCallback(async () => {
    if (!formula.trim() || streaming) return;
    setStreamText(''); setStreaming(true);
    setStage('literature_searching');
    setAutoRefs([]); setPubchem(null);
    setLitOpen(true); setElapsed(0); setTokens(0); setError('');

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await fetch(`${API}/api/synthesis/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formula: formula.trim() }),
        signal: ctrl.signal,
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => res.statusText);
        throw new Error(`服务器错误 ${res.status}: ${txt.slice(0,120)}`);
      }

      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';

      const process = (part) => {
        const dataLines = part.split('\n')
          .filter(l => l.startsWith('data: '))
          .map(l => l.slice(6)).join('');
        if (!dataLines) return;
        let d;
        try { d = JSON.parse(dataLines); } catch { return; }
        if (d.stage) {
          switch (d.stage) {
            case 'literature_searching': setStage('literature_searching'); break;
            case 'literature_done':
              setStage('literature_done');
              setAutoRefs(d.refs || []);
              setPubchem(d.pubchem || null);
              break;
            case 'literature_failed': setStage('literature_failed'); break;
            case 'analyzing': setStage('analyzing'); break;
            case 'token':
              setStreamText(p => p + (d.token || ''));
              setTokens(p => p + 1);
              setStage('streaming');
              break;
            case 'done':  setStage('done'); break;
            case 'error': setError(d.message || '未知错误'); setStage('error'); break;
          }
        } else if (d.token) {
          setStreamText(p => p + d.token); setTokens(p => p + 1); setStage('streaming');
        } else if (d.done)  { setStage('done'); }
        else if (d.error)   { setError(d.error); setStage('error'); }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split('\n\n');
        buf = parts.pop() ?? '';
        for (const part of parts) if (part.trim()) process(part);
      }
      if (buf.trim()) process(buf);
    } catch (e) {
      if (e.name !== 'AbortError') { setError(e.message); setStage('error'); }
    } finally { setStreaming(false); }
  }, [formula, streaming]);

  const handleStop  = useCallback(() => abortRef.current?.abort(), []);
  const handleReset = useCallback(() => {
    setStreamText(''); setElapsed(0); setTokens(0); setError('');
    setStage('idle'); setAutoRefs([]); setPubchem(null);
  }, []);
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(streamText);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  }, [streamText]);
  const handleSearchLit = useCallback(async () => {
    if (!formula.trim()) return;
    setLitLoading(true); setError('');
    try {
      const data = await searchLiterature(formula.trim());
      setLitResults(data); setLitManOpen(true);
    } catch (e) { setError(e.message); }
    finally { setLitLoading(false); }
  }, [formula]);
  const handleDrawerConfirm = useCallback((f) => {
    setFormula(f); setStreamText(''); setStage('idle'); setAutoRefs([]); setError('');
  }, []);

  const showAutoLit   = analysisStage !== 'idle' && analysisStage !== 'error';
  const validRefCount = autoRefs.filter(r => r?.title).length;
  const showOutput    = streaming || !!streamText;

  return (
    <div className="space-y-5">
      {/* 输入面板 */}
      <div className="bg-white border border-zinc-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-start gap-3 mb-5">
          <div className="w-9 h-9 bg-red-600 rounded-xl flex items-center
            justify-center shrink-0 shadow-sm">
            <FlaskConical className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">催化剂合成路线分析</h2>
            <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
              输入分子式 → 自动检索 8 个数据库 → AI 深度推理输出合成路线
            </p>
          </div>
        </div>

        <div className="mb-4">
          <p className="text-xs text-zinc-400 mb-2 font-medium">常用示例</p>
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map(ex => (
              <button key={ex.name} onClick={() => setFormula(ex.name)} title={ex.desc}
                className={`px-2.5 py-1 rounded-lg border text-xs font-mono transition-all ${
                  formula === ex.name
                    ? 'border-red-400 text-red-700 bg-red-50 shadow-sm'
                    : 'border-zinc-200 text-zinc-500 hover:border-red-300 hover:text-red-600'
                }`}>{ex.name}</button>
            ))}
          </div>
        </div>

        <div className="flex gap-2 flex-wrap sm:flex-nowrap">
          <input
            value={formula}
            onChange={e => setFormula(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !streaming && handleAnalyze()}
            placeholder="输入或绘制催化剂分子式，例如：Cp2ZrCl2"
            disabled={streaming}
            className="flex-1 min-w-0 border border-zinc-300 rounded-lg
              px-3.5 py-2.5 text-sm text-zinc-800 font-mono placeholder-zinc-400
              focus:outline-none focus:ring-2 focus:ring-red-500/25
              focus:border-red-400 transition-all disabled:bg-zinc-50 disabled:text-zinc-400"
          />
          <button onClick={() => setDrawerOpen(true)} disabled={streaming}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border
              text-sm font-medium transition-all shrink-0 border-red-300 bg-white
              text-red-600 hover:bg-red-50 hover:border-red-400 disabled:opacity-40">
            <PenLine className="w-4 h-4" />
            <span className="hidden sm:inline">绘制</span>
          </button>
          {streaming ? (
            <button onClick={handleStop}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-zinc-800
                hover:bg-zinc-700 text-white rounded-lg text-sm font-medium
                transition-colors shadow-sm shrink-0">
              <Square className="w-3.5 h-3.5" /> 停止
            </button>
          ) : (
            <button onClick={handleAnalyze} disabled={!formula.trim()}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-red-600
                hover:bg-red-700 disabled:bg-zinc-200 disabled:text-zinc-400
                text-white rounded-lg text-sm font-medium transition-colors
                shadow-sm shrink-0">
              <Search className="w-3.5 h-3.5" /> 开始分析
            </button>
          )}
          <button onClick={handleSearchLit} disabled={litLoading || !formula.trim()}
            className="flex items-center gap-1.5 px-3.5 py-2.5 border
              border-zinc-300 rounded-lg text-sm text-zinc-600
              hover:text-red-700 hover:border-red-300 hover:bg-red-50/50
              disabled:opacity-40 bg-white transition-all shrink-0">
            {litLoading
              ? <Loader2  className="w-3.5 h-3.5 animate-spin" />
              : <BookOpen className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">手动检索</span>
          </button>
        </div>

        {formula && (
          <p className="mt-2 text-xs text-zinc-400 font-mono">
            当前：<span className="text-red-600 font-semibold">{formula}</span>
          </p>
        )}
        {error && (
          <div className="mt-3 flex items-start gap-2 px-3.5 py-2.5
            text-red-600 bg-red-50 border border-red-200 rounded-lg">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="text-xs leading-relaxed">{error}</span>
          </div>
        )}
      </div>

      {analysisStage !== 'idle' && (
        <AnalysisPhaseBar stage={analysisStage} refCount={validRefCount} />
      )}

      {showAutoLit && (
        <AutoLitPanel refs={autoRefs} pubchem={pubchemAuto}
          open={litPanelOpen} onToggle={() => setLitOpen(o => !o)}
          stage={analysisStage} />
      )}

      {/* 输出面板 */}
      {showOutput && (
        <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden shadow-sm">
          <div className="flex items-center justify-between px-5 py-3
            bg-zinc-50 border-b border-zinc-100">
            <div className="flex items-center gap-4">
              {streaming ? (
                <div className="flex items-center gap-2.5">
                  <div className="flex gap-0.5">
                    {[0,1,2].map(d => (
                      <span key={d} className="w-1.5 h-1.5 bg-red-500 rounded-full animate-bounce"
                        style={{ animationDelay: `${d * 120}ms` }} />
                    ))}
                  </div>
                  <span className="text-xs font-semibold text-red-600">
                    {analysisStage === 'literature_searching' && '检索文献中…'}
                    {analysisStage === 'analyzing'            && 'AI 正在读取文献…'}
                    {analysisStage === 'streaming'            && 'AI 生成中'}
                    {!['literature_searching','analyzing','streaming']
                      .includes(analysisStage)                && 'AI 准备中…'}
                  </span>
                  {validRefCount > 0 && analysisStage === 'streaming' && (
                    <span className="text-xs text-red-400">· 参考 {validRefCount} 篇文献</span>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-emerald-500 rounded-full" />
                  <span className="text-xs font-semibold text-emerald-600">生成完成</span>
                  {validRefCount > 0 && (
                    <span className="text-xs text-zinc-400">· 基于 {validRefCount} 篇文献</span>
                  )}
                </div>
              )}
              <div className="flex items-center gap-3 text-xs text-zinc-400 font-mono">
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />{elapsed}s
                </span>
                <span className="flex items-center gap-1">
                  <Zap className="w-3 h-3" />{tokens} tokens
                </span>
              </div>
            </div>
            {streamText && !streaming && (
              <div className="flex items-center gap-1">
                <button onClick={handleReset}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs
                    text-zinc-500 hover:text-zinc-700 hover:bg-zinc-100 rounded-lg transition-colors">
                  <RotateCcw className="w-3 h-3" /> 重置
                </button>
                <button onClick={handleCopy}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs
                    text-zinc-500 hover:text-zinc-700 hover:bg-zinc-100 rounded-lg transition-colors">
                  {copied
                    ? <><Check className="w-3 h-3 text-emerald-500" /> 已复制</>
                    : <><Copy  className="w-3 h-3" /> 复制</>}
                </button>
              </div>
            )}
          </div>
          <div ref={outputRef} className="px-8 py-6 overflow-y-auto"
            style={{ maxHeight: '72vh' }}>
            {!streamText && streaming && (
              <div className="space-y-3 animate-pulse">
                {[0.75,1,0.83,0.67].map((w,i) => (
                  <div key={i} className="h-4 bg-zinc-100 rounded-full"
                    style={{ width: `${w*100}%` }} />
                ))}
              </div>
            )}
            <MarkdownBlock text={streamText} />
            {streaming && streamText && (
              <span className="inline-block w-0.5 h-4 bg-red-500 rounded
                animate-pulse ml-0.5 align-middle" />
            )}
          </div>
        </div>
      )}

      {/* 学术可视化面板（流式完成后出现） */}
      {!streaming && streamText && (
        <SynthesisVisualPanel text={streamText} formula={formula} />
      )}

      {/* 手动文献结果 */}
      {litResults && litManOpen && (
        <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden shadow-sm">
          <div className="flex items-center justify-between px-5 py-3.5
            border-b border-zinc-100 bg-zinc-50">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 bg-red-100 rounded-lg flex items-center justify-center">
                <BookOpen className="w-3.5 h-3.5 text-red-600" />
              </div>
              <span className="text-sm font-semibold text-zinc-700">手动检索结果</span>
            </div>
            <button onClick={() => setLitManOpen(false)}
              className="w-7 h-7 flex items-center justify-center rounded-lg
                text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors">
              ×
            </button>
          </div>
          <div className="p-5 space-y-3">
            {litResults.pubchem?.properties && (
              <PubChemCard info={{
                cid:        litResults.pubchem.compound_info?.cid,
                properties: litResults.pubchem.properties,
                synonyms:   litResults.pubchem.synonyms,
              }} />
            )}
            {litResults.literature
              ?.filter(l => l.title)
              .map((lit, i) => <PaperCard key={i} lit={lit} index={i+1} />)}
          </div>
        </div>
      )}

      <MoleculeDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onConfirm={handleDrawerConfirm}
      />
    </div>
  );
}