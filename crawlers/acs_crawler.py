"""
ACS Publications 高质量文献爬虫
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
策略：通过 CrossRef API 精确过滤 ACS 旗下期刊 ISSN
      CrossRef 是 ACS DOI 权威数据源，比直接爬取更稳定

覆盖期刊：
  - J. Am. Chem. Soc. (JACS)
  - Organometallics
  - ACS Catalysis
  - Macromolecules
  - ACS Macro Letters
  - Inorganic Chemistry
  - Chemistry of Materials
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
"""
import re

import httpx
from loguru import logger

CROSSREF_API = "https://api.crossref.org/works"

# ── ACS 催化/有机金属/聚合核心期刊 ISSN 清单 ─────────────────
ACS_ISSNS_PRIMARY = [
    "0276-7333",  # Organometallics (print)
    "1520-6041",  # Organometallics (online)
    "0002-7863",  # JACS (print)
    "1520-5126",  # JACS (online)
    "2155-5435",  # ACS Catalysis
    "0024-9297",  # Macromolecules (print)
    "1520-5835",  # Macromolecules (online)
    "2161-1653",  # ACS Macro Letters
    "0020-1669",  # Inorganic Chemistry (print)
    "1520-510X",  # Inorganic Chemistry (online)
]

ACS_ISSNS_SECONDARY = [
    "0897-4756",  # Chemistry of Materials (print)
    "1520-5002",  # Chemistry of Materials (online)
    "1549-9618",  # J. Chem. Theory Comput.
    "1520-6882",  # Anal. Chem. (online)
    "2694-2453",  # ACS Polymers Au
]

# JATS XML 标签清理
_JATS_RE = re.compile(r"<[^>]+>")


def _clean_abstract(text: str) -> str:
    """清除 CrossRef 返回的 JATS/HTML 标签"""
    if not text:
        return ""
    return _JATS_RE.sub("", text).strip()


class ACSCrawler:
    """ACS Publications 文献爬虫（CrossRef ISSN 过滤）"""

    async def search(self, query: str, max_results: int = 10) -> list[dict]:
        results: list[dict] = []

        # CrossRef 每次最多支持约 10 个 ISSN 过滤，优先用主要期刊
        issn_filter = ",".join(f"issn:{i}" for i in ACS_ISSNS_PRIMARY)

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
                            "(https://github.com/catalyst; mailto:catalyst@lab.edu)"
                        )
                    },
                )
                if resp.status_code != 200:
                    logger.debug(f"[ACS] CrossRef HTTP {resp.status_code}")
                    return results

                for item in resp.json().get("message", {}).get("items", []):
                    title_list = item.get("title", [])
                    title = title_list[0] if title_list else ""
                    if not title:
                        continue

                    # 发表年份（print 优先，再 online）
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
                        "abstract":       _clean_abstract(
                                              item.get("abstract") or "")[:600],
                        "pdf_url":        f"https://doi.org/{doi}" if doi else "",
                        "source":         "ACS",
                        "citation_count": item.get("is-referenced-by-count"),
                    })

        except Exception as e:
            logger.warning(f"[ACS] 搜索失败: {e}")

        logger.debug(f"[ACS] 返回 {len(results)} 篇")
        return results