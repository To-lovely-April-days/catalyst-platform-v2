"""
RSC (Royal Society of Chemistry) 文献爬虫
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
策略：CrossRef ISSN 过滤 + pubs.rsc.org 摘要补充

覆盖期刊：
  - Dalton Transactions           — 无机/有机金属化学
  - Chemical Science              — 旗舰综合
  - Catalysis Science & Technology
  - Polymer Chemistry
  - New Journal of Chemistry
  - Inorganic Chemistry Frontiers
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
"""
import re

import httpx
from loguru import logger

CROSSREF_API  = "https://api.crossref.org/works"
RSC_SEARCH    = "https://pubs.rsc.org/en/search/results"

_JATS_RE = re.compile(r"<[^>]+>")


def _clean(text: str) -> str:
    return _JATS_RE.sub("", text or "").strip()


RSC_ISSNS = [
    "1477-9226",  # Dalton Trans. (print)
    "1477-9234",  # Dalton Trans. (online)
    "2041-6520",  # Chemical Science (print)
    "2041-6539",  # Chemical Science (online)
    "2044-4753",  # Catal. Sci. Technol. (print)
    "2044-4761",  # Catal. Sci. Technol. (online)
    "1759-9954",  # Polymer Chemistry (print)
    "1759-9962",  # Polymer Chemistry (online)
    "1144-0546",  # New J. Chem. (print)
    "1369-9261",  # New J. Chem. (online)
    "2052-1553",  # Inorg. Chem. Front. (print)
    "2052-1545",  # Inorg. Chem. Front. (online)
    "1477-0520",  # Org. Biomol. Chem.
]


class RSCCrawler:
    """RSC Publishing 文献爬虫"""

    async def search(self, query: str, max_results: int = 8) -> list[dict]:
        results: list[dict] = []
        issn_filter = ",".join(f"issn:{i}" for i in RSC_ISSNS[:10])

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
                    return results

                items = resp.json().get("message", {}).get("items", [])
                doi_list: list[str] = []

                for item in items:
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
                    abstract = _clean(item.get("abstract") or "")

                    # CrossRef 摘要缺失时记录 DOI，留待补充
                    if not abstract and doi:
                        doi_list.append(doi)

                    results.append({
                        "doi":            doi,
                        "title":          title,
                        "authors":        [
                            f"{a.get('given','')} {a.get('family','')}".strip()
                            for a in item.get("author", [])[:5]
                        ],
                        "journal":        (item.get("container-title") or [""])[0],
                        "year":           year,
                        "abstract":       abstract[:600],
                        "pdf_url":        f"https://doi.org/{doi}" if doi else "",
                        "source":         "RSC",
                        "citation_count": item.get("is-referenced-by-count"),
                    })

                # ── 补充缺失摘要（最多尝试 3 篇）──────────────────
                if doi_list:
                    await self._enrich_abstracts(client, results, doi_list[:3])

        except Exception as e:
            logger.warning(f"[RSC] 搜索失败: {e}")

        logger.debug(f"[RSC] 返回 {len(results)} 篇")
        return results

    @staticmethod
    async def _enrich_abstracts(client: httpx.AsyncClient,
                                 results: list[dict],
                                 doi_list: list[str]) -> None:
        """
        通过 RSC DOI 页面补充摘要
        RSC 的 DOI 解析页有 <p> 摘要结构，可用简单正则提取
        """
        try:
            from bs4 import BeautifulSoup
            HAS_BS4 = True
        except ImportError:
            HAS_BS4 = False

        doi_to_idx = {r["doi"]: i for i, r in enumerate(results)}

        for doi in doi_list:
            try:
                r = await client.get(
                    f"https://pubs.rsc.org/en/content/articlehtml/doi/{doi}",
                    timeout=10.0,
                    follow_redirects=True,
                    headers={"User-Agent": "Mozilla/5.0 CatalystPlatform/2.0"},
                )
                if r.status_code != 200:
                    continue

                abstract = ""
                if HAS_BS4:
                    soup = BeautifulSoup(r.text, "html.parser")
                    # RSC 摘要通常在 class="abstract" 的 <p> 中
                    ab_el = (soup.find("p", class_="abstract")
                             or soup.find("div", class_="abstract"))
                    if ab_el:
                        abstract = ab_el.get_text(strip=True)
                else:
                    m = re.search(
                        r'class="abstract"[^>]*>(.*?)</(?:p|div)>',
                        r.text, re.S
                    )
                    if m:
                        abstract = re.sub(r"<[^>]+>", "", m.group(1)).strip()

                if abstract:
                    idx = doi_to_idx.get(doi)
                    if idx is not None:
                        results[idx]["abstract"] = abstract[:600]

            except Exception:
                pass