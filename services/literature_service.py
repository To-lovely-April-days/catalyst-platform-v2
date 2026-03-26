"""
文献检索服务 v3.1
─────────────────────────────────────────────────────────────────
数据源（14 个平台并发爬取）：

  【顶级出版商专属，最高含金量】
  1.  ACS Publications   — JACS / Organometallics / ACS Catalysis  ★
  2.  RSC Publishing     — Dalton Trans / Chemical Science          ★
  3.  Wiley-VCH          — Angew. Chem. / ChemCatChem               ★
  4.  Elsevier           — J. Catalysis / J. Organometal. Chem.     ★

  【综合学术搜索引擎】
  5.  OpenAlex           — 250M+ 论文，完全免费
  6.  Semantic Scholar   — 高质量学术索引 + 引用数
  7.  CrossRef           — DOI 权威数据库（全领域兜底）
  8.  Europe PMC         — 生命科学 + 化学

  【预印本 / 开放获取】
  9.  PubMed (NCBI)     — 高质量生物医学/化学
  10. ChemRxiv           — 化学预印本专属
  11. arXiv              — 材料/化学预印本
  12. CORE               — 2.5 亿开放获取文献
  13. Zenodo             — CERN 开放知识库

  14. DuckDuckGo / Google Scholar（可选全网补充）
  +   Unpaywall（PDF 直链补充）
  +   PubChem（分子信息）

质量筛选流程（8 维评分）：
  原始 ~100 篇 → 去重 → 评分（来源 / 摘要 / DOI / PDF /
  年份 / 引用数 / 化学关键词 / 查询相关性）→ 过滤
  → Top-LIT_MAX_FOR_AI 给 AI
─────────────────────────────────────────────────────────────────
"""
import asyncio
import re
from typing import Optional

import httpx
from loguru import logger

try:
    from bs4 import BeautifulSoup
    HAS_BS4 = True
except ImportError:
    HAS_BS4 = False

from config import (
    PUBCHEM_BASE_URL, CROSSREF_BASE_URL,
    SEMANTIC_SCHOLAR_URL, SEMANTIC_SCHOLAR_API_KEY,
    ENABLE_WEB_SEARCH,
    LIT_MAX_FOR_AI, LIT_MAX_PER_SOURCE, LIT_QUALITY_MIN_SCORE,
    PUBMED_API_KEY, CORE_API_KEY, ZENODO_API_TOKEN,
    ELSEVIER_API_KEY,
)
# 原有爬虫
from crawlers.arxiv_crawler          import ArxivCrawler
from crawlers.openalex_crawler       import OpenAlexCrawler
from crawlers.europepmc_crawler      import EuropePMCCrawler
from crawlers.unpaywall_crawler      import UnpaywallCrawler
from crawlers.duckduckgo_crawler     import DuckDuckGoCrawler
from crawlers.google_scholar_crawler import GoogleScholarCrawler
# v3.0 新增
from crawlers.pubmed_crawler         import PubMedCrawler
from crawlers.chemrxiv_crawler       import ChemRxivCrawler
from crawlers.core_crawler           import CORECrawler
from crawlers.zenodo_crawler         import ZenodoCrawler
# v3.1 新增（顶级出版商）
from crawlers.acs_crawler            import ACSCrawler
from crawlers.rsc_crawler            import RSCCrawler
from crawlers.wiley_vch_crawler      import WileyVCHCrawler
from crawlers.elsevier_crawler       import ElsevierCrawler


def _strip_html(text: str) -> str:
    if not text or not isinstance(text, str):
        return ""
    if HAS_BS4:
        try:
            return BeautifulSoup(text, "html.parser").get_text()
        except Exception:
            pass
    return re.sub(r"<[^>]+>", "", text)


# ─────────────────────────────────────────────────────────────────
# 文献质量评分器 v3.1
# ─────────────────────────────────────────────────────────────────
class LiteratureQualityFilter:
    """
    8 维度文献质量评分（0~1），分数越高越有价值
    各维度权重合计 = 1.0
    """

    # ── 来源可信度（同行评审 >> 预印本 >> 网页）──────────────────
    SOURCE_RELIABILITY: dict[str, float] = {
        # ★ v3.1 顶级出版商（最高可信度）
        "ACS":              0.97,
        "RSC":              0.95,
        "Wiley-VCH":        0.94,
        "Elsevier":         0.93,
        # 综合学术引擎（已同行评审来源）
        "PubMed":           0.91,
        "Semantic Scholar": 0.87,
        "OpenAlex":         0.84,
        "CrossRef":         0.82,
        "Europe PMC":       0.81,
        # 开放获取 / 聚合器
        "CORE":             0.72,
        "ChemRxiv":         0.67,
        "Zenodo":           0.62,
        "arXiv":            0.61,
        # 网页
        "Google Scholar":   0.44,
        "DuckDuckGo":       0.36,
    }

    # ── 期刊层级加成（IF > 10 的顶刊）────────────────────────────
    # 通过期刊名关键词判断，给 bonus 加分
    PRESTIGE_JOURNALS: dict[str, float] = {
        # ACS
        "journal of the american chemical society": 0.08,
        "jacs":                                     0.08,
        "acs catalysis":                            0.07,
        "organometallics":                          0.07,
        "macromolecules":                           0.06,
        "acs macro letters":                        0.06,
        "inorganic chemistry":                      0.05,
        # RSC
        "chemical science":                         0.08,
        "dalton transactions":                      0.06,
        "catalysis science":                        0.06,
        "polymer chemistry":                        0.05,
        # Wiley
        "angewandte chemie":                        0.09,
        "angew. chem":                              0.09,
        "chemistry – a european journal":           0.06,
        "chemistry-a european journal":             0.06,
        "chemcatchem":                              0.06,
        # Elsevier
        "journal of catalysis":                     0.07,
        "coordination chemistry reviews":           0.07,
        "journal of organometallic chemistry":      0.06,
        "applied catalysis":                        0.05,
        # Nature/Science 系
        "nature catalysis":                         0.10,
        "nature chemistry":                         0.10,
        "nature communications":                    0.08,
        "science":                                  0.09,
        "chemical reviews":                         0.09,
        "chemical society reviews":                 0.09,
        "accounts of chemical research":            0.07,
    }

    # ── 催化/聚合化学核心关键词 ───────────────────────────────────
    _CHEM_KW: list[str] = [
        "metallocene", "zirconocene", "titanocene", "hafnocene",
        "post-metallocene", "constrained geometry", "half-sandwich",
        "ziegler-natta", "ziegler", "natta", "phillips",
        "nickel", "palladium", "late transition metal",
        "cyclopentadienyl", "indenyl", "fluorenyl",
        "bis(imino)pyridine", "phenoxyimine", "salicylaldimine",
        "mao", "methylaluminoxane", "borate", "activator", "cocatalyst",
        "polymerization", "copolymerization", "olefin", "ethylene",
        "propylene", "butene", "styrene", "polyolefin",
        "living polymerization", "chain walking", "chain transfer",
        "catalytic activity", "tof", "turnover", "selectivity",
        "stereoselectivity", "isospecific", "syndiospecific",
        "molecular weight", "mw/mn", "pdi", "dispersity",
        "gpc", "sec",
        # 中文关键词
        "茂金属", "催化剂", "聚合", "烯烃", "配体", "活性",
        "聚乙烯", "聚丙烯", "助催化剂", "立体选择性",
    ]

    def score(self, paper: dict, query_tokens: list[str]) -> float:
        s = 0.0

        # ── 1. 来源可信度（权重 20%）────────────────────────────
        src_score = self.SOURCE_RELIABILITY.get(
            paper.get("source", ""), 0.50)
        s += src_score * 0.20

        title    = _strip_html(paper.get("title")    or "").lower()
        abstract = _strip_html(paper.get("abstract") or "").lower()
        journal  = (paper.get("journal") or "").lower()
        full_text = f"{title} {abstract}"

        # ── 2. 期刊层级加成（权重 10%）──────────────────────────
        for jname, bonus in self.PRESTIGE_JOURNALS.items():
            if jname in journal or jname in title:
                s += bonus * 0.10 / 0.10   # 直接加原始 bonus 值，但限制上限
                break
        s = min(s, 0.30)  # 前两项合计最多 0.30，防止来源/期刊占比过高

        # ── 3. 摘要质量（权重 15%）──────────────────────────────
        ab_len = len(abstract)
        if ab_len > 300:
            s += 0.15
        elif ab_len > 100:
            s += 0.10
        elif ab_len > 30:
            s += 0.05

        # ── 4. DOI 存在（权重 8%）───────────────────────────────
        if paper.get("doi"):
            s += 0.08

        # ── 5. PDF 直链（权重 4%）───────────────────────────────
        if paper.get("pdf_url"):
            s += 0.04

        # ── 6. 发表年份新近度（权重 13%）────────────────────────
        year = paper.get("year")
        if year:
            try:
                y = int(year)
                if   y >= 2022: s += 0.13
                elif y >= 2019: s += 0.10
                elif y >= 2015: s += 0.07
                elif y >= 2010: s += 0.04
            except Exception:
                pass

        # ── 7. 引用数（权重 15%）────────────────────────────────
        citations = (paper.get("citation_count")
                     or paper.get("cited_by_count")
                     or paper.get("citations") or 0)
        try:
            c = int(citations)
            if   c >= 500: s += 0.15
            elif c >= 200: s += 0.13
            elif c >= 100: s += 0.10
            elif c >= 50:  s += 0.07
            elif c >= 20:  s += 0.04
            elif c >= 5:   s += 0.02
        except Exception:
            pass

        # ── 8. 化学关键词密度（权重 8%）────────────────────────
        kw_hits = sum(1 for kw in self._CHEM_KW if kw in full_text)
        s += min(0.08, kw_hits * 0.011)

        # ── 9. 查询词相关性（权重 7%）───────────────────────────
        q_hits = sum(1 for t in query_tokens
                     if len(t) > 2 and t in full_text)
        s += min(0.07, q_hits * 0.018)

        return min(1.0, s)

    def filter_and_rank(
        self,
        papers:      list[dict],
        query:       str,
        min_score:   float = LIT_QUALITY_MIN_SCORE,
        max_results: int   = LIT_MAX_FOR_AI + 6,
    ) -> list[dict]:
        """打分 → 过滤 → 排序 → 截断"""
        tokens = [t for t in re.split(r"\W+", query.lower()) if len(t) > 2]

        scored: list[tuple[float, dict]] = []
        for p in papers:
            sc = self.score(p, tokens)
            if sc >= min_score:
                scored.append((sc, p))

        scored.sort(key=lambda x: x[0], reverse=True)

        result: list[dict] = []
        for sc, paper in scored[:max_results]:
            paper["_quality_score"] = round(sc, 3)
            result.append(paper)

        if result:
            logger.info(
                f"[QualityFilter] 输入 {len(papers)} → 通过 {len(result)} 篇 "
                f"（质量分 {result[-1]['_quality_score']:.2f}"
                f"~{result[0]['_quality_score']:.2f}）"
            )
        else:
            logger.info(f"[QualityFilter] 输入 {len(papers)} → 全部被过滤")
        return result


# ─────────────────────────────────────────────────────────────────
# 主服务类
# ─────────────────────────────────────────────────────────────────
class LiteratureService:

    def __init__(self):
        # ── 原有爬虫 ─────────────────────────────────────────────
        self._arxiv     = ArxivCrawler()
        self._openalex  = OpenAlexCrawler()
        self._europepmc = EuropePMCCrawler()
        self._unpaywall = UnpaywallCrawler()
        self._ddg       = DuckDuckGoCrawler()
        self._gs        = GoogleScholarCrawler()
        # ── v3.0 新增 ────────────────────────────────────────────
        self._pubmed    = PubMedCrawler(api_key=PUBMED_API_KEY)
        self._chemrxiv  = ChemRxivCrawler()
        self._core      = CORECrawler(api_key=CORE_API_KEY)
        self._zenodo    = ZenodoCrawler(api_token=ZENODO_API_TOKEN)
        # ── v3.1 新增（顶级出版商）──────────────────────────────
        self._acs       = ACSCrawler()
        self._rsc       = RSCCrawler()
        self._wiley     = WileyVCHCrawler()
        self._elsevier  = ElsevierCrawler(api_key=ELSEVIER_API_KEY)
        # ── 质量过滤器 ───────────────────────────────────────────
        self._qf        = LiteratureQualityFilter()

    # ──────────────────────────────────────────
    # PubChem（分子信息，独立于文献列表）
    # ──────────────────────────────────────────
    async def search_pubchem(self, formula: str) -> dict:
        result = {"compound_info": None, "properties": {}, "synonyms": []}
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.get(
                    f"{PUBCHEM_BASE_URL}/compound/formula/{formula}/JSON"
                )
                if resp.status_code == 200:
                    compounds = resp.json().get("PC_Compounds", [])
                    if isinstance(compounds, list) and compounds:
                        cid = (compounds[0].get("id") or {}).get("id", {}).get("cid")
                        if cid:
                            result["compound_info"] = {"cid": cid}
                            prop_resp = await client.get(
                                f"{PUBCHEM_BASE_URL}/compound/cid/{cid}/property/"
                                f"MolecularFormula,MolecularWeight,IUPACName,"
                                f"CanonicalSMILES/JSON"
                            )
                            if prop_resp.status_code == 200:
                                table = (prop_resp.json()
                                         .get("PropertyTable", {})
                                         .get("Properties", []))
                                if table:
                                    result["properties"] = table[0]
                            syn_resp = await client.get(
                                f"{PUBCHEM_BASE_URL}/compound/cid/{cid}/synonyms/JSON"
                            )
                            if syn_resp.status_code == 200:
                                info = (syn_resp.json()
                                        .get("InformationList", {})
                                        .get("Information", []))
                                if info:
                                    result["synonyms"] = info[0].get("Synonym", [])[:10]
        except Exception as e:
            result["error"] = str(e)
        return result

    # ──────────────────────────────────────────
    # CrossRef 通用搜索（全领域兜底）
    # ──────────────────────────────────────────
    async def search_crossref(self, query: str,
                               rows: int = LIT_MAX_PER_SOURCE) -> list[dict]:
        results: list[dict] = []
        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                resp = await client.get(
                    CROSSREF_BASE_URL,
                    params={
                        "query":  query,
                        "rows":   rows,
                        "filter": "type:journal-article",
                        "select": ("DOI,title,author,published-print,"
                                   "container-title,abstract,"
                                   "is-referenced-by-count"),
                    },
                )
                if resp.status_code == 200:
                    for item in resp.json().get("message", {}).get("items", []):
                        title_list = item.get("title", [])
                        title = title_list[0] if title_list else ""
                        if not title:
                            continue
                        doi = item.get("DOI", "")
                        results.append({
                            "doi":     doi,
                            "title":   title,
                            "authors": [
                                f"{a.get('given','')} {a.get('family','')}".strip()
                                for a in item.get("author", [])[:5]
                            ],
                            "journal": (item.get("container-title") or [""])[0],
                            "year":    (item.get("published-print", {})
                                        .get("date-parts", [[None]])[0][0]),
                            "abstract":       (item.get("abstract") or "")[:600],
                            "pdf_url":        f"https://doi.org/{doi}" if doi else "",
                            "source":         "CrossRef",
                            "citation_count": item.get("is-referenced-by-count"),
                        })
        except Exception as e:
            logger.warning(f"[CrossRef] {e}")
        return results

    # ──────────────────────────────────────────
    # Semantic Scholar（含引用数）
    # ──────────────────────────────────────────
    async def search_semantic_scholar(
        self, query: str, limit: int = LIT_MAX_PER_SOURCE
    ) -> list[dict]:
        results: list[dict] = []
        headers = {"User-Agent": "CatalystPlatform/2.0"}
        if SEMANTIC_SCHOLAR_API_KEY:
            headers["x-api-key"] = SEMANTIC_SCHOLAR_API_KEY
        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                resp = await client.get(
                    SEMANTIC_SCHOLAR_URL,
                    params={
                        "query":  query,
                        "limit":  limit,
                        "fields": ("title,authors,year,abstract,"
                                   "externalIds,venue,openAccessPdf,"
                                   "citationCount"),
                    },
                    headers=headers,
                )
                if resp.status_code == 200:
                    for item in resp.json().get("data", []):
                        title = item.get("title", "")
                        if not title:
                            continue
                        doi     = item.get("externalIds", {}).get("DOI", "")
                        pdf_url = ""
                        if item.get("openAccessPdf"):
                            pdf_url = item["openAccessPdf"].get("url", "")
                        results.append({
                            "doi":            doi,
                            "title":          title,
                            "authors":        [a.get("name", "")
                                               for a in item.get("authors", [])[:5]],
                            "journal":        item.get("venue", ""),
                            "year":           item.get("year"),
                            "abstract":       (item.get("abstract") or "")[:600],
                            "pdf_url":        pdf_url,
                            "source":         "Semantic Scholar",
                            "citation_count": item.get("citationCount"),
                        })
        except Exception as e:
            logger.warning(f"[SemanticScholar] {e}")
        return results

    # ──────────────────────────────────────────
    # 综合搜索主入口（v3.1 全面升级）
    # ──────────────────────────────────────────
    async def search_all(self, formula: str,
                         catalyst_name: str = "") -> dict:
        """
        并发调用全部 14 个数据源，经质量评分筛选后
        返回最多 LIT_MAX_FOR_AI 篇高含金量文献
        """
        query = catalyst_name if catalyst_name else (
            f"{formula} catalyst synthesis olefin polymerization"
        )
        logger.info(f"[LitSearch v3.1] formula={formula} query={query[:80]}")

        # ── 构建全部并发任务 ──────────────────────────────────────
        tasks: dict[str, object] = {
            # PubChem（分子信息，独立）
            "pubchem":          self.search_pubchem(formula),

            # ★ 顶级出版商（最优先，最高质量）
            "acs":              self._acs.search(
                                    query, max_results=LIT_MAX_PER_SOURCE),
            "rsc":              self._rsc.search(
                                    query, max_results=LIT_MAX_PER_SOURCE),
            "wiley":            self._wiley.search(
                                    query, max_results=LIT_MAX_PER_SOURCE),
            "elsevier":         self._elsevier.search(
                                    query, max_results=LIT_MAX_PER_SOURCE),

            # 综合学术引擎
            "semantic_scholar": self.search_semantic_scholar(query),
            "openalex":         self._openalex.search(
                                    query, max_results=LIT_MAX_PER_SOURCE),
            "crossref":         self.search_crossref(query),
            "europepmc":        self._europepmc.search(
                                    query, max_results=LIT_MAX_PER_SOURCE),

            # 预印本 / 开放获取
            "pubmed":           self._pubmed.search(
                                    query, max_results=LIT_MAX_PER_SOURCE),
            "chemrxiv":         self._chemrxiv.search(query, max_results=6),
            "arxiv":            self._arxiv.search(query, max_results=4),
            "core":             self._core.search(
                                    query, max_results=LIT_MAX_PER_SOURCE),
            "zenodo":           self._zenodo.search(query, max_results=4),
        }
        # 可选全网补充
        if ENABLE_WEB_SEARCH:
            tasks["ddg"] = self._ddg.search_scholar(query, max_results=4)
            tasks["gs"]  = self._gs.search(query, max_results=4)

        raw_results = await asyncio.gather(
            *tasks.values(), return_exceptions=True
        )
        named = dict(zip(tasks.keys(), raw_results))

        # ── 处理 PubChem（独立，不参与文献质量排序）────────────
        pubchem_result = named.get("pubchem")
        if isinstance(pubchem_result, Exception):
            pubchem_result = {"error": str(pubchem_result)}

        # ── 汇总文献列表 ─────────────────────────────────────────
        # 出版商来源优先放前面（会影响相同论文保留哪个 source 标签）
        all_lit: list[dict] = []
        source_stats: dict[str, int] = {}

        source_order = [
            # 顶级出版商首先
            "acs", "rsc", "wiley", "elsevier",
            # 综合引擎
            "semantic_scholar", "openalex", "crossref", "europepmc",
            # 预印本/开放
            "pubmed", "chemrxiv", "arxiv", "core", "zenodo",
            # 网页
            "ddg", "gs",
        ]
        for key in source_order:
            val = named.get(key)
            if isinstance(val, Exception):
                logger.debug(f"[LitSearch] {key} 异常: {val}")
                continue
            if not isinstance(val, list):
                continue
            good = [r for r in val
                    if isinstance(r, dict)
                    and "error" not in r
                    and r.get("title")]
            source_stats[key] = len(good)
            all_lit.extend(good)

        logger.info(
            f"[LitSearch] 原始汇总 {len(all_lit)} 篇 | "
            + " ".join(f"{k}:{v}" for k, v in source_stats.items() if v > 0)
        )

        # ── 去重（DOI 优先 + 标题相似）──────────────────────────
        seen_dois:   set[str] = set()
        seen_titles: set[str] = set()
        deduped: list[dict] = []

        for r in all_lit:
            doi   = (r.get("doi")   or "").lower().strip()
            title = (r.get("title") or "").lower().strip()[:100]
            if doi and doi in seen_dois:
                continue
            if title and title in seen_titles:
                continue
            if doi:
                seen_dois.add(doi)
            if title:
                seen_titles.add(title)
            deduped.append(r)

        logger.info(f"[LitSearch] 去重后 {len(deduped)} 篇")

        # ── ★ 质量评分 + 筛选 ────────────────────────────────────
        filtered = self._qf.filter_and_rank(
            papers=deduped,
            query=query,
            min_score=LIT_QUALITY_MIN_SCORE,
            max_results=LIT_MAX_FOR_AI + 6,
        )

        # ── Unpaywall 补充 PDF 直链 ──────────────────────────────
        if ENABLE_WEB_SEARCH and filtered:
            try:
                filtered = await self._unpaywall.enrich_with_pdf(filtered)
            except Exception as e:
                logger.debug(f"[Unpaywall] {e}")

        final_lit = filtered[:LIT_MAX_FOR_AI]
        if final_lit:
            # 统计最终来源分布
            src_dist: dict[str, int] = {}
            for p in final_lit:
                s = p.get("source", "?")
                src_dist[s] = src_dist.get(s, 0) + 1
            logger.info(
                f"[LitSearch] 最终 {len(final_lit)} 篇 | "
                f"来源: {src_dist} | "
                f"质量分 {final_lit[-1].get('_quality_score',0):.2f}"
                f"~{final_lit[0].get('_quality_score',0):.2f}"
            )
        return {
            "pubchem":    pubchem_result,
            "literature": final_lit,
        }

    # ──────────────────────────────────────────
    # 格式化为 AI 上下文
    # ──────────────────────────────────────────
    def format_for_ai(self, search_results: dict,
                      max_lit: int = LIT_MAX_FOR_AI) -> str:
        parts: list[str] = []

        # PubChem 分子信息
        pubchem = search_results.get("pubchem") or {}
        if isinstance(pubchem, dict):
            props = pubchem.get("properties") or {}
            if props:
                parts.append(
                    f"[PubChem] IUPAC={props.get('IUPACName','N/A')}, "
                    f"MW={props.get('MolecularWeight','N/A')}, "
                    f"SMILES={props.get('CanonicalSMILES','N/A')}"
                )
            syns = pubchem.get("synonyms") or []
            if syns:
                parts.append(f"别名: {', '.join(str(s) for s in syns[:5])}")

        # 文献列表（已按质量分降序排列）
        literature = search_results.get("literature") or []
        for i, lit in enumerate(literature[:max_lit], 1):
            try:
                if not isinstance(lit, dict) or not lit.get("title"):
                    continue

                authors  = ", ".join((lit.get("authors") or [])[:3])
                doi_str  = f" DOI:{lit['doi']}" if lit.get("doi") else ""
                pdf_str  = " [OA✓]" if lit.get("pdf_url") else ""
                cite_str = (f" 引用:{lit['citation_count']}"
                            if lit.get("citation_count") else "")
                q_str    = (f" [Q={lit['_quality_score']:.2f}]"
                            if lit.get("_quality_score") else "")

                parts.append(
                    f"[文献{i}] ({lit.get('source','?')}{q_str}{pdf_str}) "
                    f"**{lit['title']}** — {authors}, "
                    f"{lit.get('journal','')}, {lit.get('year','N/A')}"
                    f"{doi_str}{cite_str}"
                )
                ab = _strip_html(lit.get("abstract") or "")[:450]
                if ab:
                    parts.append(f"  摘要: {ab}")

            except Exception as e:
                logger.debug(f"[format_for_ai] 第{i}篇格式化失败: {e}")

        return "\n".join(parts) if parts else "未找到相关文献信息"

    # ──────────────────────────────────────────
    # 从文献中提取参数建议（供 AI 自主 DOE 使用）
    # ──────────────────────────────────────────
    async def extract_param_suggestions(self,
                                        formula: str,
                                        search_results: dict) -> dict:
        combined_text = ""
        for lit in (search_results.get("literature") or [])[:8]:
            combined_text += (f" {_strip_html(lit.get('abstract',''))} "
                              f"{lit.get('title','')}")

        suggestions: dict = {}

        # 温度范围提取
        temp_matches = re.findall(
            r"(\d+)\s*(?:–|-|to|~)\s*(\d+)\s*°?[Cc]", combined_text
        )
        if temp_matches:
            temps = [(int(a), int(b)) for a, b in temp_matches
                     if 0 < int(a) < 300]
            if temps:
                suggestions["temperature"] = {
                    "min":    max(0.0,   float(min(a for a, b in temps)) - 10),
                    "max":    min(200.0, float(max(b for a, b in temps)) + 10),
                    "step":   5.0,
                    "source": "literature",
                }

        # Al/M 比提取
        al_matches = re.findall(
            r"Al[/:]?(?:M|Zr|Ti|Hf)\s*(?:ratio|=|:)?\s*(\d+)", combined_text
        )
        if al_matches:
            ratios = [int(v) for v in al_matches if 100 <= int(v) <= 10000]
            if ratios:
                suggestions["al_m_ratio"] = {
                    "min":    float(min(ratios)) * 0.5,
                    "max":    float(max(ratios)) * 1.5,
                    "step":   100.0,
                    "source": "literature",
                }

        return suggestions


# 全局单例
literature_service = LiteratureService()