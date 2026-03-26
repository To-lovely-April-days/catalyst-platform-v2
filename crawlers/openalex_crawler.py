"""
OpenAlex API 爬虫
OpenAlex 是完全开放的学术索引库（替代 Microsoft Academic Graph）
覆盖 250M+ 论文，无需 API Key，填邮箱可获 10 req/s
"""
from .base_crawler import BaseCrawler
from config import OPENALEX_BASE_URL, OPENALEX_EMAIL


class OpenAlexCrawler(BaseCrawler):

    async def search(self, query: str, max_results: int = 8) -> list[dict]:
        """
        通过 OpenAlex 搜索论文
        """
        params = {
            "search":     query,
            "per_page":   max_results,
            "sort":       "relevance_score:desc",
            "select": (
                "id,doi,title,authorships,publication_year,"
                "primary_location,abstract_inverted_index,open_access"
            ),
        }
        if OPENALEX_EMAIL:
            params["mailto"] = OPENALEX_EMAIL

        resp = await self._get(OPENALEX_BASE_URL, params=params)
        if not resp or resp.status_code != 200:
            return []

        results = []
        try:
            data = resp.json()
            for item in data.get("results", []):
                title = item.get("title") or ""
                if not title:
                    continue

                doi   = (item.get("doi") or "").replace("https://doi.org/", "")
                year  = item.get("publication_year")

                # 作者
                authors = []
                for a in (item.get("authorships") or [])[:5]:
                    name = (a.get("author") or {}).get("display_name", "")
                    if name:
                        authors.append(name)

                # 期刊
                journal = ""
                loc = item.get("primary_location") or {}
                src = loc.get("source") or {}
                journal = src.get("display_name", "")

                # 重建摘要（倒排索引 → 文本）
                abstract = _reconstruct_abstract(
                    item.get("abstract_inverted_index") or {}
                )

                # PDF
                pdf_url = ""
                oa = item.get("open_access") or {}
                if oa.get("is_oa") and oa.get("oa_url"):
                    pdf_url = oa["oa_url"]

                results.append({
                    "doi":      doi,
                    "title":    title,
                    "authors":  authors,
                    "journal":  journal,
                    "year":     year,
                    "abstract": abstract[:500],
                    "pdf_url":  pdf_url,
                    "source":   "OpenAlex",
                })
        except Exception:
            pass

        return results


def _reconstruct_abstract(inverted_index: dict) -> str:
    """将 OpenAlex 倒排索引重建为可读文本"""
    if not inverted_index:
        return ""
    try:
        words = {}
        for word, positions in inverted_index.items():
            for pos in positions:
                words[pos] = word
        return " ".join(words[i] for i in sorted(words))
    except Exception:
        return ""