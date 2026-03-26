// MoleculeDrawer.jsx
import React, { useState, useRef, useCallback } from 'react';
import {
  X, Check, Pencil, FlaskConical, Loader2,
  RefreshCw, AlertCircle, Info,
} from 'lucide-react';

const PUBCHEM = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';
const API     = import.meta.env.VITE_API_URL || '';

async function molfileToSmiles(molfile) {
  const res = await fetch(`${API}/api/normalize-molfile`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ molfile }),
    signal:  AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`规范化失败 ${res.status}`);
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || '规范化失败');
  return data.smiles;
}

function normalizeSmiles(raw) {
  if (!raw) return raw;
  const clean = raw.split(' |')[0].trim();
  return clean
    .replace(/\[\*:(\d+)\]/g, (_, n) => `[R${n}]`)
    .replace(/\[(\d+)\*\]/g,  (_, n) => `[R${n}]`);
}

async function fetchFormulaFromSmiles(smiles) {
  const encoded = encodeURIComponent(smiles);
  const res = await fetch(
    `${PUBCHEM}/compound/smiles/${encoded}/property/` +
    `MolecularFormula,IUPACName,MolecularWeight/JSON`,
    { signal: AbortSignal.timeout(10000) }
  );
  if (!res.ok) throw new Error(`PubChem ${res.status}`);
  const data = await res.json();
  return data?.PropertyTable?.Properties?.[0] ?? null;
}

function StepGuide() {
  return (
    <div className="space-y-3">
      {[
        '先画完整骨架（苯环用 6 个 C 原子画满）',
        '右键某个碳原子 → Edit → 输入 R1、R2 标记取代位点',
        '点击「识别分子式」，系统调用 PubChem 解析',
        '确认结果后点击「使用此结构」自动填入',
      ].map((text, i) => (
        <div key={i} className="flex gap-2.5 items-start">
          <span className="w-5 h-5 bg-red-100 text-red-700 rounded-full
            text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
            {i + 1}
          </span>
          <p className="text-xs text-zinc-600 leading-relaxed">{text}</p>
        </div>
      ))}
      <div className="flex gap-2 p-2 bg-amber-50 border border-amber-200
        rounded-lg mt-1">
        <span className="text-amber-500 text-xs shrink-0">⚠️</span>
        <p className="text-xs text-amber-700 leading-relaxed">
          R1/R2 请标注在已有碳原子上，不要作为独立顶点插入环中
        </p>
      </div>
    </div>
  );
}

function PreviewCard({ preview }) {
  return (
    <div className="p-3 bg-white border border-emerald-200 rounded-xl
      space-y-2.5 shadow-sm">
      <p className="text-[10px] font-bold text-emerald-500 uppercase tracking-widest">
        识别结果
      </p>
      <div>
        <p className="text-[10px] text-zinc-400 mb-0.5 uppercase tracking-wide">分子式</p>
        <p className="font-mono text-sm font-bold text-zinc-900 break-all leading-snug">
          {preview.formula}
        </p>
      </div>
      {preview.name && (
        <div>
          <p className="text-[10px] text-zinc-400 mb-0.5 uppercase tracking-wide">
            IUPAC 名称
          </p>
          <p className="text-xs text-zinc-600 leading-relaxed">{preview.name}</p>
        </div>
      )}
      {preview.mw && (
        <div>
          <p className="text-[10px] text-zinc-400 mb-0.5 uppercase tracking-wide">分子量</p>
          <p className="text-xs font-mono text-zinc-700">{preview.mw} g/mol</p>
        </div>
      )}
      <div>
        <p className="text-[10px] text-zinc-400 mb-0.5 uppercase tracking-wide">SMILES</p>
        <p className="text-[10px] font-mono text-zinc-400 break-all leading-relaxed
          bg-zinc-50 border border-zinc-100 rounded-lg px-2 py-1.5">
          {preview.smiles}
        </p>
      </div>
    </div>
  );
}

export default function MoleculeDrawer({ open, onClose, onConfirm, initialSmiles }) {
  const iframeRef               = useRef(null);
  const [iframeReady, setReady] = useState(false);
  const [fetching,  setFetch]   = useState(false);
  const [preview,   setPreview] = useState(null);
  const [error,     setError]   = useState('');
  const [fallback,  setFallback] = useState(false);

  const getKetcher = () => iframeRef.current?.contentWindow?.ketcher ?? null;

  // ── iframe 加载完成：就绪 + 若有初始值则自动绘制 ──
  const handleIframeLoad = useCallback(() => {
    setReady(true);
    if (!initialSmiles?.trim()) return;

    // Ketcher JS 初始化比 iframe onLoad 略晚，需轮询等待
    const tryLoad = (retries = 10) => {
      const k = getKetcher();
      if (k) {
        try { k.setMolecule(initialSmiles); } catch { /**/ }
      } else if (retries > 0) {
        setTimeout(() => tryLoad(retries - 1), 300);
      }
    };
    setTimeout(() => tryLoad(), 500);
  }, [initialSmiles]);

  const handleRecognize = useCallback(async () => {
    const k = getKetcher();
    if (!k) { setError('编辑器尚未就绪，请稍等'); return; }
    setFetch(true); setError(''); setPreview(null); setFallback(false);

    try {
      let smiles;
      try {
        const molfile = await k.getMolfile();
        const isEmpty = !molfile?.trim() ||
                        molfile.trim() === '\n$$$$' ||
                        molfile.trim() === '$$$$';
        if (isEmpty) { setError('画布为空，请先绘制结构'); return; }
        smiles = await molfileToSmiles(molfile);
      } catch (rdkitErr) {
        console.warn('RDKit 规范化失败，降级使用前端清洗：', rdkitErr.message);
        const raw = await k.getSmiles();
        if (!raw?.trim()) { setError('画布为空，请先绘制结构'); return; }
        smiles = normalizeSmiles(raw);
      }

      if (!smiles?.trim()) { setError('无法获取有效 SMILES'); return; }

      try {
        const props = await fetchFormulaFromSmiles(smiles);
        if (props) {
          setPreview({
            smiles,
            formula: props.MolecularFormula ?? smiles,
            name:    props.IUPACName         ?? '',
            mw:      props.MolecularWeight   ?? '',
          });
        } else {
          throw new Error('未查到');
        }
      } catch {
        setPreview({ smiles, formula: smiles, name: '', mw: '' });
        setFallback(true);
      }

    } catch (e) {
      setError(`获取结构失败：${e.message}`);
    } finally {
      setFetch(false);
    }
  }, []);

  const handleReset = useCallback(() => {
    setPreview(null); setError(''); setFallback(false);
    try { getKetcher()?.setMolecule(''); } catch { /**/ }
  }, []);

  const handleConfirm = useCallback(() => {
    if (!preview) return;
    onConfirm?.(preview.formula, preview.smiles, preview.name);
    onClose?.();
  }, [preview, onConfirm, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3
      bg-zinc-900/60 backdrop-blur-sm">
      <div className="bg-white border border-zinc-200 rounded-2xl w-full
        flex flex-col shadow-2xl overflow-hidden"
        style={{ maxWidth: 980, height: '88vh' }}>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5
          border-b border-zinc-100 bg-gradient-to-r from-zinc-50 to-red-50/40
          shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-red-100 rounded-xl flex items-center justify-center">
              <Pencil className="w-4 h-4 text-red-600" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">绘制催化剂分子结构</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Ketcher 结构编辑器 · 支持茂金属、配合物、有机金属化合物
                {initialSmiles?.trim() && (
                  <span className="ml-1.5 text-emerald-500 font-medium">
                    · 已加载现有结构
                  </span>
                )}
              </p>
            </div>
          </div>
          <button onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg
              text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-1 min-h-0">

          {/* iframe */}
          <div className="flex-1 relative bg-white">
            {!iframeReady && (
              <div className="absolute inset-0 flex flex-col items-center
                justify-center bg-white z-10 gap-4">
                <FlaskConical className="w-12 h-12 text-red-200 animate-pulse" />
                <p className="text-sm text-zinc-400">正在加载分子编辑器…</p>
              </div>
            )}
            <iframe
              ref={iframeRef}
              src="/ketcher-standalone/index.html"
              className="w-full h-full border-0"
              onLoad={handleIframeLoad}
              title="Ketcher 分子编辑器"
            />
          </div>

          {/* Right panel */}
          <div className="w-64 shrink-0 border-l border-zinc-200 flex flex-col bg-zinc-50">

            <div className="p-4 border-b border-zinc-200">
              <p className="text-[10px] font-bold text-zinc-400 uppercase
                tracking-widest mb-3">操作步骤</p>
              <StepGuide />
            </div>

            <div className="p-4 flex-1 space-y-3 overflow-y-auto">
              <button
                onClick={handleRecognize}
                disabled={fetching || !iframeReady}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5
                  bg-red-600 hover:bg-red-500 disabled:bg-zinc-200
                  disabled:text-zinc-400 text-white rounded-xl text-sm
                  font-medium transition-colors shadow-sm"
              >
                {fetching
                  ? <Loader2      className="w-4 h-4 animate-spin" />
                  : <FlaskConical className="w-4 h-4" />}
                {fetching ? '查询中…' : '识别分子式'}
              </button>

              {error && (
                <div className="flex items-start gap-2 p-2.5 bg-red-50
                  border border-red-200 rounded-xl">
                  <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
                  <p className="text-xs text-red-600 leading-relaxed">{error}</p>
                </div>
              )}

              {fallback && preview && (
                <div className="flex items-start gap-2 p-2.5 bg-amber-50
                  border border-amber-200 rounded-xl">
                  <Info className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-700 leading-relaxed">
                    PubChem 未找到匹配，已使用 SMILES 作为输入，AI 仍可解析
                  </p>
                </div>
              )}

              {preview && <PreviewCard preview={preview} />}
            </div>

            <div className="p-4 border-t border-zinc-200 space-y-2 shrink-0">
              {preview && (
                <button onClick={handleReset}
                  className="w-full flex items-center justify-center gap-1.5 py-2
                    border border-zinc-300 text-zinc-600 hover:border-zinc-400
                    hover:text-zinc-800 rounded-xl text-sm transition-colors bg-white">
                  <RefreshCw className="w-3.5 h-3.5" /> 重新绘制
                </button>
              )}
              <button
                onClick={handleConfirm}
                disabled={!preview}
                className="w-full flex items-center justify-center gap-1.5 py-2.5
                  bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-200
                  disabled:text-zinc-400 text-white rounded-xl text-sm
                  font-semibold transition-colors shadow-sm"
              >
                <Check className="w-4 h-4" />
                {preview ? `使用  ${preview.formula}` : '请先识别分子式'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}