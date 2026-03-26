import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowLeft, Play, Brain, Loader2, TrendingUp, CheckCircle,
  Clock, AlertCircle, RotateCcw, BookOpen, Square, Zap,
  Sparkles,
} from 'lucide-react';
import {
  getProject, getProjectRounds, analyzeResults,
  getProjectSummary, streamAnalysis,
} from '../api';
import AIThinkingPanel from './AIThinkingPanel';
import LiteratureViewer from './LiteratureViewer';
import {
  ScoreTrendChart, MetricsRadarChart,
  RoundComparisonChart, ParamScoreScatter,
} from './ScoreChart';

const API = import.meta.env.VITE_API_URL || '';

const STAGE_CFG = {
  literature_searching:  { icon: BookOpen,    color: 'text-zinc-500' },
  literature_done:       { icon: CheckCircle, color: 'text-emerald-600' },
  literature_failed:     { icon: AlertCircle, color: 'text-amber-600' },
  auto_constraints:      { icon: Sparkles,    color: 'text-red-500' },
  auto_constraints_done: { icon: CheckCircle, color: 'text-emerald-600' },
  thinking_start:        { icon: Brain,       color: 'text-red-600' },
  constraints_revised:   { icon: Sparkles,    color: 'text-emerald-600' },
  creating:              { icon: Zap,         color: 'text-zinc-500' },
  done:                  { icon: CheckCircle, color: 'text-emerald-600' },
  error:                 { icon: AlertCircle, color: 'text-red-600' },
};

function StatusBadge({ status }) {
  const styles = {
    completed: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    running:   'text-red-700 bg-red-50 border-red-200',
    pending:   'text-zinc-500 bg-zinc-100 border-zinc-200',
    failed:    'text-red-700 bg-red-50 border-red-200',
  };
  const labels = {
    completed: '完成', running: '运行中', pending: '待执行', failed: '失败',
  };
  return (
    <span className={`px-2 py-0.5 rounded-full border text-xs font-medium
      ${styles[status] ?? styles.pending}`}>
      {labels[status] ?? status}
    </span>
  );
}

function SummaryStats({ summary, project }) {
  const completed   = summary.completed_experiments ?? 0;
  const total       = summary.total_experiments ?? 0;
  const completePct = total > 0 ? (completed / total) * 100 : 0;
  const bestScore   = summary.best_score ?? 0;
  const target      = project?.score_target ?? 0.8;
  const targetMet   = summary.target_met;

  const scoreColor  =
    bestScore >= target       ? 'text-emerald-600' :
    bestScore >= target * 0.7 ? 'text-amber-600'   : 'text-red-600';
  const scoreBarColor = bestScore >= target ? 'bg-emerald-500' : 'bg-red-500';

  return (
    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
      {/* 轮次 */}
      <div className="bg-white border border-zinc-200 rounded-xl p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-widest">
            轮次
          </p>
          <div className="w-7 h-7 bg-zinc-100 rounded-lg flex items-center justify-center">
            <RotateCcw className="w-3.5 h-3.5 text-zinc-500" />
          </div>
        </div>
        <p className="text-2xl font-bold font-mono text-zinc-900">
          {summary.total_rounds}
        </p>
        <p className="text-[11px] text-zinc-400 mt-1.5">实验轮次</p>
      </div>

      {/* 总实验 */}
      <div className="bg-white border border-zinc-200 rounded-xl p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-widest">
            总实验
          </p>
          <div className="w-7 h-7 bg-zinc-100 rounded-lg flex items-center justify-center">
            <Clock className="w-3.5 h-3.5 text-zinc-500" />
          </div>
        </div>
        <p className="text-2xl font-bold font-mono text-zinc-900">{total}</p>
        <p className="text-[11px] text-zinc-400 mt-1.5">实验总量</p>
      </div>

      {/* 已完成 */}
      <div className="bg-white border border-zinc-200 rounded-xl p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-widest">
            已完成
          </p>
          <div className="w-7 h-7 bg-emerald-50 rounded-lg flex items-center justify-center">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-500" />
          </div>
        </div>
        <p className="text-2xl font-bold font-mono text-zinc-900">{completed}</p>
        <div className="mt-2.5 space-y-1.5">
          <div className="h-1.5 bg-zinc-100 rounded-full overflow-hidden">
            <div className="h-full bg-emerald-500 rounded-full transition-all duration-700"
              style={{ width: `${completePct}%` }} />
          </div>
          <p className="text-[11px] text-zinc-400 font-mono">
            {completePct.toFixed(0)}% · 共 {total} 个
          </p>
        </div>
      </div>

      {/* 最高分 */}
      <div className="bg-white border border-zinc-200 rounded-xl p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-widest">
            最高分
          </p>
          <div className="w-7 h-7 bg-red-50 rounded-lg flex items-center justify-center">
            <TrendingUp className="w-3.5 h-3.5 text-red-500" />
          </div>
        </div>
        <p className={`text-2xl font-bold font-mono ${scoreColor}`}>
          {bestScore.toFixed(4)}
        </p>
        <div className="mt-2.5 space-y-1.5">
          <div className="relative h-1.5 bg-zinc-100 rounded-full overflow-hidden">
            <div className={`h-full ${scoreBarColor} rounded-full transition-all duration-700`}
              style={{ width: `${Math.min(100, bestScore * 100)}%` }} />
            <div className="absolute top-0 bottom-0 w-px bg-zinc-400/60"
              style={{ left: `${Math.min(100, target * 100)}%` }} />
          </div>
          <p className="text-[11px] text-zinc-400 font-mono">目标 ≥ {target.toFixed(2)}</p>
        </div>
      </div>

      {/* 达标 */}
      <div className={`rounded-xl p-4 shadow-sm border transition-all ${
        targetMet
          ? 'bg-gradient-to-br from-emerald-50 to-teal-50 border-emerald-200'
          : 'bg-white border-zinc-200'
      }`}>
        <div className="flex items-center justify-between mb-3">
          <p className={`text-[10px] font-semibold uppercase tracking-widest ${
            targetMet ? 'text-emerald-500' : 'text-zinc-400'
          }`}>达标</p>
          <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${
            targetMet ? 'bg-emerald-100' : 'bg-amber-50'
          }`}>
            {targetMet
              ? <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
              : <AlertCircle className="w-3.5 h-3.5 text-amber-500" />}
          </div>
        </div>
        <p className={`text-2xl font-bold ${
          targetMet ? 'text-emerald-700' : 'text-amber-600'
        }`}>
          {targetMet ? '已达标' : '未达标'}
        </p>
        <div className="mt-2 flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-full ${
            targetMet ? 'bg-emerald-500' : 'bg-amber-400'
          }`} />
          <p className={`text-[11px] font-medium ${
            targetMet ? 'text-emerald-600' : 'text-zinc-400'
          }`}>
            {targetMet ? '目标已满足' : `目标 ≥ ${target.toFixed(2)}`}
          </p>
        </div>
      </div>
    </div>
  );
}

export default function ExperimentDashboard({ projectId, onBack }) {
  const [project, setProject] = useState(null);
  const [rounds,  setRounds]  = useState([]);
  const [summary, setSummary] = useState(null);

  const [doeStreaming,     setDoeStreaming]     = useState(false);
  const [doeStreamText,    setDoeStreamText]    = useState('');
  const [doeStages,        setDoeStages]        = useState([]);
  const [doeCurrentStage,  setDoeCurrentStage]  = useState('');
  const [doeLitRefs,       setDoeLitRefs]       = useState([]);
  const abortRef = useRef(null);

  const [streamText,     setStreamText]     = useState('');
  const [streaming,      setStreaming]      = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [litViewRound,   setLitViewRound]   = useState(null);
  const [error,          setError]          = useState('');

  const load = useCallback(async () => {
    if (!projectId) return;
    try {
      const [p, r, s] = await Promise.all([
        getProject(projectId),
        getProjectRounds(projectId),
        getProjectSummary(projectId),
      ]);
      setProject(p); setRounds(r); setSummary(s);
    } catch (e) { setError(e.message); }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  const handleGenerateStream = useCallback(async () => {
    if (doeStreaming) return;
    setDoeStreaming(true);
    setDoeStreamText(''); setDoeStages([]);
    setDoeCurrentStage(''); setDoeLitRefs([]); setError('');

    const method = rounds.length === 0 ? 'latin_hypercube' : 'bayesian';
    const useAutoConstraints = project?.ai_suggested_constraints
      ? Object.keys(project.ai_suggested_constraints).length > 0
      : true;

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const addStage = (stage, message) => {
      setDoeCurrentStage(stage);
      setDoeStages(prev => [
        ...prev,
        { stage, message, time: new Date().toLocaleTimeString() },
      ]);
    };

    try {
      const res = await fetch(
        `${API}/api/screening/${projectId}/generate-round-stream`,
        {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({
            doe_method:          method,
            num_experiments:     16,
            ai_auto_constraints: useAutoConstraints,
          }),
          signal: ctrl.signal,
        }
      );
      if (!res.ok) throw new Error(`${res.status}: ${res.statusText}`);

      const reader = res.body.getReader();
      const dec    = new TextDecoder();
      let buf = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split('\n\n'); buf = parts.pop() || '';
        for (const part of parts) {
          if (!part.startsWith('data: ')) continue;
          try {
            const d = JSON.parse(part.slice(6));
            switch (d.stage) {
              case 'literature_searching':
              case 'literature_failed':
              case 'auto_constraints':
              case 'auto_constraints_done':
              case 'auto_constraints_failed':
              case 'thinking_start':
              case 'constraints_revised':
              case 'creating':
                addStage(d.stage, d.message);
                break;
              case 'literature_done':
                addStage(d.stage, d.message);
                if (d.refs) setDoeLitRefs(d.refs);
                break;
              case 'token':
                setDoeStreamText(p => p + d.token);
                break;
              case 'done':
                addStage('done', d.message);
                await load();
                break;
              case 'error':
                addStage('error', d.message);
                setError(d.message);
                break;
            }
          } catch { /**/ }
        }
      }
    } catch (e) {
      if (e.name !== 'AbortError') setError(e.message);
    } finally { setDoeStreaming(false); }
  }, [doeStreaming, projectId, rounds.length, load, project]);

  const handleStopGenerate = () => abortRef.current?.abort();

  const handleStreamAnalysis = () => {
    setStreaming(true); setStreamText(''); setAnalysisResult(null);
    streamAnalysis(
      projectId,
      token => setStreamText(p => p + token),
      () => {
        setStreaming(false);
        analyzeResults(projectId).then(setAnalysisResult).catch(console.error);
      }
    );
  };

  const allExps = rounds.flatMap(r =>
    r.experiments.map(e => ({ ...e, round_number: r.round_number }))
  );
  const hasResults = allExps.some(e => e.composite_score != null);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between bg-white border
        border-zinc-200 rounded-xl px-5 py-4 shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={onBack}
            className="p-1.5 border border-zinc-200 hover:border-zinc-300
              hover:bg-zinc-50 rounded-lg text-zinc-400 hover:text-zinc-700
              transition-colors">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">
              {project?.name ?? '加载中…'}
            </h2>
            <p className="text-xs text-zinc-400 font-mono mt-0.5">
              {project?.catalyst_formula} · 目标 ≥ {project?.score_target}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {doeStreaming ? (
            <button onClick={handleStopGenerate}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600
                hover:bg-red-500 text-white rounded-lg text-sm font-medium
                transition-colors">
              <Square className="w-3.5 h-3.5" /> 停止
            </button>
          ) : (
            <button onClick={handleGenerateStream}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600
                hover:bg-red-500 text-white rounded-lg text-sm font-medium
                transition-colors shadow-sm">
              <Play className="w-3.5 h-3.5" />
              {rounds.length === 0 ? '生成第 1 轮 DOE' : '生成下一轮'}
            </button>
          )}
          <button
            onClick={handleStreamAnalysis}
            disabled={streaming || !hasResults}
            className="flex items-center gap-1.5 px-3 py-1.5 border
              border-zinc-300 hover:border-zinc-400 text-zinc-600
              hover:text-zinc-900 disabled:opacity-40 rounded-lg text-sm
              transition-colors bg-white">
            {streaming
              ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
              : <Brain   className="w-3.5 h-3.5" />}
            AI 分析
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-red-200 bg-red-50 text-red-600
          rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {summary && <SummaryStats summary={summary} project={project} />}

      {/* 图表区 */}
      {summary?.all_scores?.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ScoreTrendChart scores={summary.all_scores} />
          <RoundComparisonChart roundsSummary={summary.rounds_summary} />
          {summary.best_experiment && (
            <MetricsRadarChart metrics={summary.best_experiment} />
          )}
          <ParamScoreScatter experiments={allExps}
            paramName="temperature" label="温度 (°C)" />
        </div>
      )}

      {/* DOE 流式生成面板 */}
      {(doeStreaming || doeStages.length > 0) && (
        <div className="bg-white border border-zinc-200 rounded-xl
          overflow-hidden shadow-sm">
          <div className="flex items-center justify-between px-5 py-3
            border-b border-zinc-100 bg-zinc-50">
            <div className="flex items-center gap-2">
              {doeStreaming
                ? <Loader2    className="w-4 h-4 text-red-500 animate-spin" />
                : <CheckCircle className="w-4 h-4 text-emerald-500" />}
              <span className={`text-sm font-medium ${
                doeStreaming ? 'text-red-700' : 'text-emerald-700'
              }`}>
                {doeStreaming ? 'DOE 生成中' : '生成完成'}
              </span>
            </div>
            {!doeStreaming && (
              <button
                onClick={() => { setDoeStages([]); setDoeStreamText(''); }}
                className="flex items-center gap-1 text-xs text-zinc-400
                  hover:text-zinc-700 transition-colors">
                <RotateCcw className="w-3 h-3" /> 清除
              </button>
            )}
          </div>

          <div className="p-5 space-y-4">
            {/* 阶段列表 */}
            <div className="space-y-1.5">
              {doeStages.map((item, idx) => {
                const cfg  = STAGE_CFG[item.stage] ?? { icon: Zap, color: 'text-zinc-500' };
                const Icon = cfg.icon;
                return (
                  <div key={idx}
                    className="flex items-center gap-3 px-3 py-2 rounded-lg
                      bg-zinc-50 border border-zinc-100">
                    <Icon className={`w-4 h-4 ${cfg.color} shrink-0`} />
                    <span className={`flex-1 text-sm ${cfg.color}`}>{item.message}</span>
                    <span className="text-xs text-zinc-400 font-mono shrink-0">
                      {item.time}
                    </span>
                  </div>
                );
              })}
              {doeStreaming && doeCurrentStage === 'thinking_start' && (
                <div className="flex items-center gap-2 px-3 py-2">
                  {[0,100,200].map(d => (
                    <span key={d} className="w-2 h-2 bg-red-400 rounded-full
                      animate-pulse" style={{ animationDelay: `${d}ms` }} />
                  ))}
                  <span className="text-sm text-red-600 ml-1">AI 正在推理…</span>
                </div>
              )}
            </div>

            {/* AI 思考面板 */}
            <AIThinkingPanel
              thinking={doeStreamText}
              streaming={doeStreaming}
              title={`第 ${rounds.length + (doeStreaming ? 1 : 0)} 轮 DOE 设计推理`}
            />
          </div>
        </div>
      )}

      {/* 结果分析流式 */}
      {(streaming || streamText) && (
        <AIThinkingPanel
          thinking={streamText}
          streaming={streaming}
          title="AI 实验结果分析"
        />
      )}

      {/* 分析结论 */}
      {analysisResult && (
        <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-4 pb-3 border-b border-zinc-100">
            <Brain className="w-4 h-4 text-red-500" />
            <h3 className="text-sm font-semibold text-zinc-700">分析结论</h3>
            {analysisResult.ai_engine && (
              <span className="text-xs text-zinc-400 font-mono bg-zinc-100
                px-2 py-0.5 rounded-full ml-auto">
                {analysisResult.ai_engine}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="bg-red-50 border border-red-200 rounded-xl p-3">
              <p className="text-xs text-red-500 font-medium mb-1">最高综合分</p>
              <p className="text-2xl font-mono font-bold text-red-700">
                {analysisResult.best_score?.toFixed(4)}
              </p>
            </div>
            <div className={`border rounded-xl p-3 ${
              analysisResult.target_met
                ? 'bg-emerald-50 border-emerald-200'
                : 'bg-amber-50 border-amber-200'
            }`}>
              <p className={`text-xs font-medium mb-1 ${
                analysisResult.target_met ? 'text-emerald-500' : 'text-amber-500'
              }`}>达标状态</p>
              <p className={`text-2xl font-mono font-bold ${
                analysisResult.target_met ? 'text-emerald-700' : 'text-amber-700'
              }`}>
                {analysisResult.target_met ? '已达标' : '未达标'}
              </p>
            </div>
          </div>
          {analysisResult.ai_thinking && (
            <AIThinkingPanel
              thinking={analysisResult.ai_thinking}
              title="分析推理过程"
            />
          )}
        </div>
      )}

      {/* 轮次列表 */}
      {rounds.map(round => (
        <div key={round.id}
          className="bg-white border border-zinc-200 rounded-xl
            overflow-hidden shadow-sm">
          {/* 轮次 Header */}
          <div className="flex items-center justify-between px-5 py-3
            border-b border-zinc-100 bg-zinc-50">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-sm font-semibold text-zinc-800">
                第 {round.round_number} 轮
              </span>
              <span className="text-xs text-zinc-400 font-mono bg-zinc-200
                px-2 py-0.5 rounded-full">
                {round.doe_method}
              </span>
              <span className="text-xs text-zinc-400 font-mono">
                {round.experiments.filter(e => e.status === 'completed').length}
                /{round.experiments.length} 完成
              </span>
              {round.ai_auto_constraints &&
               Object.keys(round.ai_auto_constraints).length > 0 && (
                <span className="flex items-center gap-1 text-xs text-red-600
                  bg-red-50 border border-red-200 px-2 py-0.5 rounded-full">
                  <Sparkles className="w-3 h-3" /> AI 约束
                </span>
              )}
              {round.literature_refs?.filter(r => r?.title).length > 0 && (
                <button onClick={() => setLitViewRound(round)}
                  className="flex items-center gap-1 px-2 py-0.5 border
                    border-zinc-200 hover:border-red-300 hover:bg-red-50
                    rounded-full text-xs text-zinc-500 hover:text-red-600
                    transition-colors">
                  <BookOpen className="w-3 h-3" />
                  {round.literature_refs.filter(r => r?.title).length} 篇文献
                </button>
              )}
            </div>
            <StatusBadge status={round.status} />
          </div>

          {/* AI 推理面板 */}
          {round.ai_thinking && (
            <div className="px-5 py-3 border-b border-zinc-100">
              <AIThinkingPanel
                thinking={round.ai_thinking}
                title={`第 ${round.round_number} 轮 DOE 推理`}
              />
            </div>
          )}

          {/* 实验表格 */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-100 bg-zinc-50/80">
                  {['#','配比','浓度','温度(°C)','时间(min)',
                    '转化率','选择性','PDI','活性','综合分','状态'].map((h, i) => (
                    <th key={i} className={`px-3 py-3 text-xs font-semibold
                      text-zinc-500 uppercase tracking-wide whitespace-nowrap ${
                      i === 0 ? 'text-left' : 'text-right'
                    } last:text-center`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-50">
                {round.experiments.map(exp => {
                  const isBest = summary?.best_experiment?.id === exp.id;
                  const target = project?.score_target ?? 0.8;
                  return (
                    <tr key={exp.id} className={`transition-colors ${
                      isBest ? 'bg-red-50/60' : 'hover:bg-zinc-50/80'
                    }`}>
                      <td className="px-3 py-2.5 font-mono text-zinc-600 text-sm">
                        {isBest && <span className="text-amber-500 mr-1">★</span>}
                        {String(exp.experiment_index).padStart(2, '0')}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-zinc-700 text-xs">
                        {exp.catalyst_ratio?.toFixed(4)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-zinc-700 text-xs">
                        {exp.concentration?.toFixed(3)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-zinc-700 text-xs">
                        {exp.temperature?.toFixed(1)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-zinc-700 text-xs">
                        {exp.reaction_time?.toFixed(0)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-zinc-500 text-xs">
                        {exp.conversion != null
                          ? (exp.conversion * 100).toFixed(1) + '%' : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-zinc-500 text-xs">
                        {exp.selectivity != null
                          ? (exp.selectivity * 100).toFixed(1) + '%' : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-zinc-500 text-xs">
                        {exp.mw_distribution?.toFixed(2) ?? '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-zinc-500 text-xs">
                        {exp.activity?.toFixed(3) ?? '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {exp.composite_score != null ? (
                          <span className={`font-mono font-bold text-sm ${
                            exp.composite_score >= target   ? 'text-emerald-600' :
                            exp.composite_score >= 0.5      ? 'text-amber-600'   :
                                                              'text-red-500'
                          }`}>{exp.composite_score.toFixed(4)}</span>
                        ) : (
                          <span className="font-mono text-zinc-300">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <StatusBadge status={exp.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      {/* 空状态 */}
      {rounds.length === 0 && !doeStreaming && doeStages.length === 0 && (
        <div className="text-center py-20 text-zinc-400 bg-white
          border border-zinc-200 rounded-xl shadow-sm">
          <Play className="w-10 h-10 mx-auto mb-3 opacity-20" />
          <p className="text-sm">点击「生成第 1 轮 DOE」开始实验设计</p>
        </div>
      )}

      {/* 文献查看器 */}
      <LiteratureViewer
        refs={litViewRound?.literature_refs ?? []}
        open={!!litViewRound}
        onClose={() => setLitViewRound(null)}
      />
    </div>
  );
}