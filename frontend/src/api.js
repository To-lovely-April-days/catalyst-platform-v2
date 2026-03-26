/**
 * API 调用封装 v2.0
 */
const BASE = '/api';

async function req(url, opts = {}) {
  const r = await fetch(`${BASE}${url}`, {
    headers: { 'Content-Type': 'application/json', ...opts.headers },
    ...opts,
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({ detail: r.statusText }));
    throw new Error(e.detail || 'API 请求失败');
  }
  return r.json();
}

// ── 健康检查 ─────────────────────────────────
export const checkHealth = () => req('/health');

// ── 催化剂合成 ───────────────────────────────
export const analyzeSynthesis    = (formula) =>
  req('/synthesis/analyze', {
    method: 'POST',
    body:   JSON.stringify({ catalyst_formula: formula }),
  });
export const getSynthesisHistory = () => req('/synthesis/history');
export const getSynthesisTask    = (id) => req(`/synthesis/${id}`);
export const searchLiterature    = (formula) =>
  req(`/synthesis/literature/${encodeURIComponent(formula)}`);

export function streamSynthesisSSE(taskId, onToken, onDone) {
  const es = new EventSource(`${BASE}/synthesis/analyze/${taskId}/stream`);
  es.onmessage = (e) => {
    const d = JSON.parse(e.data);
    if (d.done) { onDone?.(d); es.close(); }
    else onToken?.(d.token);
  };
  es.onerror = () => es.close();
  return es;
}

// ── 催化剂筛选 ───────────────────────────────
export const createScreeningProject = (data) =>
  req('/screening/create', { method: 'POST', body: JSON.stringify(data) });
export const listProjects            = () => req('/screening/projects');
export const getProject              = (id) => req(`/screening/${id}`);
export const getProjectRounds        = (id) => req(`/screening/${id}/rounds`);
export const analyzeResults          = (id) =>
  req(`/screening/${id}/analyze-results`, { method: 'POST' });

export function streamAnalysis(projectId, onToken, onDone) {
  const es = new EventSource(
    `${BASE}/screening/${projectId}/analyze-results/stream`
  );
  es.onmessage = (e) => {
    const d = JSON.parse(e.data);
    if (d.done) { onDone?.(d); es.close(); }
    else onToken?.(d.token);
  };
  es.onerror = () => es.close();
  return es;
}

// ── 检测数据 ──────────────────────────────────
export const submitDetection = (experimentId, detectionData) =>
  req('/detection/submit', {
    method: 'POST',
    body:   JSON.stringify({
      experiment_id:  experimentId,
      detection_data: detectionData,
    }),
  });
export const submitDetectionBatch = (data) =>
  req('/detection/submit-batch', { method: 'POST', body: JSON.stringify(data) });

// ── 实验 ──────────────────────────────────────
export const listExperiments = (params = {}) =>
  req(`/experiments/?${new URLSearchParams(params)}`);
export const getExperiment     = (id) => req(`/experiments/${id}`);
export const getProjectSummary = (id) => req(`/experiments/project/${id}/summary`);
export const markRunning       = (id) =>
  req(`/experiments/${id}/mark-running`, { method: 'POST' });

// ── VHTS ──────────────────────────────────────
export const listVHTSJobs      = () => req('/vhts/jobs');
export const getVHTSJob        = (id) => req(`/vhts/jobs/${id}`);
export const getVHTSCandidates = (jobId, limit = 50) =>
  req(`/vhts/jobs/${jobId}/candidates?limit=${limit}`);
export const selectCandidate   = (jobId, candidateId) =>
  req(`/vhts/jobs/${jobId}/candidates/${candidateId}/select`, { method: 'POST' });

// ── 微调 ──────────────────────────────────────
export const trainModel   = (data) =>
  req('/finetune/train', { method: 'POST', body: JSON.stringify(data) });
export const listMLModels = () => req('/finetune/models');