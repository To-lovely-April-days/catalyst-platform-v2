// VHTSModule.jsx — 完整修复版（三遍预处理 + 引用块内合并）
import React, { useState, useRef, useCallback, useMemo } from 'react';
import {
  Cpu, Plus, X, Play, Square, Loader2, ChevronDown, ChevronUp,
  CheckCircle, AlertCircle, TrendingUp, PenLine, Brain, Sparkles,
  Target, FlaskConical, Zap, Info,
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ScatterChart, Scatter,
  ReferenceLine, Cell, LabelList,
} from 'recharts';
import MoleculeDrawer from './MoleculeDrawer';

const API = import.meta.env.VITE_API_URL || '';

const EXAMPLES = [
  {
    name: 'Cp2MCl2 茂金属系列',
    scaffold: 'Cl[Zr](Cl)(c1cccc1[R1])c1cccc1[R2]',
    map: { R1: 'C,CC,CCC,c1ccccc1', R2: 'C,F,Cl' },
    desc: '二氯二取代茂锆系列',
  },
  {
    name: '后过渡金属系列',
    scaffold: 'CC(=N[Ni]([R1])([R2])N=C(C)C)C',
    map: { R1: 'Cl,Br', R2: 'Cl,OC' },
    desc: 'Ni 系 α-二亚胺催化剂',
  },
];

const STAGE_LABEL = {
  enumeration:  '枚举取代基组合',
  feature:      '提取 3D 分子特征',
  prediction:   'ML 活性预测',
  ranking:      '候选分子排序',
  ranking_done: '排名完成 · 候选分子已就绪',
  ai_analysis:  'AI 深度解读中…',
  done:         '全部流程完成',
  error:        '发生错误',
};

const AXIS = {
  tick:     { fill: '#a1a1aa', fontSize: 10, fontFamily: 'monospace' },
  axisLine: { stroke: '#e4e4e7' },
  tickLine: false,
};

const scoreHex = s => s >= 0.75 ? '#10b981' : s >= 0.5 ? '#f59e0b' : '#ef4444';
const pdiHex   = p => p <= 1.2  ? '#10b981' : p <= 1.5 ? '#f59e0b' : '#ef4444';
const scoreCls = s => s >= 0.75 ? 'text-emerald-600' : s >= 0.5 ? 'text-amber-600' : 'text-red-500';
const pdiCls   = p => p <= 1.2  ? 'text-emerald-600' : p <= 1.5 ? 'text-amber-600' : 'text-red-500';

function useSubstituentStats(candidates) {
  return useMemo(() => {
    if (!candidates?.length) return {};
    const keys = Object.keys(candidates[0]?.substituents ?? {});
    const out = {};
    for (const key of keys) {
      const groups = {};
      for (const c of candidates) {
        const v = c.substituents?.[key] ?? '—';
        if (!groups[v]) groups[v] = { total: 0, count: 0 };
        groups[v].total += c.predicted_score;
        groups[v].count++;
      }
      out[key] = Object.entries(groups)
        .map(([val, { total, count }]) => ({
          name:     val.length > 13 ? val.slice(0, 11) + '…' : val,
          full:     val,
          avgScore: +(total / count).toFixed(4),
          count,
        }))
        .sort((a, b) => b.avgScore - a.avgScore)
        .slice(0, 8);
    }
    return out;
  }, [candidates]);
}

function ChartCard({ title, subtitle, children }) {
  return (
    <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-sm">
      <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide">{title}</p>
      {subtitle
        ? <p className="text-[10px] text-zinc-400 mt-0.5 mb-4">{subtitle}</p>
        : <div className="mb-4" />}
      {children}
    </div>
  );
}

function SummaryRow({ candidates, total }) {
  const best     = candidates[0];
  const avgScore = candidates.reduce((s, c) => s + c.predicted_score, 0) / candidates.length;
  const avgPDI   = candidates.reduce((s, c) => s + c.predicted_pdi,   0) / candidates.length;
  const narrowPct = Math.round(
    candidates.filter(c => c.predicted_pdi <= 1.5).length / candidates.length * 100
  );
  const cards = [
    { label:'筛选总量',     value:total.toLocaleString(),                  sub:`Top ${candidates.length} 已展示`,          icon:Cpu,          bg:'bg-zinc-100',    ic:'text-zinc-500',    vc:'text-zinc-900' },
    { label:'最高预测活性', value:best?.predicted_score.toFixed(4) ?? '—', sub:best ? Object.values(best.substituents).join(' / ') : '', icon:TrendingUp, bg:'bg-emerald-100', ic:'text-emerald-600', vc:'text-emerald-700' },
    { label:'Top-K 均分',  value:avgScore.toFixed(4),                     sub:'活性综合评分均值',                           icon:Target,       bg:'bg-red-100',     ic:'text-red-500',     vc:'text-red-700' },
    { label:'窄 PDI 比例', value:`${narrowPct}%`,                         sub:`PDI ≤1.5，均值 ${avgPDI.toFixed(2)}`,       icon:FlaskConical, bg:'bg-amber-100',   ic:'text-amber-600',   vc:'text-amber-700' },
  ];
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {cards.map(({ label, value, sub, icon: Icon, bg, ic, vc }) => (
        <div key={label} className="bg-white border border-zinc-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between mb-2.5">
            <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">{label}</p>
            <div className={`w-7 h-7 ${bg} rounded-lg flex items-center justify-center`}>
              <Icon className={`w-3.5 h-3.5 ${ic}`} />
            </div>
          </div>
          <p className={`text-xl font-mono font-bold ${vc}`}>{value}</p>
          <p className="text-[10px] text-zinc-400 mt-1 truncate leading-tight">{sub}</p>
        </div>
      ))}
    </div>
  );
}

function TopKScoreChart({ candidates }) {
  const data = useMemo(() =>
    candidates.slice(0, 10).map(c => {
      const subsStr = Object.entries(c.substituents).map(([k, v]) => `${k}=${v}`).join(' ');
      const label   = subsStr.length > 16 ? subsStr.slice(0, 14) + '…' : subsStr;
      return { label:`#${c.predicted_rank} ${label}`, rank:c.predicted_rank, score:c.predicted_score, pdi:c.predicted_pdi, subs:subsStr };
    }).reverse()
  , [candidates]);

  const CustomTooltip = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
      <div className="bg-white border border-zinc-200 rounded-lg p-3 shadow-lg text-xs">
        <p className="font-bold text-zinc-800 mb-1.5">排名 #{d.rank}</p>
        <p className="text-zinc-500 font-mono mb-1.5">{d.subs}</p>
        <div className="flex gap-3">
          <span>活性 <strong className={`ml-1 ${scoreCls(d.score)}`}>{d.score.toFixed(4)}</strong></span>
          <span>PDI <strong className={`ml-1 ${pdiCls(d.pdi)}`}>{d.pdi.toFixed(3)}</strong></span>
        </div>
      </div>
    );
  };

  return (
    <ChartCard title="Top-10 活性排名" subtitle="综合预测评分（绿≥0.75，橙0.5–0.75，红<0.5）">
      <ResponsiveContainer width="100%" height={248}>
        <BarChart data={data} layout="vertical" margin={{ left:4, right:44, top:0, bottom:0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" horizontal={false} />
          <XAxis type="number" domain={[0, 1]} {...AXIS} />
          <YAxis type="category" dataKey="label" width={120}
            tick={{ fill:'#52525b', fontSize:9, fontFamily:'monospace' }}
            axisLine={false} tickLine={false} />
          <Tooltip content={<CustomTooltip />} cursor={{ fill:'#f4f4f5' }} />
          <Bar dataKey="score" radius={[0,4,4,0]} maxBarSize={16}>
            {data.map((e, i) => <Cell key={i} fill={scoreHex(e.score)} />)}
            <LabelList dataKey="score" position="right" formatter={v => v.toFixed(3)}
              style={{ fill:'#71717a', fontSize:10, fontFamily:'monospace' }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

function ActivityPDIChart({ candidates }) {
  const [scatter, top3] = useMemo(() => {
    const all = candidates.map(c => ({
      x:c.predicted_pdi, y:c.predicted_activity,
      rank:c.predicted_rank, score:c.predicted_score,
      subs:Object.entries(c.substituents).map(([k,v])=>`${k}=${v}`).join(', '),
      isTop3:c.predicted_rank <= 3,
    }));
    return [all.filter(d => !d.isTop3), all.filter(d => d.isTop3)];
  }, [candidates]);

  const CustomTooltip = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
      <div className="bg-white border border-zinc-200 rounded-lg p-3 shadow-lg text-xs font-mono">
        <p className="font-bold text-zinc-800 mb-1">#{d.rank}</p>
        <p className="text-zinc-400 mb-1.5">{d.subs}</p>
        <p>活性 <strong className={scoreCls(d.y)}>{d.y?.toFixed(4)}</strong></p>
        <p>PDI <strong className={pdiCls(d.x)}>{d.x?.toFixed(3)}</strong></p>
      </div>
    );
  };

  return (
    <ChartCard title="活性 - PDI 关系图" subtitle="左上角（低PDI + 高活性）为理想区域，红色为 Top-3">
      <ResponsiveContainer width="100%" height={248}>
        <ScatterChart margin={{ top:4, right:16, bottom:16, left:4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
          <XAxis dataKey="x" name="PDI" type="number" {...AXIS}
            label={{ value:'PDI →', position:'insideBottomRight', offset:-4, fill:'#a1a1aa', fontSize:10 }} />
          <YAxis dataKey="y" name="活性" type="number" {...AXIS}
            label={{ value:'活性', angle:-90, position:'insideLeft', offset:10, fill:'#a1a1aa', fontSize:10 }} />
          <ReferenceLine x={1.5} stroke="#f59e0b" strokeDasharray="3 3" strokeWidth={1} />
          <ReferenceLine y={0.7} stroke="#10b981" strokeDasharray="3 3" strokeWidth={1} />
          <Tooltip content={<CustomTooltip />} cursor={{ stroke:'#e4e4e7' }} />
          <Scatter data={scatter} fill="#d4d4d8" opacity={0.55} r={4} />
          <Scatter data={top3}    fill="#dc2626" opacity={0.9}  r={6} />
        </ScatterChart>
      </ResponsiveContainer>
      <div className="flex flex-wrap gap-4 mt-1 justify-center">
        {[['Top-3 候选','bg-red-500'],['其他候选','bg-zinc-300'],['PDI=1.5 参考线','bg-amber-400'],['活性=0.7 参考线','bg-emerald-400']].map(([label,cls]) => (
          <span key={label} className="flex items-center gap-1 text-[10px] text-zinc-400">
            <span className={`w-2 h-2 rounded-full ${cls} inline-block`} />{label}
          </span>
        ))}
      </div>
    </ChartCard>
  );
}

function SubstituentContributionCharts({ candidates }) {
  const stats   = useSubstituentStats(candidates);
  const entries = Object.entries(stats);
  if (!entries.length) return null;
  return (
    <div className={`grid grid-cols-1 ${entries.length >= 2 ? 'sm:grid-cols-2' : ''} gap-4`}>
      {entries.slice(0, 4).map(([rKey, data]) => {
        const CustomTooltip = ({ active, payload }) => {
          if (!active || !payload?.length) return null;
          const d = payload[0].payload;
          return (
            <div className="bg-white border border-zinc-200 rounded-lg p-3 shadow-lg text-xs">
              <p className="font-semibold text-zinc-800 mb-1">
                {rKey} = <code className="bg-zinc-100 px-1.5 py-0.5 rounded text-red-600">{d.full}</code>
              </p>
              <p>平均活性 <strong className="text-red-600">{d.avgScore.toFixed(4)}</strong></p>
              <p className="text-zinc-400 mt-0.5">在 Top-K 中出现 {d.count} 次</p>
            </div>
          );
        };
        return (
          <ChartCard key={rKey} title={`${rKey} 位取代基贡献`} subtitle="Top-K 中各取代基值的平均预测活性（最优排左）">
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={data} margin={{ left:0, right:8, top:0, bottom:4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis dataKey="name" {...AXIS} />
                <YAxis domain={[0, 1]} {...AXIS} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill:'#fef2f2' }} />
                <Bar dataKey="avgScore" radius={[4,4,0,0]} maxBarSize={44}>
                  {data.map((_, i) => (
                    <Cell key={i} fill={i===0?'#dc2626':i===1?'#ef4444':i===2?'#f87171':'#fca5a5'} />
                  ))}
                  <LabelList dataKey="avgScore" position="top" formatter={v => v.toFixed(3)}
                    style={{ fill:'#71717a', fontSize:9, fontFamily:'monospace' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            {data[0] && (
              <div className="mt-3 flex items-center gap-2 px-3 py-2 bg-red-50 border border-red-100 rounded-lg">
                <Zap className="w-3 h-3 text-red-400 shrink-0" />
                <p className="text-[10px] text-zinc-600">
                  最优取代基：
                  <code className="mx-1 px-1.5 py-0.5 bg-white border border-red-200 rounded text-red-600 font-mono">{data[0].full}</code>
                  均分 <strong className="text-red-600">{data[0].avgScore.toFixed(4)}</strong>
                  {data[1] && (
                    <span className="text-zinc-400">
                      {' '}/ 次优 <code className="px-1 bg-zinc-100 rounded">{data[1].full}</code> {data[1].avgScore.toFixed(4)}
                    </span>
                  )}
                </p>
              </div>
            )}
          </ChartCard>
        );
      })}
    </div>
  );
}

function PDICompareChart({ candidates }) {
  const data = useMemo(() =>
    candidates.slice(0, 10).map(c => ({
      rank:`#${c.predicted_rank}`, pdi:c.predicted_pdi,
      score:c.predicted_score, subs:Object.values(c.substituents).join('/'),
    }))
  , [candidates]);

  const CustomTooltip = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
      <div className="bg-white border border-zinc-200 rounded-lg p-3 shadow-lg text-xs font-mono">
        <p className="font-bold text-zinc-800">{d.rank}</p>
        <p className="text-zinc-400 mb-1">{d.subs}</p>
        <p>PDI <strong className={pdiCls(d.pdi)}>{d.pdi.toFixed(3)}</strong></p>
        <p>活性 <strong className={scoreCls(d.score)}>{d.score.toFixed(4)}</strong></p>
      </div>
    );
  };

  return (
    <ChartCard title="Top-10 PDI 预测值" subtitle="绿色 ≤1.2（窄分布），橙色 1.2–1.5，红色 >1.5（宽分布）">
      <ResponsiveContainer width="100%" height={180}>
        <BarChart data={data} margin={{ top:8, right:8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
          <XAxis dataKey="rank" {...AXIS} />
          <YAxis domain={[0.9,'auto']} {...AXIS} />
          <Tooltip content={<CustomTooltip />} cursor={{ fill:'#f4f4f5' }} />
          <ReferenceLine y={1.2} stroke="#10b981" strokeDasharray="3 3" strokeWidth={1}
            label={{ value:'1.2', position:'right', fill:'#10b981', fontSize:9 }} />
          <ReferenceLine y={1.5} stroke="#f59e0b" strokeDasharray="3 3" strokeWidth={1}
            label={{ value:'1.5', position:'right', fill:'#f59e0b', fontSize:9 }} />
          <Bar dataKey="pdi" radius={[4,4,0,0]} maxBarSize={32}>
            {data.map((e,i) => <Cell key={i} fill={pdiHex(e.pdi)} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

function ResultsDashboard({ candidates, total }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-red-500" />
        <h3 className="text-sm font-semibold text-zinc-800">筛选结果 · 数据分析</h3>
        <span className="text-xs text-zinc-400 font-mono bg-zinc-100 px-2 py-0.5 rounded-full">
          Top {candidates.length} / {total.toLocaleString()} 候选
        </span>
      </div>
      <SummaryRow candidates={candidates} total={total} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <TopKScoreChart candidates={candidates} />
        <ActivityPDIChart candidates={candidates} />
      </div>
      <SubstituentContributionCharts candidates={candidates} />
      <PDICompareChart candidates={candidates} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// 工具：平衡反引号（合并数组中未闭合的相邻行）
// ─────────────────────────────────────────────────────────────────
function balanceBackticks(lines) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    let line = lines[i];
    let cnt  = (line.match(/`/g) || []).length;
    // 奇数个反引号 → 反引号跨行，向后合并直到平衡（最多6行）
    let j = i + 1;
    while (cnt % 2 !== 0 && j < lines.length && j < i + 7) {
      line += lines[j];
      cnt   = (line.match(/`/g) || []).length;
      j++;
    }
    out.push(line);
    i = j;
  }
  return out;
}

// 工具：合并以"续接标点"开头的行到前一行
const CONTINUATION_RE = /^[）)\]】」；，。、!！?？：:]/;
function mergeContinuations(lines) {
  const out = [];
  for (const line of lines) {
    if (out.length > 0 && CONTINUATION_RE.test(line.trim())) {
      out[out.length - 1] = out[out.length - 1].trimEnd() + line.trim();
    } else {
      out.push(line);
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────
// Markdown 行内渲染（更健壮的反引号处理）
// ─────────────────────────────────────────────────────────────────
function renderInline(text) {
  if (!text) return null;

  // 先用非贪婪匹配提取所有反引号代码段，避免跨越多个段
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);

  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**') && p.length > 4)
      return <strong key={i} className="font-semibold text-zinc-800">{p.slice(2,-2)}</strong>;
    if (p.startsWith('*') && p.endsWith('*') && p.length > 2 && !p.startsWith('**'))
      return <em key={i} className="italic text-zinc-600">{p.slice(1,-1)}</em>;
    if (p.startsWith('`') && p.endsWith('`') && p.length > 2)
      return (
        <code key={i} className="px-1.5 py-0.5 bg-zinc-100 text-red-700 rounded
          text-[11px] font-mono border border-zinc-200 break-all">
          {p.slice(1,-1)}
        </code>
      );
    return p;
  });
}

// ─────────────────────────────────────────────────────────────────
// 表格单元格渲染
// ─────────────────────────────────────────────────────────────────
function renderTableCell(raw) {
  const content = (raw ?? '').trim();
  if (!content) return null;

  const smilesOnly = content.match(/^`([^`]+)`$/);
  if (smilesOnly) {
    const inner = smilesOnly[1];
    const looksLikeSmiles = inner.length > 8 && /[\[\]()=#@+\-\\\/]/.test(inner);
    if (looksLikeSmiles) {
      return (
        <code className="block max-w-[200px] overflow-x-auto whitespace-nowrap
          font-mono text-[10px] text-red-700 bg-zinc-50 px-1.5 py-0.5
          rounded border border-zinc-200 leading-5">
          {inner}
        </code>
      );
    }
    return (
      <code className="px-1.5 py-0.5 bg-zinc-100 text-red-700 rounded
        text-[11px] font-mono border border-zinc-200">
        {inner}
      </code>
    );
  }
  return <span className="text-[11px] leading-relaxed">{renderInline(content)}</span>;
}

// ─────────────────────────────────────────────────────────────────
// 核心 Markdown 渲染器
// ─────────────────────────────────────────────────────────────────
function VHTSMarkdownBlock({ text }) {
  if (!text) return null;

  // ══════════════════════════════════════════════════════════════
  // 三遍预处理
  // ══════════════════════════════════════════════════════════════
  const processedLines = (() => {
    const raw = text
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .split('\n');

    // 块级开始标志（不参与合并）
    const isBlockBoundary = (s) =>
      !s ||
      /^#{1,3}\s/.test(s) ||
      s.startsWith('|') ||
      /^[-*_]{3,}$/.test(s);

    // ── Pass 1：合并未闭合反引号 ────────────────────────────────
    const p1 = [];
    let i = 0;
    while (i < raw.length) {
      const t = raw[i].trim();
      if (isBlockBoundary(t)) { p1.push(raw[i]); i++; continue; }

      let line = t;
      let cnt  = (line.match(/`/g) || []).length;

      if (cnt % 2 !== 0) {
        let j = i + 1;
        while (cnt % 2 !== 0 && j < raw.length && j < i + 7) {
          const nt = raw[j].trim();
          if (!nt || isBlockBoundary(nt)) break;
          line += nt;
          cnt   = (line.match(/`/g) || []).length;
          j++;
        }
        // 保留原始缩进前缀（对列表项很重要）
        const indent = raw[i].match(/^(\s*[-*\d.]?\s?)/)?.[1] ?? '';
        p1.push(indent + line.trimStart());
        i = j;
      } else {
        p1.push(raw[i]);
        i++;
      }
    }

    // ── Pass 2：合并以续接标点开头的行 ─────────────────────────
    const p2 = [];
    for (const line of p1) {
      const t = line.trim();
      if (p2.length > 0 && t && CONTINUATION_RE.test(t) && !isBlockBoundary(t)) {
        p2[p2.length - 1] = p2[p2.length - 1].trimEnd() + t;
      } else {
        p2.push(line);
      }
    }

    // ── Pass 3：合并折行表格 ────────────────────────────────────
    const p3 = [];
    let m = 0;
    while (m < p2.length) {
      const t = p2[m].trim();
      if (t.startsWith('|') && !t.endsWith('|')) {
        let joined = t;
        let j = m + 1;
        while (j < p2.length && j < m + 8) {
          const next = p2[j].trim();
          if (!next) break;
          if (/^[#>\-*]/.test(next) || /^\d+\./.test(next)) break;
          joined += ' ' + next;
          j++;
          if (joined.endsWith('|')) break;
        }
        p3.push(joined);
        m = j;
      } else {
        p3.push(p2[m]);
        m++;
      }
    }

    return p3;
  })();

  // ══════════════════════════════════════════════════════════════
  // 块级渲染
  // ══════════════════════════════════════════════════════════════
  const elements = [];
  let tableRows = [], inTable = false;
  let bqLines   = [], inBq   = false;

  // ── flush 表格 ─────────────────────────────────────────────────
  const flushTable = () => {
    const valid = tableRows.filter(r => Array.isArray(r));
    if (!valid.length) { tableRows = []; inTable = false; return; }
    const [header, ...body] = valid;
    elements.push(
      <div key={`tbl-${elements.length}`}
        className="overflow-x-auto my-4 rounded-xl border border-zinc-200 shadow-sm">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="bg-zinc-50 border-b border-zinc-200">
              {header.map((c, ci) => (
                <th key={ci} className="px-3.5 py-2.5 text-left text-[10px] font-bold
                  text-zinc-500 uppercase tracking-wider whitespace-nowrap">
                  {renderInline(c.trim())}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, ri) => (
              <tr key={ri} className={`border-b border-zinc-100 hover:bg-red-50/20
                transition-colors ${ri % 2 === 0 ? '' : 'bg-zinc-50/60'}`}>
                {row.map((c, ci) => (
                  <td key={ci} className={`px-3.5 py-2 align-top ${
                    ci === 0
                      ? 'font-medium text-zinc-800 font-mono text-[11px] whitespace-nowrap'
                      : 'text-zinc-600'
                  }`}>
                    {renderTableCell(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
    tableRows = []; inTable = false;
  };

  // ── flush 引用块（内部也做续接合并 + 反引号平衡）──────────────
  const flushBlockquote = () => {
    if (!bqLines.length) { bqLines = []; inBq = false; return; }

    const isWarning = bqLines.some(l => l.includes('⚠️') || l.includes('系统提示'));

    // 去掉 > 前缀
    let cleanLines = bqLines
      .map(l => l.replace(/^>\s*/, '').trim())
      .filter(Boolean);

    // 过滤标题行
    cleanLines = cleanLines.flatMap(line => {
      if (isWarning && line.includes('⚠️') && line.includes('系统提示')) {
        const after = line.replace(/.*系统提示[】：:：]?\s*/, '').trim();
        return after ? [after] : [];
      }
      return [line];
    });

    // ① 合并续接标点开头的行
    cleanLines = mergeContinuations(cleanLines);

    // ② 平衡反引号跨行
    cleanLines = balanceBackticks(cleanLines);

    elements.push(
      <div key={`bq-${elements.length}`}
        className={`my-3 rounded-xl border px-4 py-3 ${
          isWarning
            ? 'border-l-2 border-red-200 bg-zinc-50'
            : 'border-zinc-200 bg-zinc-50'
        }`}>
        <div className="flex items-center gap-2 mb-2">
          {isWarning
            ? <AlertCircle className="w-3 h-3 text-red-400 shrink-0" />
            : <Info        className="w-3 h-3 text-zinc-400 shrink-0" />}
          <span className={`text-[10px] font-bold uppercase tracking-widest ${
            isWarning ? 'text-red-400' : 'text-zinc-400'
          }`}>
            {isWarning ? '校验提示' : '说明'}
          </span>
        </div>
        <div className="space-y-1.5 pl-5">
          {cleanLines.map((line, idx) => {
            if (line.startsWith('- ')) {
              return (
                <div key={idx} className="flex items-start gap-2">
                  <span className="w-1 h-1 rounded-full bg-zinc-400 mt-1.5 shrink-0" />
                  <span className="text-[11px] text-zinc-600 leading-relaxed">
                    {renderInline(line.slice(2))}
                  </span>
                </div>
              );
            }
            return (
              <p key={idx} className="text-[11px] text-zinc-600 leading-relaxed">
                {renderInline(line)}
              </p>
            );
          })}
        </div>
      </div>
    );
    bqLines = []; inBq = false;
  };

  // ── 逐行解析 ───────────────────────────────────────────────────
  processedLines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();

    // 引用块
    if (trimmed.startsWith('>')) {
      if (inTable) flushTable();
      inBq = true;
      bqLines.push(trimmed);
      return;
    }
    if (inBq) flushBlockquote();

    // 表格（只要以 | 开头即可）
    if (trimmed.startsWith('|')) {
      inTable = true;
      if (/^[\s|:-]+$/.test(trimmed)) { tableRows.push('SEP'); return; }
      const normalized = trimmed.endsWith('|') ? trimmed : trimmed + ' |';
      const cells = normalized.split('|').filter((_, ci, a) => ci > 0 && ci < a.length - 1);
      if (cells.length > 0) tableRows.push(cells);
      return;
    }
    if (inTable) flushTable();

    if (!trimmed) { elements.push(<div key={idx} className="h-2.5" />); return; }

    // H2
    if (trimmed.startsWith('## ')) {
      const title = trimmed.slice(3).trim();
      if (!title) return;
      elements.push(
        <div key={idx} className="flex items-center gap-3 mt-7 mb-3.5">
          <div className="w-1 h-6 bg-red-500 rounded-full shrink-0" />
          <h2 className="text-sm font-bold text-zinc-900">{title}</h2>
          <div className="flex-1 h-px bg-gradient-to-r from-zinc-200 to-transparent" />
        </div>
      ); return;
    }

    // H3
    if (trimmed.startsWith('### ')) {
      const title = trimmed.slice(4).trim();
      if (!title) return;
      elements.push(
        <div key={idx} className="flex items-center gap-2 mt-4 mb-2">
          <div className="w-0.5 h-4 bg-red-200 rounded-full" />
          <h3 className="text-xs font-bold text-zinc-700">{title}</h3>
        </div>
      ); return;
    }

    // H1
    if (trimmed.startsWith('# ')) {
      elements.push(
        <h1 key={idx} className="text-sm font-bold text-zinc-900 mt-5 mb-3 pb-2 border-b-2 border-red-100">
          {trimmed.slice(2).trim()}
        </h1>
      ); return;
    }

    // 无序列表
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      const indent = rawLine.search(/\S/);
      elements.push(
        <div key={idx} className={`flex gap-2.5 mb-1.5 ${indent >= 2 ? 'ml-6' : 'ml-2'}`}>
          <span className={`shrink-0 rounded-full mt-1.5 ${
            indent >= 2 ? 'w-1 h-1 bg-zinc-300' : 'w-1.5 h-1.5 bg-red-400'
          }`} />
          <span className="text-xs text-zinc-700 leading-relaxed">
            {renderInline(trimmed.replace(/^[-*]\s+/, ''))}
          </span>
        </div>
      ); return;
    }

    // 有序列表
    if (/^\d+\.\s/.test(trimmed)) {
      const m = trimmed.match(/^(\d+)\.\s+(.*)/);
      if (m) {
        elements.push(
          <div key={idx} className="flex gap-2.5 ml-2 mb-1.5">
            <span className="text-[11px] font-bold text-red-400 font-mono shrink-0 w-4 text-right mt-0.5">
              {m[1]}.
            </span>
            <span className="text-xs text-zinc-700 leading-relaxed">{renderInline(m[2])}</span>
          </div>
        ); return;
      }
    }

    // 分割线
    if (/^[-*_]{3,}$/.test(trimmed)) {
      elements.push(<hr key={idx} className="my-4 border-zinc-200" />);
      return;
    }

    // 普通段落
    elements.push(
      <p key={idx} className="text-xs text-zinc-700 leading-relaxed mb-1.5">
        {renderInline(trimmed)}
      </p>
    );
  });

  if (inTable) flushTable();
  if (inBq)    flushBlockquote();

  return <>{elements}</>;
}

// ─────────────────────────────────────────────
// AI 流式分析面板
// ─────────────────────────────────────────────
function AIStreamPanel({ analysis, streaming, engine, thinking }) {
  const [showThink, setShowThink] = useState(false);
  if (!analysis && !streaming) return null;
  return (
    <div className="border border-zinc-200 rounded-2xl overflow-hidden bg-white shadow-sm">
      <div className={`flex items-center justify-between px-5 py-3.5 border-b border-zinc-100
        bg-gradient-to-r from-zinc-50 ${streaming ? 'to-red-50/40' : 'to-emerald-50/30'}`}>
        <div className="flex items-center gap-3">
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
            streaming ? 'bg-red-100 animate-pulse' : 'bg-emerald-100'
          }`}>
            <Brain className={`w-4 h-4 ${streaming ? 'text-red-500' : 'text-emerald-500'}`} />
          </div>
          <div>
            <p className="text-sm font-semibold text-zinc-800">AI 结构-活性关系解读</p>
            <p className={`text-[11px] ${streaming ? 'text-red-400' : 'text-emerald-500'}`}>
              {streaming
                ? '正在生成分析报告…'
                : `解读完成${engine ? ` · ${engine === 'deepseek' ? 'DeepSeek-R1' : engine}` : ''}`}
            </p>
          </div>
        </div>
        {streaming ? (
          <div className="flex items-center gap-1">
            {[0,120,240].map(d => (
              <span key={d} className="w-1.5 h-1.5 bg-red-400 rounded-full animate-pulse"
                style={{ animationDelay:`${d}ms` }} />
            ))}
          </div>
        ) : thinking ? (
          <button onClick={() => setShowThink(v => !v)}
            className="flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-700 transition-colors">
            {showThink ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            {showThink ? '收起推理' : '查看推理链'}
          </button>
        ) : null}
      </div>

      {thinking && showThink && (
        <div className="px-5 py-3 border-b border-zinc-100 bg-zinc-50">
          <pre className="text-[10px] text-zinc-500 font-mono whitespace-pre-wrap
            leading-relaxed max-h-40 overflow-y-auto">
            {thinking}
          </pre>
        </div>
      )}

      <div className="px-6 py-5">
        {!analysis && streaming && (
          <div className="space-y-3 animate-pulse">
            <div className="h-1.5 bg-zinc-100 rounded-full w-2/3" />
            <div className="h-7 bg-zinc-100 rounded-lg w-full" />
            {[0.9,0.7,1,0.6,0.8,0.5,0.75].map((w,i) => (
              <div key={i} className="h-2.5 bg-zinc-100 rounded-full" style={{ width:`${w*100}%` }} />
            ))}
          </div>
        )}
        {analysis && (
          <div>
            <VHTSMarkdownBlock text={analysis} />
            {streaming && (
              <span className="inline-block w-0.5 h-3.5 bg-red-500 rounded
                animate-pulse ml-0.5 align-middle" />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// 进度阶段栏
// ─────────────────────────────────────────────
function StageBar({ stages, isFinished }) {
  if (!stages.length) return null;
  return (
    <div className="space-y-1.5">
      {stages.map((s, i) => {
        const isErr  = s.stage === 'error';
        const isDone = s.stage === 'done';
        const isAI   = s.stage === 'ai_analysis';
        const isRank = s.stage === 'ranking_done';
        const progress = isFinished && !isErr && !isDone ? 1 : (s.progress ?? 0);
        const showPct  = progress > 0 && progress < 1;
        return (
          <div key={i} className={`flex items-center gap-3 px-3.5 py-2 rounded-xl border text-xs transition-all ${
            isErr  ? 'bg-red-50     border-red-200     text-red-700'
          : isDone ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
          : isAI   ? 'bg-red-50     border-red-200     text-red-700'
          : isRank ? 'bg-blue-50    border-blue-200    text-blue-700'
                   : 'bg-zinc-50    border-zinc-200    text-zinc-600'
          }`}>
            {isErr  ? <AlertCircle className="w-3.5 h-3.5 shrink-0" />
           : isDone ? <CheckCircle  className="w-3.5 h-3.5 shrink-0" />
           : isAI   ? <Brain        className="w-3.5 h-3.5 shrink-0 animate-pulse" />
           : isRank ? <Sparkles     className="w-3.5 h-3.5 shrink-0" />
                    : <Loader2 className={`w-3.5 h-3.5 shrink-0 ${isFinished?'':'animate-spin'}`} />}
            <span className="flex-1 font-medium">
              {STAGE_LABEL[s.stage] ?? s.stage}
              {s.message && s.message !== STAGE_LABEL[s.stage]
                ? <span className="text-zinc-400 font-normal ml-1">— {s.message}</span>
                : null}
            </span>
            {showPct && (
              <span className="text-[10px] font-mono tabular-nums shrink-0">
                {(progress * 100).toFixed(0)}%
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────
// 候选分子卡片
// ─────────────────────────────────────────────
function CandidateCard({ cand, onSelect }) {
  const [open, setOpen] = useState(false);
  const rank  = cand.predicted_rank;
  const score = cand.predicted_score ?? 0;
  const rankBg =
    rank === 1 ? 'bg-amber-500 text-white' :
    rank <= 3  ? 'bg-zinc-700  text-white' :
    rank <= 10 ? 'bg-zinc-400  text-white' :
                 'bg-zinc-100  text-zinc-500';
  return (
    <div className={`border rounded-xl overflow-hidden transition-all ${
      cand.selected
        ? 'border-emerald-300 bg-emerald-50/50'
        : 'border-zinc-200 bg-white hover:border-red-200 hover:shadow-sm'
    }`}>
      <div className="flex items-center gap-3 px-4 py-3">
        <span className={`w-7 h-7 rounded-full ${rankBg} text-xs font-bold
          flex items-center justify-center shrink-0`}>
          {rank}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-mono text-zinc-700 truncate" title={cand.smiles}>
            {cand.formula || cand.smiles.slice(0, 48)}
          </p>
          <div className="flex flex-wrap gap-2 mt-0.5">
            {Object.entries(cand.substituents ?? {}).map(([k,v]) => (
              <span key={k} className="text-[10px] font-mono">
                <span className="text-zinc-400">{k}=</span>
                <span className="text-zinc-600">{v}</span>
              </span>
            ))}
          </div>
        </div>
        <div className="text-right shrink-0 mr-1">
          <p className={`text-base font-mono font-bold ${scoreCls(score)}`}>{score.toFixed(3)}</p>
          <p className={`text-[10px] font-mono ${pdiCls(cand.predicted_pdi)}`}>
            PDI {cand.predicted_pdi?.toFixed(2) ?? '—'}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button onClick={onSelect} disabled={cand.selected}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              cand.selected
                ? 'bg-emerald-100 text-emerald-700 border border-emerald-300'
                : 'bg-red-600 hover:bg-red-500 text-white shadow-sm'
            }`}>
            {cand.selected ? '已选' : '选用'}
          </button>
          <button onClick={() => setOpen(o => !o)}
            className="p-1.5 text-zinc-400 hover:text-zinc-700 transition-colors rounded-lg hover:bg-zinc-100">
            {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
      {open && (
        <div className="px-4 pb-3 border-t border-zinc-100 bg-zinc-50 pt-2.5">
          <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">完整 SMILES</p>
          <code className="text-[11px] text-zinc-600 break-all leading-relaxed font-mono">
            {cand.smiles}
          </code>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// 主组件
// ─────────────────────────────────────────────
export default function VHTSModule() {
  const [name,     setName]     = useState('');
  const [scaffold, setScaffold] = useState('');
  const [polyType, setPolyType] = useState('ethylene');
  const [topK,     setTopK]     = useState(10);
  const [subMap,   setSubMap]   = useState([{ key:'R1', values:'' }]);

  const [stages,      setStages]      = useState([]);
  const [candidates,  setCandidates]  = useState([]);
  const [aiEngine,    setAiEngine]    = useState('');
  const [streamingAI, setStreamingAI] = useState(false);
  const [total,       setTotal]       = useState(0);
  const [running,     setRunning]     = useState(false);
  const [hasRun,      setHasRun]      = useState(false);
  const [error,       setError]       = useState('');
  const [rawAIText,   setRawAIText]   = useState('');

  const processedAI = useMemo(() => {
    if (!rawAIText) return { main:'', thinking:'' };
    const start = rawAIText.indexOf('<think>');
    const end   = rawAIText.indexOf('</think>');
    if (start === -1) return { main:rawAIText, thinking:'' };
    const before   = rawAIText.slice(0, start);
    const thinking = end >= 0 ? rawAIText.slice(start+7, end) : rawAIText.slice(start+7);
    const after    = end >= 0 ? rawAIText.slice(end+8) : '';
    return { main:(before+after).trim(), thinking:thinking.trim() };
  }, [rawAIText]);

  const [drawerTarget, setDrawerTarget] = useState(null);
  const abortRef = useRef(null);

  const addSub    = () => setSubMap(p => [...p, { key:`R${p.length+1}`, values:'' }]);
  const removeSub = i  => setSubMap(p => p.filter((_, idx) => idx !== i));
  const updateSub = (i, field, val) =>
    setSubMap(p => p.map((s, idx) => idx===i ? { ...s, [field]:val } : s));

  const loadExample = ex => {
    setScaffold(ex.scaffold); setName(ex.name);
    setSubMap(Object.entries(ex.map).map(([k,v]) => ({ key:k, values:v })));
    setStages([]); setCandidates([]);
    setRawAIText(''); setAiEngine(''); setError('');
  };

  const handleDrawerConfirm = useCallback((formula, smiles) => {
    const value = smiles || formula;
    if (!drawerTarget) return;
    if (drawerTarget.type === 'scaffold') {
      setScaffold(value); setStages([]); setCandidates([]);
      setRawAIText(''); setError('');
    } else if (drawerTarget.type === 'sub') {
      setSubMap(prev => prev.map((s, i) => {
        if (i !== drawerTarget.idx) return s;
        const existing = s.values.trim();
        return { ...s, values: existing ? `${existing},${value}` : value };
      }));
    }
  }, [drawerTarget]);

  const buildSubMap = () => {
    const m = {};
    for (const s of subMap)
      if (s.key && s.values)
        m[s.key] = s.values.split(',').map(v => v.trim()).filter(Boolean);
    return m;
  };

  const addOrUpdateStage = useCallback(d => {
    setStages(prev => [...prev.filter(s => s.stage !== d.stage), d]);
  }, []);

  const handleRun = useCallback(async () => {
    if (!scaffold.trim()) { setError('请输入或绘制骨架 SMILES'); return; }
    const sm = buildSubMap();
    if (!Object.keys(sm).length) { setError('请至少定义一个取代基'); return; }

    setRunning(true); setHasRun(true);
    setStages([]); setCandidates([]);
    setRawAIText(''); setAiEngine('');
    setStreamingAI(false); setError(''); setTotal(0);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await fetch(`${API}/api/vhts/jobs/stream`, {
        method:  'POST',
        headers: { 'Content-Type':'application/json' },
        body: JSON.stringify({
          name:                name || `VHTS_${Date.now()}`,
          scaffold_smiles:     scaffold,
          substituent_map:     sm,
          polymerization_type: polyType,
          top_k:               topK,
        }),
        signal: ctrl.signal,
      });

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status} — ${body.slice(0,100)}`);
      }

      const reader = res.body.getReader();
      const dec    = new TextDecoder();
      let buf      = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream:true });
        const parts = buf.split('\n\n');
        buf = parts.pop() ?? '';

        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith('data: ')) continue;
          let d;
          try { d = JSON.parse(line.slice(6)); } catch { continue; }

          switch (d.stage) {
            case 'enumeration': case 'feature': case 'prediction': case 'ranking':
              addOrUpdateStage(d); break;
            case 'ranking_done':
              addOrUpdateStage(d);
              setCandidates(d.top_candidates ?? []);
              setTotal(d.total ?? 0); break;
            case 'ai_analysis':
              setStreamingAI(true); addOrUpdateStage(d); break;
            case 'ai_token':
              setRawAIText(p => p + (d.token || '')); break;
            case 'done':
              setStreamingAI(false);
              setStages(prev => prev.map(s =>
                s.stage !== 'done' && s.stage !== 'error' ? { ...s, progress:1 } : s
              ));
              addOrUpdateStage(d);
              if (d.top_candidates?.length) setCandidates(d.top_candidates);
              if (d.total)       setTotal(d.total);
              if (d.ai_engine)   setAiEngine(d.ai_engine);
              if (d.ai_analysis) setRawAIText(d.ai_analysis);
              if (d.ai_thinking && !rawAIText)
                setRawAIText(`<think>${d.ai_thinking}</think>${d.ai_analysis ?? ''}`);
              break;
            case 'error':
              setError(d.message ?? '未知错误');
              addOrUpdateStage(d); setStreamingAI(false); break;
            default:
              if (d.stage) addOrUpdateStage(d);
          }
        }
      }
    } catch (e) {
      if (e.name !== 'AbortError') {
        setError(e.message);
        setStages(prev => [...prev, { stage:'error', message:e.message }]);
      }
      setStreamingAI(false);
    } finally {
      setRunning(false);
    }
  }, [scaffold, subMap, name, polyType, topK, addOrUpdateStage]);

  const handleStop = () => {
    abortRef.current?.abort();
    setRunning(false); setStreamingAI(false);
  };

  const isFinished = !running && hasRun && !error;

  return (
    <div className="space-y-5">

      {/* ── 输入面板 ── */}
      <div className="bg-white border border-zinc-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-start gap-3 mb-5">
          <div className="w-9 h-9 bg-red-600 rounded-xl flex items-center justify-center shrink-0">
            <Cpu className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">虚拟高通量筛选（VHTS）</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              枚举取代基 → 3D 特征提取 → ML 预测活性 → Top-K 排名 → AI 流式解读
            </p>
          </div>
        </div>

        <div className="mb-4">
          <p className="text-xs text-zinc-400 mb-2 font-medium">快速示例</p>
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map(ex => (
              <button key={ex.name} onClick={() => loadExample(ex)} title={ex.desc}
                className={`px-2.5 py-1 rounded-lg border text-xs font-mono transition-all ${
                  scaffold === ex.scaffold
                    ? 'border-red-400 text-red-700 bg-red-50'
                    : 'border-zinc-200 text-zinc-500 hover:border-red-300 hover:text-red-600'
                }`}>
                {ex.name}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">任务名称</label>
              <input value={name} onChange={e => setName(e.target.value)}
                placeholder="可选，不填自动生成"
                className="w-full border border-zinc-300 rounded-lg px-3 py-2
                  text-sm focus:outline-none focus:border-red-400 transition-colors" />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">聚合反应类型</label>
              <select value={polyType} onChange={e => setPolyType(e.target.value)}
                className="w-full border border-zinc-300 rounded-lg px-3 py-2
                  text-sm focus:outline-none focus:border-red-400">
                <option value="ethylene">乙烯聚合</option>
                <option value="propylene">丙烯聚合</option>
                <option value="alpha_olefin">α-烯烃聚合</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 mb-1">
              骨架 SMILES（用 [R1],[R2]… 标记替换位点）
            </label>
            <div className="flex gap-2 flex-wrap sm:flex-nowrap">
              <input value={scaffold} onChange={e => setScaffold(e.target.value)}
                placeholder="例：Cl[Zr](Cl)(c1cccc1[R1])c1cccc1[R2]"
                disabled={running}
                className="flex-1 min-w-0 border border-zinc-300 rounded-lg
                  px-3.5 py-2.5 text-sm font-mono placeholder-zinc-400
                  focus:outline-none focus:ring-2 focus:ring-red-500/20
                  focus:border-red-400 transition-all disabled:bg-zinc-50 disabled:text-zinc-400" />
              <button onClick={() => setDrawerTarget({ type:'scaffold' })} disabled={running}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg
                  border border-red-300 bg-white text-red-600 hover:bg-red-50
                  hover:border-red-400 text-sm font-medium transition-all
                  shrink-0 disabled:opacity-40">
                <PenLine className="w-4 h-4" />
                <span className="hidden sm:inline">{scaffold ? '编辑' : '绘制'}</span>
              </button>
            </div>
            {scaffold && (
              <p className="mt-1.5 text-[10px] text-zinc-400 font-mono truncate">
                当前骨架：<span className="text-red-600">{scaffold}</span>
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-zinc-600">
                取代基库 <span className="ml-1 text-zinc-400 font-normal">（逗号分隔 SMILES）</span>
              </label>
              <button onClick={addSub}
                className="flex items-center gap-1 text-xs text-red-600 hover:text-red-800 transition-colors">
                <Plus className="w-3.5 h-3.5" /> 添加位点
              </button>
            </div>
            <div className="space-y-2">
              {subMap.map((s, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <input value={s.key} onChange={e => updateSub(i,'key',e.target.value)}
                    placeholder="R1"
                    className="w-16 border border-zinc-300 rounded-lg px-2 py-1.5
                      text-xs font-mono text-center focus:outline-none focus:border-red-400 shrink-0" />
                  <span className="text-zinc-300 text-xs shrink-0">→</span>
                  <input value={s.values} onChange={e => updateSub(i,'values',e.target.value)}
                    placeholder="C,CC,CCC,c1ccccc1（逗号分隔）"
                    className="flex-1 border border-zinc-300 rounded-lg px-3 py-1.5
                      text-xs font-mono focus:outline-none focus:border-red-400 min-w-0" />
                  <button onClick={() => setDrawerTarget({ type:'sub', idx:i })} disabled={running}
                    title={`绘制并追加到 ${s.key || `R${i+1}`}`}
                    className="flex items-center justify-center w-7 h-7 rounded-lg
                      border border-red-200 bg-white text-red-500 hover:bg-red-50
                      hover:border-red-400 disabled:opacity-40 transition-colors shrink-0">
                    <PenLine className="w-3.5 h-3.5" />
                  </button>
                  {subMap.length > 1 && (
                    <button onClick={() => removeSub(i)}
                      className="text-zinc-300 hover:text-red-500 transition-colors shrink-0">
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-end gap-4 flex-wrap pt-1">
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">返回 Top-K</label>
              <input type="number" value={topK} onChange={e => setTopK(Number(e.target.value))}
                min={1} max={100}
                className="w-24 border border-zinc-300 rounded-lg px-3 py-2
                  text-sm text-center font-mono focus:outline-none focus:border-red-400" />
            </div>
            {running ? (
              <button onClick={handleStop}
                className="flex items-center gap-1.5 px-4 py-2 bg-zinc-800
                  hover:bg-zinc-700 text-white rounded-lg text-sm font-medium transition-colors">
                <Square className="w-3.5 h-3.5" /> 停止
              </button>
            ) : (
              <button onClick={handleRun} disabled={!scaffold.trim()}
                className="flex items-center gap-1.5 px-4 py-2 bg-red-600
                  hover:bg-red-500 disabled:bg-zinc-200 disabled:text-zinc-400
                  text-white rounded-lg text-sm font-medium shadow-sm transition-colors">
                <Play className="w-3.5 h-3.5" /> 开始筛选
              </button>
            )}
          </div>

          {error && (
            <p className="text-xs text-red-500 bg-red-50 border border-red-200
              rounded-lg px-3 py-2 break-all">{error}</p>
          )}
        </div>
      </div>

      {/* ── 进度面板 ── */}
      {stages.length > 0 && (
        <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            {running
              ? <Loader2     className="w-4 h-4 text-red-500 animate-spin" />
              : <CheckCircle className="w-4 h-4 text-emerald-500" />}
            <span className={`text-sm font-semibold ${running ? 'text-red-700' : 'text-emerald-700'}`}>
              {running ? '筛选进行中…' : '全部完成'}
            </span>
            {total > 0 && (
              <span className="text-xs text-zinc-400 font-mono ml-auto">
                共枚举 {total.toLocaleString()} 个分子
              </span>
            )}
          </div>
          <StageBar stages={stages} isFinished={isFinished} />
        </div>
      )}

      {/* ── 数据分析仪表盘 ── */}
      {candidates.length > 0 && (
        <ResultsDashboard candidates={candidates} total={total} />
      )}

      {/* ── AI 流式解读 ── */}
      <AIStreamPanel
        analysis={processedAI.main}
        streaming={streamingAI}
        engine={aiEngine}
        thinking={processedAI.thinking}
      />

      {/* ── 候选分子列表 ── */}
      {candidates.length > 0 && (
        <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-4 pb-3 border-b border-zinc-100">
            <TrendingUp className="w-4 h-4 text-red-500" />
            <h3 className="text-sm font-semibold text-zinc-700">Top {candidates.length} 候选分子</h3>
            {streamingAI && (
              <span className="flex items-center gap-1 text-xs text-red-400 ml-1">
                <Brain className="w-3 h-3 animate-pulse" /> AI 解读中…
              </span>
            )}
            <span className="ml-auto text-[10px] text-zinc-400">点击「选用」加入合成队列</span>
          </div>
          <div className="space-y-2">
            {candidates.map((c, i) => (
              <CandidateCard key={i} cand={c} onSelect={() => {
                const updated = [...candidates];
                updated[i] = { ...c, selected:true };
                setCandidates(updated);
              }} />
            ))}
          </div>
        </div>
      )}

      {/* ── 分子绘制弹窗 ── */}
      <MoleculeDrawer
        open={drawerTarget !== null}
        onClose={() => setDrawerTarget(null)}
        onConfirm={handleDrawerConfirm}
        initialSmiles={drawerTarget?.type === 'scaffold' ? scaffold : ''}
      />
    </div>
  );
}