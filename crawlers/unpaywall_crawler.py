"""
Unpaywall API — 查找论文开放获取 PDF 链接
需要邮箱（免费），100k req/day
"""
from .base_crawler import BaseCrawler
from config import UNPAYWALL_BASE_URL, UNPAYWALL_EMAIL
from loguru import logger


class UnpaywallCrawler(BaseCrawler):

    async def get_pdf_url(self, doi: str) -> str:
        """根据 DOI 查找开放获取 PDF"""
        if not doi or not UNPAYWALL_EMAIL:
            return ""
        url = f"{UNPAYWALL_BASE_URL}/{doi}"
        resp = await self._get(url, params={"email": UNPAYWALL_EMAIL})
        if not resp or resp.status_code != 200:
            return ""
        try:
            data = resp.json()
            oa_loc = data.get("best_oa_location") or {}
            return oa_loc.get("url_for_pdf") or oa_loc.get("url") or ""
        except Exception:
            return ""

    async def enrich_with_pdf(self, papers: list[dict]) -> list[dict]:
        """批量为已有论文列表补充 PDF URL"""
        enriched = []
        for paper in papers:
            if not paper.get("pdf_url") and paper.get("doi"):
                try:
                    pdf = await self.get_pdf_url(paper["doi"])
                    if pdf:
                        paper["pdf_url"] = pdf
                except Exception as e:
                    logger.debug(f"[Unpaywall] {paper['doi']} 查询失败: {e}")
            enriched.append(paper)
        return enriched