cp# 催化剂 AI 智能筛选平台 v2.0

烯烃聚合催化剂从 **虚拟筛选 → AI 合成设计 → 自主 DOE → 在线检测评分 → 模型自进化** 的全闭环智能平台。

## 核心升级（v1 → v2）

| 模块 | v1 | v2 |
|------|----|----|
| 虚拟筛选 | ❌ | ✅ RDKit 枚举 + GNN 预测，10000 分子秒级排名 |
| 文献检索 | CrossRef + Semantic Scholar | + arXiv / OpenAlex / EuropePMC / Unpaywall / DuckDuckGo 全网爬虫 |
| AI 推理 | Ollama 本地模型 | + DeepSeek-R1 API / Ollama 双模式，自动切换 |
| DOE 设计 | 用户手动设定边界 | AI 自主从文献提取经验，自动划定参数空间 |
| 分子特征 | SMILES 字符串 | Uni-Mol 3D 构象特征 + Morgan 指纹 |
| 模型预测 | 无 | Chemprop (CPU-GNN) / 随机森林 双模式 |
| 自进化 | ❌ | ✅ 真实实验数据驱动 Fine-tune 闭环 |
| 硬件要求 | CPU/GPU | 纯 CPU 可运行 |

## 快速启动

### 1. 克隆与安装

```bash
git clone <repo>
cd catalyst-platform-v2

# 创建虚拟环境
python -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate

# 安装依赖（CPU 纯净环境）
pip install -r requirements.txt