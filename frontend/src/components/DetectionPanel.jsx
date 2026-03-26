import React, { useState } from 'react';
import {
  Activity, Send, Loader2, FileText, CheckCircle, X,
} from 'lucide-react';
import { submitDetection, submitDetectionBatch } from '../api';

const SAMPLE = JSON.stringify({
  nmr: { monomer_conversion: 85.5, selectivity: 92.3 },
  gpc: { mn: 45000, mw: 52000, pdi: 1.156 },
  yield_g: 12.5,
  catalyst_amount_mmol: 0.05,
  reaction_time_h: 1.0,
}, null, 2);

const FIELDS_DOC = `{
  "conversion":  85.5,     // 直接转化率 (0–100)
  "selectivity": 92.3,     // 直接选择性 (0–100)
  "nmr": {
    "monomer_conversion":   85.5,   // NMR 单体转化率
    "residual_monomer_pct": 14.5    // 残余单体 %
  },
  "gpc": {
    "mn": 45000, "mw": 52000,       // 数均/重均分子量
    "pdi": 1.156                    // PDI（可由 mw/mn 计算）
  },
  "yield_g":              12.5,    // 产量 (g)
  "catalyst_amount_mmol": 0.05,    // 催化剂用量 (mmol)
  "reaction_time_h":      1.0      // 反应时间 (h)
}`;

export default function DetectionPanel() {
  const [mode,      setMode]      = useState('single');
  const [expId,     setExpId]     = useState('');
  const [jsonInput, setJsonInput] = useState('');
  const [loading,   setLoading]   = useState(false);
  const [result,    setResult]    = useState(null);
  const [error,     setError]     = useState('');

  const handleSubmit = async () => {
    if (!expId) { setError('请输入实验 ID'); return; }
    let data;
    try { data = JSON.parse(jsonInput); }
    catch { setError('JSON 格式无效，请检查'); return; }
    setLoading(true); setError(''); setResult(null);
    try { setResult(await submitDetection(parseInt(expId), data)); }
    catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  const handleBatch = async () => {
    let data;
    try {
      data = JSON.parse(jsonInput);
      if (!Array.isArray(data)) throw new Error('需要数组格式');
    } catch (e) { setError(`JSON 格式错误：${e.message}`); return; }
    setLoading(true); setError(''); setResult(null);
    try { setResult(await submitDetectionBatch(data)); }
    catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  return (
    <div className="space-y-4">
      {/* Input Panel */}
      <div className="bg-white border border-zinc-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-start gap-3 mb-5">
          <div className="w-9 h-9 bg-red-600 rounded-xl flex items-center
            justify-center shrink-0">
            <Activity className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">在线检测数据提交</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              提交 NMR / GPC 仪器 JSON，系统自动提取指标并计算综合评分
            </p>
          </div>
        </div>

        {/* Mode Toggle */}
        <div className="flex gap-1.5 mb-5">
          {['single', 'batch'].map(m => (
            <button key={m} onClick={() => setMode(m)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                mode === m
                  ? 'bg-red-600 text-white'
                  : 'border border-zinc-300 text-zinc-500 hover:text-zinc-800 hover:border-zinc-400'
              }`}>
              {m === 'single' ? '单条提交' : '批量提交'}
            </button>
          ))}
        </div>

        <div className="space-y-4">
          {mode === 'single' && (
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                实验 ID
              </label>
              <input
                type="number" value={expId}
                onChange={e => setExpId(e.target.value)}
                placeholder="整数实验 ID"
                className="w-48 border border-zinc-300 rounded-lg px-3 py-2
                  text-sm text-zinc-800 font-mono placeholder-zinc-400
                  focus:outline-none focus:ring-2 focus:ring-red-500/25
                  focus:border-red-400"
              />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-zinc-600">
                {mode === 'single' ? '检测 JSON 数据' : '批量 JSON（数组）'}
              </label>
              {mode === 'single' && (
                <button onClick={() => setJsonInput(SAMPLE)}
                  className="text-xs text-red-500 hover:text-red-700 transition-colors">
                  填入示例
                </button>
              )}
            </div>
            <textarea
              value={jsonInput}
              onChange={e => setJsonInput(e.target.value)}
              rows={10}
              placeholder={
                mode === 'single'
                  ? SAMPLE
                  : '[\n  {"experiment_id": 1, "detection_data": {…}},\n  …\n]'
              }
              className="w-full border border-zinc-300 rounded-lg px-3 py-2
                text-xs text-zinc-700 font-mono focus:outline-none
                focus:ring-2 focus:ring-red-500/25 focus:border-red-400
                resize-none transition-colors"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={mode === 'single' ? handleSubmit : handleBatch}
              disabled={loading}
              className="flex items-center gap-1.5 px-4 py-2 bg-red-600
                hover:bg-red-500 disabled:bg-zinc-200 disabled:text-zinc-400
                text-white rounded-lg text-sm font-medium transition-colors shadow-sm"
            >
              {loading
                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                : <Send    className="w-3.5 h-3.5" />}
              {mode === 'single' ? '提交' : '批量提交'}
            </button>
            {(jsonInput || result) && (
              <button
                onClick={() => { setJsonInput(''); setResult(null); setError(''); }}
                className="flex items-center gap-1 px-3 py-2 border border-zinc-300
                  text-zinc-500 hover:text-zinc-800 hover:border-zinc-400
                  rounded-lg text-sm transition-colors"
              >
                <X className="w-3.5 h-3.5" /> 清除
              </button>
            )}
          </div>

          {error && (
            <p className="text-xs text-red-500 bg-red-50 border border-red-200
              rounded-lg px-3 py-2">{error}</p>
          )}
        </div>
      </div>

      {/* Result */}
      {result && (
        <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-4 pb-3 border-b border-zinc-100">
            <CheckCircle className="w-4 h-4 text-emerald-500" />
            <h3 className="text-sm font-semibold text-zinc-700">提交成功</h3>
          </div>

          {/* 单条结果 */}
          {result.composite_score != null && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-4">
              {[
                { label: '综合得分', value: result.composite_score?.toFixed(4) },
                { label: '转化率',   value: result.conversion != null
                    ? (result.conversion * 100).toFixed(1) + '%' : '—' },
                { label: '选择性',   value: result.selectivity != null
                    ? (result.selectivity * 100).toFixed(1) + '%' : '—' },
                { label: 'PDI',      value: result.mw_distribution?.toFixed(3) ?? '—' },
                { label: '催化活性', value: result.activity?.toFixed(4) ?? '—' },
              ].map(({ label, value }) => (
                <div key={label}
                  className="bg-zinc-50 border border-zinc-200 rounded-xl p-3">
                  <p className="text-xs text-zinc-500 mb-1">{label}</p>
                  <p className="text-lg font-mono font-bold text-zinc-900">{value}</p>
                </div>
              ))}
            </div>
          )}

          {/* 批量结果 */}
          {result.results && (
            <div className="space-y-1.5">
              {result.results.map((r, i) => (
                <div key={i}
                  className="flex items-center gap-3 bg-zinc-50 border
                    border-zinc-200 rounded-lg px-3 py-2 text-xs font-mono">
                  <span className="text-zinc-500">#{r.experiment_id}</span>
                  {r.error
                    ? <span className="text-red-500">{r.error}</span>
                    : <span className="text-emerald-600 font-bold">
                        {r.composite_score?.toFixed(4)}
                      </span>
                  }
                  {r.metrics && (
                    <span className="text-zinc-400">
                      转化率:{((r.metrics.conversion ?? 0) * 100).toFixed(0)}%
                      &nbsp;PDI:{r.metrics.mw_distribution?.toFixed(2) ?? '—'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          <details className="mt-4">
            <summary className="text-xs text-zinc-400 cursor-pointer
              hover:text-zinc-600 transition-colors">原始响应数据</summary>
            <pre className="mt-2 text-xs text-zinc-500 font-mono bg-zinc-50
              border border-zinc-200 rounded-lg p-3 overflow-auto max-h-48">
              {JSON.stringify(result, null, 2)}
            </pre>
          </details>
        </div>
      )}

      {/* Field Reference */}
      <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-3">
          <FileText className="w-4 h-4 text-zinc-500" />
          <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wide">
            JSON 字段说明
          </h3>
        </div>
        <pre className="text-xs text-zinc-500 font-mono bg-zinc-50 border
          border-zinc-200 rounded-xl p-4 overflow-x-auto leading-relaxed">
          {FIELDS_DOC}
        </pre>
      </div>
    </div>
  );
}