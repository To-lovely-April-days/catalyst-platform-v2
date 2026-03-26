import React from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ScatterChart, Scatter,
  RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar,
  BarChart, Bar, Legend,
} from 'recharts';

const TOOLTIP_STYLE = {
  contentStyle: {
    backgroundColor: '#ffffff',
    border:          '1px solid #e4e4e7',
    borderRadius:    8,
    color:           '#18181b',
    fontSize:        11,
    fontFamily:      'monospace',
    boxShadow:       '0 4px 6px -1px rgba(0,0,0,0.1)',
  },
};

const AXIS_PROPS = {
  tick:      { fill: '#a1a1aa', fontSize: 10, fontFamily: 'monospace' },
  axisLine:  { stroke: '#e4e4e7' },
  tickLine:  false,
};

function ChartCard({ title, children }) {
  return (
    <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-sm">
      <p className="text-xs font-semibold text-zinc-500 uppercase
        tracking-wide mb-4">{title}</p>
      {children}
    </div>
  );
}

export function ScoreTrendChart({ scores = [] }) {
  const data = scores.map((s, i) => ({
    name:  `R${s.round ?? '?'}-${String(s.index ?? i + 1).padStart(2, '0')}`,
    score: s.score,
  }));
  return (
    <ChartCard title="综合评分趋势">
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
          <XAxis dataKey="name" {...AXIS_PROPS} />
          <YAxis domain={[0, 1]} {...AXIS_PROPS} />
          <Tooltip {...TOOLTIP_STYLE} />
          <Line
            type="monotone" dataKey="score"
            stroke="#dc2626" strokeWidth={2}
            dot={{ fill: '#dc2626', r: 3, strokeWidth: 0 }}
            activeDot={{ r: 5, fill: '#b91c1c' }}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function MetricsRadarChart({ metrics = {} }) {
  const data = [
    { metric: '转化率',   value: (metrics.conversion    || 0) * 100 },
    { metric: '选择性',   value: (metrics.selectivity   || 0) * 100 },
    { metric: 'PDI 评分', value: metrics.mw_distribution
        ? Math.min(100, (1 / Math.max(metrics.mw_distribution, 0.1)) * 100)
        : 0 },
    { metric: '催化活性', value: (metrics.activity || 0) * 100 },
  ];
  return (
    <ChartCard title="最优实验指标">
      <ResponsiveContainer width="100%" height={200}>
        <RadarChart data={data}>
          <PolarGrid stroke="#e4e4e7" />
          <PolarAngleAxis dataKey="metric"
            tick={{ fill: '#52525b', fontSize: 11 }} />
          <PolarRadiusAxis domain={[0, 100]}
            tick={{ fill: '#d4d4d8', fontSize: 9 }} />
          <Radar
            dataKey="value"
            stroke="#dc2626" fill="#dc2626" fillOpacity={0.15}
            strokeWidth={2}
          />
        </RadarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function RoundComparisonChart({ roundsSummary = [] }) {
  const data = roundsSummary.map(r => ({
    name: `Round ${r.round_number}`,
    最高分: r.best_score,
    平均分: r.avg_score,
  }));
  return (
    <ChartCard title="各轮次比较">
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} barGap={4}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
          <XAxis dataKey="name" {...AXIS_PROPS} />
          <YAxis domain={[0, 1]} {...AXIS_PROPS} />
          <Tooltip {...TOOLTIP_STYLE} />
          <Legend wrapperStyle={{ color: '#71717a', fontSize: 11 }} />
          <Bar dataKey="最高分" fill="#dc2626" radius={[3,3,0,0]} maxBarSize={32} />
          <Bar dataKey="平均分" fill="#e4e4e7" radius={[3,3,0,0]} maxBarSize={32} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function ParamScoreScatter({
  experiments = [],
  paramName   = 'temperature',
  label       = '温度 (°C)',
}) {
  const data = experiments
    .filter(e => e.composite_score != null && e[paramName] != null)
    .map(e => ({ x: e[paramName], score: e.composite_score }));
  return (
    <ChartCard title={`${label} vs 评分`}>
      <ResponsiveContainer width="100%" height={200}>
        <ScatterChart>
          <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
          <XAxis dataKey="x" name={label} {...AXIS_PROPS} />
          <YAxis dataKey="score" name="评分" domain={[0,1]} {...AXIS_PROPS} />
          <Tooltip {...TOOLTIP_STYLE} cursor={{ stroke: '#e4e4e7' }} />
          <Scatter data={data} fill="#dc2626" opacity={0.7} />
        </ScatterChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}