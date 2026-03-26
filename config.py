"""
全局配置 — 从环境变量加载，支持 .env 文件
"""
import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

# ── Ollama ───────────────────────────────────────────────────
OLLAMA_BASE_URL   = os.getenv("OLLAMA_BASE_URL",  "http://localhost:11434")
OLLAMA_MODEL      = os.getenv("OLLAMA_MODEL",      "qwen2.5:7b")

# ── DeepSeek API ─────────────────────────────────────────────
DEEPSEEK_API_KEY  = os.getenv("DEEPSEEK_API_KEY",  "sk-c9574fe410414f20a0095fe93e0a3e55")
DEEPSEEK_BASE_URL = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com")
DEEPSEEK_MODEL    = os.getenv("DEEPSEEK_MODEL",    "deepseek-reasoner")

# 自动选择推理引擎：有 DeepSeek Key 时优先使用
USE_DEEPSEEK      = bool(DEEPSEEK_API_KEY)

# ── 数据库 ───────────────────────────────────────────────────
DATABASE_URL      = os.getenv("DATABASE_URL",
                               "sqlite:///./catalyst_platform_v2.db")

# ── 基础文献 API ─────────────────────────────────────────────
PUBCHEM_BASE_URL         = "https://pubchem.ncbi.nlm.nih.gov/rest/pug"
CROSSREF_BASE_URL        = "https://api.crossref.org/works"
SEMANTIC_SCHOLAR_URL     = "https://api.semanticscholar.org/graph/v1/paper/search"
SEMANTIC_SCHOLAR_API_KEY = os.getenv("SEMANTIC_SCHOLAR_API_KEY", "")

OPENALEX_BASE_URL        = "https://api.openalex.org/works"
OPENALEX_EMAIL           = os.getenv("OPENALEX_EMAIL", "")

EUROPEPMC_BASE_URL       = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
ARXIV_BASE_URL           = "http://export.arxiv.org/api/query"
UNPAYWALL_BASE_URL       = "https://api.unpaywall.org/v2"
UNPAYWALL_EMAIL          = os.getenv("UNPAYWALL_EMAIL", "")

# ── v3 新增：PubMed / ChemRxiv / CORE / Zenodo ───────────────
PUBMED_API_KEY           = os.getenv("PUBMED_API_KEY", "")
CHEMRXIV_API_URL         = "https://chemrxiv.org/engage/chemrxiv/public-api/v1"
CORE_API_KEY             = os.getenv("CORE_API_KEY", "")
ZENODO_API_TOKEN         = os.getenv("ZENODO_API_TOKEN", "")

# ── v3.1 新增：出版商专属 API ────────────────────────────────
# ACS / RSC / Wiley：通过 CrossRef ISSN 过滤（无需 Key）
# Elsevier ScienceDirect API（免费注册）：
#   申请地址 https://dev.elsevier.com/
ELSEVIER_API_KEY         = os.getenv("ELSEVIER_API_KEY", "ca970814d2b88ac514b9121a0d39c497")
ELSEVIER_BASE_URL        = "https://api.elsevier.com"

# ── 爬虫配置 ─────────────────────────────────────────────────
CRAWLER_DELAY          = float(os.getenv("CRAWLER_DELAY", "2.0"))
ENABLE_WEB_SEARCH      = os.getenv("ENABLE_WEB_SEARCH", "true").lower() == "true"
ENABLE_GOOGLE_SCHOLAR  = os.getenv("ENABLE_GOOGLE_SCHOLAR", "false").lower() == "true"

# ── 文献质量筛选参数 ─────────────────────────────────────────
# 最终给 AI 的文献数量上限
LIT_MAX_FOR_AI         = int(os.getenv("LIT_MAX_FOR_AI",         "12"))
# 每个数据源最多返回的原始结果数
LIT_MAX_PER_SOURCE     = int(os.getenv("LIT_MAX_PER_SOURCE",     "8"))
# 质量过滤最低分（0~1），低于此分数的文献不给 AI
LIT_QUALITY_MIN_SCORE  = float(os.getenv("LIT_QUALITY_MIN_SCORE","0.20"))

# ── ML 模型 ──────────────────────────────────────────────────
ML_MODEL_DIR          = Path(os.getenv("ML_MODEL_DIR", "./ml_models/saved"))
ML_MODEL_DIR.mkdir(parents=True, exist_ok=True)

VHTS_MAX_MOLECULES    = int(os.getenv("VHTS_MAX_MOLECULES",   "10000"))
MIN_TRAINING_SAMPLES  = int(os.getenv("MIN_TRAINING_SAMPLES", "20"))

# ── DOE 默认值 ───────────────────────────────────────────────
DOE_DEFAULT_METHOD    = "latin_hypercube"
DOE_DEFAULT_SAMPLES   = 16

# ── 评分权重默认 ─────────────────────────────────────────────
DEFAULT_SCORE_WEIGHTS = {
    "conversion":      0.30,
    "selectivity":     0.25,
    "mw_distribution": 0.20,
    "activity":        0.25,
}