import React, { useState } from 'react';
import {
  FlaskConical, Beaker, Activity, Cpu, Wrench, ChevronRight,
} from 'lucide-react';
import SynthesisModule     from './components/SynthesisModule';
import ScreeningModule     from './components/ScreeningModule';
import ExperimentDashboard from './components/ExperimentDashboard';
import DetectionPanel      from './components/DetectionPanel';
import VHTSModule          from './components/VHTSModule';
import FineTunePanel       from './components/FineTunePanel';

// --- 霍桐全谱化学 Logo 图标组件 ---
const HTLabLogoIcon = () => (
  <svg viewBox="0 0 100 100" className="w-7 h-7 shrink-0" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="red-spectrum" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%"   stopColor="#b91c1c" />
        <stop offset="50%"  stopColor="#dc2626" />
        <stop offset="100%" stopColor="#f43f5e" />
      </linearGradient>
    </defs>
    <g transform="translate(10, 10)">
      <polygon
        points="40,0 74.6,20 74.6,60 40,80 5.4,60 5.4,20"
        fill="none"
        stroke="url(#red-spectrum)"
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <line x1="5.4"  y1="20" x2="40" y2="40" stroke="url(#red-spectrum)" strokeWidth="3" opacity="0.6" />
      <line x1="74.6" y1="20" x2="40" y2="40" stroke="url(#red-spectrum)" strokeWidth="3" opacity="0.6" />
      <line x1="40"   y1="80" x2="40" y2="40" stroke="url(#red-spectrum)" strokeWidth="3" opacity="0.6" />
      <circle cx="40"  cy="40" r="8" fill="#dc2626" />
      <circle cx="5.4" cy="20" r="5" fill="#f43f5e" />
      <circle cx="74.6" cy="20" r="5" fill="#b91c1c" />
      <circle cx="40"  cy="80" r="5" fill="#ef4444" />
    </g>
  </svg>
);

const TABS = [
  { id: 'vhts',      label: '虚拟筛选', icon: Cpu,         desc: 'VHTS · 万分子秒级排名' },
  { id: 'synthesis', label: '合成路线', icon: FlaskConical, desc: 'AI 合成路线设计' },
  { id: 'screening', label: 'DOE 筛选', icon: Beaker,       desc: '自主 DOE · 贝叶斯优化' },
  { id: 'detection', label: '在线检测', icon: Activity,     desc: 'NMR/GPC 数据提交' },
  { id: 'finetune',  label: '模型进化', icon: Wrench,       desc: '闭环微调 · 自我改进' },
];

export default function App() {
  const [activeTab,       setActiveTab]       = useState('synthesis');
  const [selectedProject, setSelectedProject] = useState(null);

  const handleProjectSelect = (id) => {
    setSelectedProject(id);
    setActiveTab('screening');
  };

  const renderContent = () => {
    if (activeTab === 'screening' && selectedProject) {
      return (
        <ExperimentDashboard
          projectId={selectedProject}
          onBack={() => setSelectedProject(null)}
        />
      );
    }
    switch (activeTab) {
      case 'vhts':      return <VHTSModule />;
      case 'synthesis': return <SynthesisModule />;
      case 'screening': return <ScreeningModule onProjectSelect={handleProjectSelect} />;
      case 'detection': return <DetectionPanel />;
      case 'finetune':  return <FineTunePanel />;
      default:          return null;
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50">
      {/* ── Header ── */}
      <header className="bg-white border-b border-zinc-200 shadow-sm sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between h-14">

            {/* ── Logo & 名称 ── */}
            <div className="flex items-center gap-2.5">
              <HTLabLogoIcon />
              <div className="flex items-center gap-2">
                <div className="flex flex-col leading-tight">
                  <span className="text-sm font-bold tracking-tight text-zinc-900">
                    霍桐全谱化学
                  </span>
                  <span className="hidden sm:block text-xs text-zinc-500">
                    烯烃聚合催化剂筛选平台
                  </span>
                </div>
                <span className="text-xs text-red-500 font-mono bg-red-50
                  border border-red-200 px-1.5 py-0.5 rounded-full">
                  v2.0
                </span>
              </div>
            </div>

            {/* ── Tab Bar ── */}
            <nav className="flex items-center gap-0.5">
              {TABS.map(tab => {
                const Icon     = tab.icon;
                const isActive = activeTab === tab.id &&
                  !(activeTab === 'screening' && selectedProject);
                return (
                  <button
                    key={tab.id}
                    onClick={() => {
                      setActiveTab(tab.id);
                      if (tab.id !== 'screening') setSelectedProject(null);
                    }}
                    title={tab.desc}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-lg
                      text-xs font-medium transition-all ${
                      isActive
                        ? 'bg-red-600 text-white shadow-sm'
                        : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </header>

      {/* ── Breadcrumb（仅筛选看板时显示）── */}
      {activeTab === 'screening' && selectedProject && (
        <div className="bg-white border-b border-zinc-100">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2
            flex items-center gap-1.5 text-xs text-zinc-500">
            <button
              onClick={() => setSelectedProject(null)}
              className="hover:text-red-600 transition-colors"
            >
              DOE 筛选
            </button>
            <ChevronRight className="w-3 h-3" />
            <span className="text-zinc-700 font-medium">实验看板</span>
          </div>
        </div>
      )}

      {/* ── Main Content ── */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {renderContent()}
      </main>
    </div>
  );
}