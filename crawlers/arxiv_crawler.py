"""
arXiv API 爬虫 — 免费，无需 Key，限制 3 req/s
覆盖 cs.LG / physics / chem-ph 领域
"""
import xml.etree.ElementTree as ET
from typing import Optional

from .base_crawler import BaseCrawler
from config import ARXIV_BASE_URL


class ArxivCrawler(BaseCrawler):

    async def search(self, query: str, max_results: int = 5) -> list[dict]:
        """
        在 arXiv 中搜索论文
        query: 搜索关键词
        """
        params = {
            "search_query": f"all:{query}",
            "start":        0,
            "max_results":  max_results,
            "sortBy":       "relevance",
            "sortOrder":    "descending",
        }
        resp = await self._get(ARXIV_BASE_URL, params=params)
        if not resp or resp.status_code != 200:
            return []

        results = []
        try:
            root = ET.fromstring(resp.text)
            ns = {
                "atom": "http://www.w3.org/2005/Atom",
                "arxiv": "http://arxiv.org/schemas/atom",
            }
            for entry in root.findall("atom:entry", ns):
                title    = entry.findtext("atom:title",    "", ns).strip()
                abstract = entry.findtext("atom:summary",  "", ns).strip()
                arxiv_id = entry.findtext("atom:id",       "", ns).strip()
                year_raw = entry.findtext("atom:published", "", ns)
                year = int(year_raw[:4]) if year_raw else None

                authors = [
                    a.findtext("atom:name", "", ns).strip()
                    for a in entry.findall("atom:author", ns)
                ][:5]

                # DOI（如果 arXiv 有标注）
                doi = ""
                doi_el = entry.find("arxiv:doi", ns)
                if doi_el is not None:
                    doi = doi_el.text or ""

                pdf_url = ""
                for link in entry.findall("atom:link", ns):
                    if link.get("type") == "application/pdf":
                        pdf_url = link.get("href", "")

                if not title:
                    continue

                results.append({
                    "doi":      doi,
                    "title":    title,
                    "authors":  authors,
                    "journal":  "arXiv",
                    "year":     year,
                    "abstract": abstract[:500],
                    "pdf_url":  pdf_url or arxiv_id,
                    "source":   "arXiv",
                })
        except ET.ParseError:
            pass

        return results