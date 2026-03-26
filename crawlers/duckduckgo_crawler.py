"""
DuckDuckGo 全网搜索爬虫
无需 API Key，支持学术和普通搜索
用于补充文献以外的最新网页信息
"""
import re
from bs4 import BeautifulSoup
from .base_crawler import BaseCrawler
from loguru import logger


DDGO_URL = "https://html.duckduckgo.com/html/"


class DuckDuckGoCrawler(BaseCrawler):

    async def search(self, query: str, max_results: int = 8) -> list[dict]:
        """
        使用 DuckDuckGo HTML 接口搜索（无 JS，稳定）
        """
        data_form = f"q={query.replace(' ', '+')}&b=&kl=wt-wt"
        resp = await self._get(
            DDGO_URL,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "Referer":      "https://duckduckgo.com/",
            },
        )
        # DDG 需要 POST，改用 httpx 直接 POST
        import httpx
        results = []
        try:
            async with httpx.AsyncClient(
                timeout=self.timeout, follow_redirects=True
            ) as client:
                resp = await client.post(
                    DDGO_URL,
                    data={"q": query, "b": "", "kl": "wt-wt"},
                    headers=self._headers({"Referer": "https://duckduckgo.com/"}),
                )
            if resp.status_code != 200:
                return []

            soup = BeautifulSoup(resp.text, "html.parser")
            for result in soup.select(".result")[:max_results]:
                title_el   = result.select_one(".result__title")
                snippet_el = result.select_one(".result__snippet")
                url_el     = result.select_one(".result__url")

                title   = title_el.get_text(strip=True)   if title_el   else ""
                snippet = snippet_el.get_text(strip=True) if snippet_el else ""
                url     = url_el.get_text(strip=True)     if url_el     else ""

                if title:
                    results.append({
                        "title":    title,
                        "snippet":  snippet,
                        "url":      url,
                        "source":   "DuckDuckGo",
                    })
        except Exception as e:
            logger.warning(f"[DuckDuckGo] 搜索失败: {e}")

        return results

    async def search_scholar(self, query: str, max_results: int = 6) -> list[dict]:
        """在 DuckDuckGo 中限定搜索学术网站"""
        scholar_query = (
            f'{query} site:scholar.google.com OR site:semanticscholar.org '
            f'OR site:pubmed.ncbi.nlm.nih.gov OR site:sciencedirect.com '
            f'OR site:rsc.org OR site:acs.org'
        )
        return await self.search(scholar_query, max_results)