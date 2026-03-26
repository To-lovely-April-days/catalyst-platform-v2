import React, { useState, useEffect, useCallback } from 'react';
import {
  Beaker, Plus, ChevronRight, Loader2, Target,
  Settings2, FlaskConical, X, Sparkles, Info,
} from 'lucide-react';
import { createScreeningProject, listProjects } from '../api';

export default function ScreeningModule({ onProjectSelect }) {
  const [projects,   setProjects]   = useState([]);
  const [showCreate, setShowCreate] = useState(false);
  const [loading,    setLoading]    = useState(false);
  const [error,      setError]      = useState('');

  const [form, setForm] = useState({
    name: '', catalyst_formula: '', monomer_formulas: 'C2H4',
    cocatalyst_formula: 'MAO', score_target: 0.8, num_experiments: 16,
    doe_method: 'latin_hypercube',
    w_conv: 0.30, w_sel: 0.25, w_mw: 0.20, w_act: 0.25,
    r_min: 0.001, r_max: 0.1,   r_step: 0.001,
    c_min: 0.01,  c_max: 1.0,   c_step: 0.01,
    t_min: 20,    t_max: 120,   t_step: 5,
    d_min: 5,     d_max: 240,   d_step: 5,
    ai_auto_constraints: true,
  });

  const up = (k, v) => setForm(p => ({ ...p, [k]: v }));

  const load = useCallback(async () => {
    try { setProjects(await listProjects()); } catch { /**/ }
  }, []);
  useEffect(() => { load(); }, [load]);

  const handleCreate = async () => {
    if (!form.name || !form.catalyst_formula) {
      setError('请填写项目名称和催化剂分子式'); return;
    }
    setLoading(true); setError('');
    try {
      await createScreeningProject({
        name:               form.name,
        catalyst_formula:   form.catalyst_formula,
        monomer_formulas:   form.monomer_formulas.split(',').map(s => s.trim()).filter(Boolean),
        cocatalyst_formula: form.cocatalyst_formula,
        score_target:       +form.score_target,
        num_experiments:    +form.num_experiments,
        doe_method:         form.doe_method,
        ai_auto_constraints: form.ai_auto_constraints,
        score_weights: {
          conversion:      +form.w_conv,
          selectivity:     +form.w_sel,
          mw_distribution: +form.w_mw,
          activity:        +form.w_act,
        },
        doe_constraints: {
          catalyst_ratio: { min: +form.r_min, max: +form.r_max, step: +form.r_step },
          concentration:  { min: +form.c_min, max: +form.c_max, step: +form.c_step },
          temperature:    { min: +form.t_min, max: +form.t_max, step: +form.t_step },
          reaction_time:  { min: +form.d_min, max: +form.d_max, step: +form.d_step },
        },
      });
      setShowCreate(false); load();
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  const F = ({ label, field, type = 'text', placeholder = '' }) => (
    <div>
      <label className="block text-xs font-medium text-zinc-600 mb-1">{label}</label>
      <input type={type} value={form[field]} placeholder={placeholder}
        onChange={e => up(field, e.target.value)}
        className="w-full bg-white border border-zinc-300 rounded-lg px-3 py-1.5
          text-sm text-zinc-800 font-mono placeholder-zinc-400 focus:outline-none
          focus:ring-2 focus:ring-red-500/30 focus:border-red-400 transition-all" />
    </div>
  );

  const statusCls = s => ({
    completed: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    running:   'text-red-700 bg-red-50 border-red-200',
    pending:   'text-zinc-500 bg-zinc-100 border-zinc-200',
  }[s] ?? 'text-zinc-500 bg-zinc-100 border-zinc-200');

  const statusLbl = s => ({
    completed: '已完成', running: '运行中', pending: '待开始',
  }[s] ?? s);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 bg-red-100 rounded-lg flex items-center justify-center">
            <Beaker className="w-4 h-4 text-red-600" />
          </div>
          <h2 className="text-sm font-semibold text-zinc-900">DOE 筛选项目</h2>
          <span className="text-xs text-zinc-400 font-mono bg-zinc-100
            px-2 py-0.5 rounded-full">
            {projects.length} 个
          </span>
        </div>
        <button onClick={() => setShowCreate(o => !o)}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600
            hover:bg-red-500 text-white rounded-lg text-sm font-medium
            transition-colors shadow-sm">
          {showCreate ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {showCreate ? '取消' : '新建项目'}
        </button>
      </div>

      {/* Create Form */}
      {showCreate && (
        <div className="bg-white border border-zinc-200 rounded-xl p-6 shadow-sm space-y-6">
          <div className="flex items-center gap-2 pb-4 border-b border-zinc-100">
            <Settings2 className="w-4 h-4 text-zinc-400" />
            <h3 className="text-sm font-semibold text-zinc-700">项目配置</h3>
          </div>

          {/* AI 自主约束开关 */}
          <div className={`flex items-start gap-3 p-4 rounded-xl border
            transition-colors ${
            form.ai_auto_constraints
              ? 'bg-red-50 border-red-200'
              : 'bg-zinc-50 border-zinc-200'
          }`}>
            <Sparkles className={`w-5 h-5 mt-0.5 shrink-0 ${
              form.ai_auto_constraints ? 'text-red-500' : 'text-zinc-400'
            }`} />
            <div className="flex-1">
              <div className="flex items-center justify-between">
                <p className={`text-sm font-semibold ${
                  form.ai_auto_constraints ? 'text-red-700' : 'text-zinc-700'
                }`}>AI 自主参数约束</p>
                <button
                  onClick={() => up('ai_auto_constraints', !form.ai_auto_constraints)}
                  className={`relative w-10 h-5 rounded-full transition-colors ${
                    form.ai_auto_constraints ? 'bg-red-500' : 'bg-zinc-300'
                  }`}>
                  <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full
                    shadow transition-transform ${
                    form.ai_auto_constraints ? 'translate-x-5' : 'translate-x-0.5'
                  }`} />
                </button>
              </div>
              <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
                开启后 AI 将自动从文献中提取典型操作条件，自动划定参数探索边界
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <F label="项目名称"          field="name"               placeholder="Cp2ZrCl2 乙烯聚合优化" />
            <F label="催化剂分子式"      field="catalyst_formula"   placeholder="Cp2ZrCl2" />
            <F label="单体（逗号分隔）"  field="monomer_formulas"   placeholder="C2H4" />
            <F label="助催化剂"          field="cocatalyst_formula" placeholder="MAO" />
          </div>

          {/* 评分设置 */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Target className="w-3.5 h-3.5 text-zinc-400" />
              <h4 className="text-sm font-semibold text-zinc-700">评分设置</h4>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <F label="目标评分"  field="score_target" type="number" />
              <F label="转化率权重" field="w_conv"       type="number" />
              <F label="选择性权重" field="w_sel"        type="number" />
              <F label="PDI 权重"  field="w_mw"         type="number" />
              <F label="活性权重"  field="w_act"        type="number" />
            </div>
          </div>

          {/* 手动约束（仅关闭 AI 时显示） */}
          {!form.ai_auto_constraints && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <FlaskConical className="w-3.5 h-3.5 text-zinc-400" />
                <h4 className="text-sm font-semibold text-zinc-700">手动 DOE 参数约束</h4>
                <span className="flex items-center gap-1 text-xs text-zinc-400">
                  <Info className="w-3 h-3" /> AI 约束已关闭
                </span>
              </div>
              {[
                { label: '催化剂配比 (mol比)', fields: ['r_min','r_max','r_step'] },
                { label: '浓度 (mol/L)',       fields: ['c_min','c_max','c_step'] },
                { label: '温度 (°C)',          fields: ['t_min','t_max','t_step'] },
                { label: '反应时间 (min)',      fields: ['d_min','d_max','d_step'] },
              ].map(row => (
                <div key={row.label} className="grid grid-cols-4 gap-3 mb-3 items-end">
                  <div className="text-xs text-zinc-500 font-medium pb-1">{row.label}</div>
                  {row.fields.map((f, fi) => (
                    <F key={f} label={['最小','最大','步长'][fi]} field={f} type="number" />
                  ))}
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">
                DOE 方法
              </label>
              <select value={form.doe_method}
                onChange={e => up('doe_method', e.target.value)}
                className="w-full bg-white border border-zinc-300 rounded-lg
                  px-3 py-1.5 text-sm text-zinc-800 focus:outline-none
                  focus:border-red-400">
                <option value="latin_hypercube">拉丁超立方采样</option>
                <option value="bayesian">贝叶斯优化（第2轮起）</option>
                <option value="full_factorial">全因子设计</option>
                <option value="box_behnken">Box-Behnken 设计</option>
              </select>
            </div>
            <F label="每轮实验数量" field="num_experiments" type="number" />
          </div>

          {error && (
            <p className="text-xs text-red-500 bg-red-50 border border-red-200
              rounded-lg px-3 py-2">{error}</p>
          )}

          <div className="flex gap-2 pt-1">
            <button onClick={handleCreate} disabled={loading}
              className="flex items-center gap-1.5 px-4 py-2 bg-red-600
                hover:bg-red-500 disabled:bg-zinc-200 disabled:text-zinc-400
                text-white rounded-lg text-sm font-medium transition-colors shadow-sm">
              {loading
                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                : <Plus    className="w-3.5 h-3.5" />}
              创建项目
            </button>
            <button onClick={() => setShowCreate(false)}
              className="px-4 py-2 border border-zinc-300 text-zinc-600
                hover:border-zinc-400 rounded-lg text-sm transition-colors">
              取消
            </button>
          </div>
        </div>
      )}

      {/* Project List */}
      <div className="space-y-2">
        {projects.length === 0 && !showCreate && (
          <div className="text-center py-20 text-zinc-400 bg-white
            border border-zinc-200 rounded-xl">
            <Beaker className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p className="text-sm">暂无项目，点击「新建项目」开始</p>
          </div>
        )}
        {projects.map(p => (
          <button key={p.id} onClick={() => onProjectSelect?.(p.id)}
            className="w-full bg-white border border-zinc-200
              hover:border-red-300 hover:shadow-md rounded-xl px-5 py-4
              text-left transition-all group shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                  <span className="text-sm font-semibold text-zinc-900
                    group-hover:text-red-700 transition-colors">{p.name}</span>
                  <span className={`px-2 py-0.5 rounded-full border text-xs
                    font-medium ${statusCls(p.status)}`}>
                    {statusLbl(p.status)}
                  </span>
                  {p.ai_suggested_constraints &&
                   Object.keys(p.ai_suggested_constraints).length > 0 && (
                    <span className="flex items-center gap-1 px-2 py-0.5
                      rounded-full border text-xs font-medium
                      bg-red-50 border-red-200 text-red-600">
                      <Sparkles className="w-3 h-3" /> AI 约束
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-zinc-400 font-mono">
                  <span>{p.catalyst_formula}</span>
                  <span>{p.monomer_formulas?.join(', ')}</span>
                  <span>目标 ≥ {p.score_target}</span>
                  <span>{new Date(p.created_at).toLocaleDateString('zh-CN')}</span>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-300
                group-hover:text-red-500 transition-colors shrink-0 ml-3" />
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}