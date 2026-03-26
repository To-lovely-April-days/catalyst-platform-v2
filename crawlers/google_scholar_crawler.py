"""
Google Scholar 爬虫（谨慎使用，有反爬机制）
默认禁用，在 .env 中设置 ENABLE_GOOGLE_SCHOLAR=true 开启
建议配合代理使用
"""
import re
from bs4 import BeautifulSoup
from .base_crawler import BaseCrawler
from config import ENABLE_GOOGLE_SCHOLAR
from loguru import logger

GS_URL = "https://scholar.google.com/scholar"


class GoogleScholarCrawler(BaseCrawler):

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.delay = max(self.delay, 5.0)  # Scholar 限速更严

    async def search(self, query: str, max_results: int = 5) -> list[dict]:
        if not ENABLE_GOOGLE_SCHOLAR:
            return []

        results = []
        import httpx
        try:
            async with httpx.AsyncClient(
                timeout=self.timeout,
                follow_redirects=True,
            ) as client:
                resp = await client.get(
                    GS_URL,
                    params={"q": query, "num": max_results, "hl": "en"},
                    headers=self._headers(),
                )
            if resp.status_code != 200:
                logger.warning(f"[GoogleScholar] 状态码 {resp.status_code}")
                return []

            soup = BeautifulSoup(resp.text, "html.parser")
            for item in soup.select(".gs_ri")[:max_results]:
                title_el  = item.select_one(".gs_rt")
                authors_el = item.select_one(".gs_a")
                snippet_el = item.select_one(".gs_rs")

                if not title_el:
                    continue

                # 清理标题
                title = re.sub(r"\[.*?\]", "", title_el.get_text()).strip()

                # 解析作者/期刊/年份
                authors, journal, year = [], "", None
                if authors_el:
                    raw = authors_el.get_text()
                    parts = raw.split(" - ")
                    if parts:
                        authors = [a.strip() for a in parts[0].split(",")][:5]
                    if len(parts) > 1:
                        journal = parts[1].strip()
                    year_match = re.search(r"\b(19|20)\d{2}\b", raw)
                    if year_match:
                        year = int(year_match.group())

                snippet = snippet_el.get_text(strip=True) if snippet_el else ""

                # 提取 DOI（如果链接中有）
                doi = ""
                link_el = title_el.select_one("a")
                if link_el:
                    href = link_el.get("href", "")
                    doi_match = re.search(r"10\.\d{4,}/\S+", href)
                    if doi_match:
                        doi = doi_match.group().rstrip(".")

                results.append({
                    "doi":      doi,
                    "title":    title,
                    "authors":  authors,
                    "journal":  journal,
                    "year":     year,
                    "abstract": snippet[:500],
                    "pdf_url":  "",
                    "source":   "Google Scholar",
                })
        except Exception as e:
            logger.warning(f"[GoogleScholar] 异常: {e}")

        return results