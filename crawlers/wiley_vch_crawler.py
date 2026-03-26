"""
Wiley / Wiley-VCH 文献爬虫
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
覆盖期刊：
  - Angewandte Chemie Int. Ed.    — 化学最顶刊之一
  - Chemistry – A European Journal
  - Macromolecular Rapid Commun.
  - Macromolecular Chemistry & Physics
  - J. Polymer Science
  - European J. Inorganic Chemistry
  - ChemCatChem
  - ChemSusChem
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
"""
import re

import httpx
from loguru import logger

CROSSREF_API = "https://api.crossref.org/works"

_JATS_RE = re.compile(r"<[^>]+>")


def _clean(text: str) -> str:
    return _JATS_RE.sub("", text or "").strip()


# Wiley 有机金属/催化/聚合相关核心期刊 ISSN
WILEY_ISSNS = [
    "1433-7851",  # Angew. Chem. Int. Ed. (print)
    "1521-3773",  # Angew. Chem. Int. Ed. (online)
    "0947-6539",  # Chem. Eur. J. (print)
    "1521-3765",  # Chem. Eur. J. (online)
    "1022-1336",  # Macromol. Rapid Commun. (print)
    "1521-3927",  # Macromol. Rapid Commun. (online)
    "1022-1352",  # Macromol. Chem. Phys. (print)
    "1521-3935",  # Macromol. Chem. Phys. (online)
    "2642-4150",  # J. Polymer Sci. (new, 2020+)
    "0887-624X",  # J. Polymer Sci. A: Polym. Chem. (old)
    "1439-2054",  # Macromol. Mater. Eng.
    "1615-4150",  # ChemCatChem
    "1864-5631",  # ChemSusChem
    "0935-9648",  # Adv. Mater.
]


class WileyVCHCrawler:
    """Wiley-VCH 文献爬虫"""

    async def search(self, query: str, max_results: int = 8) -> list[dict]:
        results: list[dict] = []
        issn_filter = ",".join(f"issn:{i}" for i in WILEY_ISSNS[:10])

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
                    logger.debug(f"[Wiley] CrossRef HTTP {resp.status_code}")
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
                        "source":         "Wiley-VCH",
                        "citation_count": item.get("is-referenced-by-count"),
                    })

        except Exception as e:
            logger.warning(f"[Wiley] 搜索失败: {e}")

        logger.debug(f"[Wiley-VCH] 返回 {len(results)} 篇")
        return results