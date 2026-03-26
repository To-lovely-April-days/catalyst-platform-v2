"""
Europe PMC API 爬虫
免费开放，包含 PubMed / PubMed Central / 化学预印本
"""
from .base_crawler import BaseCrawler
from config import EUROPEPMC_BASE_URL


class EuropePMCCrawler(BaseCrawler):

    async def search(self, query: str, max_results: int = 6) -> list[dict]:
        params = {
            "query":        query,
            "format":       "json",
            "pageSize":     max_results,
            "resultType":   "core",
            "sort":         "RELEVANCE",
        }
        resp = await self._get(EUROPEPMC_BASE_URL, params=params)
        if not resp or resp.status_code != 200:
            return []

        results = []
        try:
            data = resp.json()
            for item in data.get("resultList", {}).get("result", []):
                title = item.get("title", "").strip()
                if not title:
                    continue

                doi   = item.get("doi", "")
                year  = item.get("pubYear")
                if year:
                    try:
                        year = int(year)
                    except ValueError:
                        year = None

                authors = []
                auth_list = item.get("authorList", {}).get("author", [])
                for a in auth_list[:5]:
                    fn = a.get("fullName") or f"{a.get('firstName','')} {a.get('lastName','')}".strip()
                    if fn:
                        authors.append(fn)

                journal  = item.get("journalTitle", "")
                abstract = item.get("abstractText", "")[:500]

                results.append({
                    "doi":      doi,
                    "title":    title,
                    "authors":  authors,
                    "journal":  journal,
                    "year":     year,
                    "abstract": abstract,
                    "pdf_url":  "",
                    "source":   "Europe PMC",
                })
        except Exception:
            pass

        return results