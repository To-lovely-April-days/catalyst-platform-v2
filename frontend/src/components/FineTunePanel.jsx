import React, { useState, useEffect } from 'react';
import {
  Wrench, Play, Loader2, CheckCircle, AlertCircle,
  TrendingUp, Database, RefreshCw,
} from 'lucide-react';
import { trainModel, listMLModels, listProjects } from '../api';

export default function FineTunePanel() {
  const [projects,  setProjects]  = useState([]);
  const [models,    setModels]    = useState([]);
  const [projectId, setProjectId] = useState('');
  const [modelType, setModelType] = useState('rf');
  const [target,    setTarget]    = useState('composite_score');
  const [loading,   setLoading]   = useState(false);
  const [result,    setResult]    = useState(null);
  const [error,     setError]     = useState('');

  useEffect(() => {
    listProjects().then(setProjects).catch(console.error);
    listMLModels().then(setModels).catch(console.error);
  }, []);

  const handleTrain = async () => {
    if (!projectId) { setError('请选择项目'); return; }
    setLoading(true); setError(''); setResult(null);
    try {
      const r = await trainModel({
        project_id:    parseInt(projectId),
        model_type:    modelType,
        target_metric: target,
      });
      setResult(r);
      listMLModels().then(setModels).catch(console.error);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  return (
    <div className="space-y-5">
      {/* 配置面板 */}
      <div className="bg-white border border-zinc-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-start gap-3 mb-6">
          <div className="w-9 h-9 bg-red-600 rounded-xl flex items-center
            justify-center shrink-0">
            <Wrench className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">模型闭环微调</h2>
            <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
              使用真实实验数据重训练 GNN / 随机森林预测模型，修正预测偏差，越用越准
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
          <div>
            <label className="block text-xs font-medium text-zinc-600 mb-1">
              选择筛选项目
            </label>
            <select value={projectId} onChange={e => setProjectId(e.target.value)}
              className="w-full border border-zinc-300 rounded-lg px-3 py-2
                text-sm text-zinc-800 focus:outline-none focus:border-red-400">
              <option value="">-- 请选择项目 --</option>
              {projects.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.catalyst_formula})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-600 mb-1">
              模型类型
            </label>
            <select value={modelType} onChange={e => setModelType(e.target.value)}
              className="w-full border border-zinc-300 rounded-lg px-3 py-2
                text-sm text-zinc-800 focus:outline-none focus:border-red-400">
              <option value="rf">随机森林 / GBM（快速，纯 CPU）</option>
              <option value="gnn">图神经网络（慢，需 PyTorch CPU）</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-600 mb-1">
              优化目标
            </label>
            <select value={target} onChange={e => setTarget(e.target.value)}
              className="w-full border border-zinc-300 rounded-lg px-3 py-2
                text-sm text-zinc-800 focus:outline-none focus:border-red-400">
              <option value="composite_score">综合评分</option>
              <option value="activity">催化活性</option>
              <option value="conversion">转化率</option>
            </select>
          </div>
        </div>

        <button onClick={handleTrain} disabled={loading || !projectId}
          className="flex items-center gap-1.5 px-4 py-2 bg-red-600
            hover:bg-red-500 disabled:bg-zinc-200 disabled:text-zinc-400
            text-white rounded-lg text-sm font-medium transition-colors shadow-sm">
          {loading
            ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
            : <Play    className="w-3.5 h-3.5" />}
          开始微调
        </button>

        {error && (
          <div className="mt-3 flex items-start gap-2 px-3 py-2.5
            bg-red-50 border border-red-200 rounded-lg">
            <AlertCircle className="w-3.5 h-3.5 text-red-500 mt-0.5 shrink-0" />
            <p className="text-xs text-red-600">{error}</p>
          </div>
        )}

        {result && (
          <div className="mt-4 p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
            <div className="flex items-center gap-2 mb-3">
              <CheckCircle className="w-4 h-4 text-emerald-500" />
              <span className="text-sm font-semibold text-emerald-700">微调完成</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: '训练样本', value: result.training_samples },
                { label: '模型类型', value: result.model_type },
                { label: 'R²',       value: result.val_r2?.toFixed(4)  ?? '—' },
                { label: 'MAE',      value: result.val_mae?.toFixed(4) ?? '—' },
              ].map(({ label, value }) => (
                <div key={label}
                  className="bg-white border border-emerald-200 rounded-lg p-2.5">
                  <p className="text-[10px] text-zinc-400 mb-1 uppercase tracking-wide">
                    {label}
                  </p>
                  <p className="font-bold text-zinc-800 font-mono text-sm">{value}</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-zinc-500 mt-3 font-mono">
              模型路径：{result.model_path || '—'}
            </p>
          </div>
        )}
      </div>

      {/* 模型历史 */}
      {models.length > 0 && (
        <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-zinc-500" />
              <h3 className="text-sm font-semibold text-zinc-700">模型版本历史</h3>
              <span className="text-xs text-zinc-400 font-mono bg-zinc-100
                px-2 py-0.5 rounded-full">{models.length} 个版本</span>
            </div>
            <button
              onClick={() => listMLModels().then(setModels).catch(console.error)}
              className="flex items-center gap-1 text-xs text-zinc-400
                hover:text-zinc-700 transition-colors">
              <RefreshCw className="w-3 h-3" /> 刷新
            </button>
          </div>
          <div className="space-y-2">
            {models.map(m => (
              <div key={m.id}
                className={`flex items-center gap-3 px-4 py-3 rounded-xl border
                  text-sm transition-all ${
                  m.is_active
                    ? 'bg-emerald-50 border-emerald-200'
                    : 'bg-zinc-50 border-zinc-200'
                }`}>
                <TrendingUp className={`w-4 h-4 shrink-0 ${
                  m.is_active ? 'text-emerald-500' : 'text-zinc-400'
                }`} />
                <div className="flex-1 min-w-0">
                  <span className="font-mono text-xs text-zinc-700">
                    {m.model_type} · {m.version}
                  </span>
                  {m.is_active && (
                    <span className="ml-2 text-[10px] bg-emerald-100 text-emerald-700
                      border border-emerald-300 px-1.5 py-0.5 rounded-full font-semibold">
                      当前激活
                    </span>
                  )}
                </div>
                <div className="text-xs text-zinc-500 font-mono shrink-0">
                  样本 {m.training_samples}
                  {m.val_r2  != null && ` · R² ${m.val_r2.toFixed(3)}`}
                  {m.val_mae != null && ` · MAE ${m.val_mae.toFixed(3)}`}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 使用说明 */}
      <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-sm">
        <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-3">
          微调工作流说明
        </h3>
        <div className="space-y-2 text-xs text-zinc-600 leading-relaxed">
          <div className="flex gap-2.5">
            <span className="w-5 h-5 bg-red-100 text-red-700 rounded-full text-[10px]
              font-bold flex items-center justify-center shrink-0 mt-0.5">1</span>
            <p>完成至少 {20} 个实验并提交检测数据后，系统积累足够训练样本</p>
          </div>
          <div className="flex gap-2.5">
            <span className="w-5 h-5 bg-red-100 text-red-700 rounded-full text-[10px]
              font-bold flex items-center justify-center shrink-0 mt-0.5">2</span>
            <p>选择对应项目，点击「开始微调」，系统自动提取实验参数 + 真实评分作为训练集</p>
          </div>
          <div className="flex gap-2.5">
            <span className="w-5 h-5 bg-red-100 text-red-700 rounded-full text-[10px]
              font-bold flex items-center justify-center shrink-0 mt-0.5">3</span>
            <p>训练完成后，VHTS 虚拟筛选将自动使用新模型，预测精度逐轮提升</p>
          </div>
        </div>
      </div>
    </div>
  );
}