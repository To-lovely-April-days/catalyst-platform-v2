"""
Elsevier / ScienceDirect 文献爬虫
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
双模式：
  模式A（有 ELSEVIER_API_KEY）：调用 ScienceDirect Search API
         → 返回摘要完整，质量最高
  模式B（无 Key）：CrossRef ISSN 过滤 Elsevier 期刊
         → 免费，摘要可能不完整

覆盖期刊：
  - Journal of Catalysis
  - Applied Catalysis A: General
  - Journal of Organometallic Chemistry
  - Coordination Chemistry Reviews
  - Polymer
  - European Polymer Journal
  - Molecular Catalysis
  - Journal of Molecular Catalysis A
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
"""
import os
import re

import httpx
from loguru import logger

CROSSREF_API        = "https://api.crossref.org/works"
SCIENCEDIRECT_API   = "https://api.elsevier.com/content/search/sciencedirect"
SCOPUS_SEARCH_API   = "https://api.elsevier.com/content/search/scopus"

_JATS_RE = re.compile(r"<[^>]+>")


def _clean(text: str) -> str:
    return _JATS_RE.sub("", text or "").strip()


# Elsevier 有机金属/催化/聚合核心期刊 ISSN
ELSEVIER_ISSNS = [
    "0021-9517",  # Journal of Catalysis
    "0926-860X",  # Applied Catalysis A: General
    "0022-328X",  # Journal of Organometallic Chemistry
    "0010-8545",  # Coordination Chemistry Reviews
    "0032-3861",  # Polymer
    "0014-3057",  # European Polymer Journal
    "2468-8231",  # Molecular Catalysis (new)
    "1381-1169",  # J. Mol. Catal. A: Chemical (old)
    "0020-1693",  # Inorganica Chimica Acta
    "0277-5387",  # Polyhedron
    "1359-6454",  # Acta Materialia
    "1385-8947",  # Chemical Engineering Journal
]


class ElsevierCrawler:
    """
    Elsevier / ScienceDirect 文献爬虫
    有 API Key 时自动使用 ScienceDirect API（摘要更完整）
    无 Key 时降级到 CrossRef ISSN 过滤
    """

    def __init__(self, api_key: str = ""):
        self._api_key = api_key or os.getenv("ELSEVIER_API_KEY", "")
        if self._api_key:
            logger.info("[Elsevier] ScienceDirect API Key 已配置，使用全文检索模式")
        else:
            logger.info("[Elsevier] 无 API Key，使用 CrossRef ISSN 过滤模式")

    async def search(self, query: str, max_results: int = 8) -> list[dict]:
        if self._api_key:
            results = await self._search_sciencedirect(query, max_results)
            if results:
                return results
            # ScienceDirect API 失败则降级
            logger.debug("[Elsevier] ScienceDirect API 失败，降级到 CrossRef")

        return await self._search_crossref(query, max_results)

    # ── 模式A：ScienceDirect API ────────────────────────────────
    async def _search_sciencedirect(self, query: str,
                                     max_results: int) -> list[dict]:
        results: list[dict] = []
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                resp = await client.get(
                    SCIENCEDIRECT_API,
                    params={
                        "query":   query,
                        "count":   max_results,
                        "start":   0,
                        "sort":    "relevance",
                        "field":   ("doi,title,authors,publicationName,"
                                    "coverDate,description,openAccess"),
                    },
                    headers={
                        "X-ELS-APIKey":  self._api_key,
                        "Accept":        "application/json",
                        "User-Agent":    "CatalystPlatform/2.0",
                    },
                )
                if resp.status_code == 401:
                    logger.warning("[Elsevier] API Key 无效或已过期")
                    return results
                if resp.status_code != 200:
                    logger.debug(f"[Elsevier] ScienceDirect HTTP {resp.status_code}")
                    return results

                entries = (resp.json()
                           .get("search-results", {})
                           .get("entry", []))

                for entry in entries:
                    title = entry.get("dc:title", "").strip()
                    if not title:
                        continue

                    # 作者（ScienceDirect 返回格式多变）
                    raw_authors = entry.get("authors", {})
                    author_list: list[str] = []
                    if isinstance(raw_authors, dict):
                        for a in raw_authors.get("author", [])[:5]:
                            name = (a.get("$") or a.get("ce:indexed-name", ""))
                            if name:
                                author_list.append(name)
                    elif isinstance(raw_authors, str):
                        author_list = [raw_authors]

                    doi = entry.get("prism:doi", "") or entry.get("dc:identifier", "")
                    if doi.startswith("DOI:"):
                        doi = doi[4:].strip()

                    # 年份
                    year = None
                    cover = entry.get("prism:coverDate", "")
                    if cover:
                        try:
                            year = int(cover[:4])
                        except Exception:
                            pass

                    abstract = _clean(
                        entry.get("dc:description", "")
                        or entry.get("abstract", "")
                    )[:600]

                    # 开放获取 PDF
                    pdf_url = ""
                    if entry.get("openaccess") in ("true", True, "1"):
                        pdf_url = (entry.get("link", [{}])[0].get("@href", "")
                                   if isinstance(entry.get("link"), list)
                                   else "")
                    if not pdf_url and doi:
                        pdf_url = f"https://doi.org/{doi}"

                    results.append({
                        "doi":            doi,
                        "title":          title,
                        "authors":        author_list,
                        "journal":        entry.get("prism:publicationName", ""),
                        "year":           year,
                        "abstract":       abstract,
                        "pdf_url":        pdf_url,
                        "source":         "Elsevier",
                        "citation_count": None,
                    })

        except Exception as e:
            logger.warning(f"[Elsevier] ScienceDirect 搜索失败: {e}")
        return results

    # ── 模式B：CrossRef ISSN 过滤 ───────────────────────────────
    async def _search_crossref(self, query: str,
                                max_results: int) -> list[dict]:
        results: list[dict] = []
        issn_filter = ",".join(f"issn:{i}" for i in ELSEVIER_ISSNS[:10])
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                resp = await client.get(
                    CROSSREF_API,
                    params={
                        "query":  query,
                        "rows":   max_results,
                        "filter": f"type:journal-article,{issn_filter}",
                        "select": ("DOI,title,author,published-print,"
                                   "published-online,container-title,"
                                   "abstract,is-referenced-by-count"),
                        "sort":   "relevance",
                    },
                    headers={
                        "User-Agent": (
                            "CatalystPlatform/2.0 "
                            "(mailto:catalyst@lab.edu)"
                        )
                    },
                )
                if resp.status_code != 200:
                    return results

                for item in resp.json().get("message", {}).get("items", []):
                    title_list = item.get("title", [])
                    title = title_list[0] if title_list else ""
                    if not title:
                        continue

                    year = None
                    for dk in ("published-print", "published-online"):
                        dp = item.get(dk, {}).get("date-parts", [[]])
                        if dp and dp[0]:
                            try:
                                year = int(dp[0][0])
                                break
                            except Exception:
                                pass

                    doi = item.get("DOI", "")
                    results.append({
                        "doi":            doi,
                        "title":          title,
                        "authors":        [
                            f"{a.get('given','')} {a.get('family','')}".strip()
                            for a in item.get("author", [])[:5]
                        ],
                        "journal":        (item.get("container-title") or [""])[0],
                        "year":           year,
                        "abstract":       _clean(item.get("abstract") or "")[:600],
                        "pdf_url":        f"https://doi.org/{doi}" if doi else "",
                        "source":         "Elsevier",
                        "citation_count": item.get("is-referenced-by-count"),
                    })

        except Exception as e:
            logger.warning(f"[Elsevier] CrossRef 搜索失败: {e}")
        return results