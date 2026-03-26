"""
CORE 开放获取聚合器爬虫
https://core.ac.uk  — 超过 2.5 亿篇开放论文
免费使用，注册可获取 API Key 以提高速率（CORE_API_KEY env var）
"""
import os

import httpx
from loguru import logger

CORE_SEARCH_URL = "https://api.core.ac.uk/v3/search/works"


class CORECrawler:

    def __init__(self, api_key: str = ""):
        self._api_key = api_key or os.getenv("CORE_API_KEY", "")

    async def search(self, query: str, max_results: int = 6) -> list[dict]:
        results: list[dict] = []
        headers = {"User-Agent": "CatalystPlatform/2.0"}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"

        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                resp = await client.get(
                    CORE_SEARCH_URL,
                    params={"q": query, "limit": max_results, "offset": 0},
                    headers=headers,
                )
                if resp.status_code == 401:
                    logger.debug("[CORE] 需要 API Key（可选），已跳过")
                    return results
                if resp.status_code != 200:
                    logger.debug(f"[CORE] HTTP {resp.status_code}")
                    return results

                for item in resp.json().get("results", []):
                    title = (item.get("title") or "").strip()
                    if not title:
                        continue

                    authors = [
                        (a.get("name") or "").strip()
                        for a in (item.get("authors") or [])[:5]
                    ]
                    doi      = (item.get("doi") or "").strip()
                    abstract = (item.get("abstract") or "")[:600]
                    year     = item.get("yearPublished")

                    # 期刊名
                    journal = (item.get("publisher") or "")
                    journals_list = item.get("journals") or []
                    if journals_list:
                        journal = journals_list[0].get("title", "") or journal

                    # PDF 链接
                    pdf_url = (item.get("downloadUrl") or "")
                    if not pdf_url:
                        pdf_list = item.get("sourceFulltextUrls") or []
                        pdf_url = pdf_list[0] if pdf_list else ""

                    results.append({
                        "doi":            doi,
                        "title":          title,
                        "authors":        authors,
                        "journal":        journal,
                        "year":           year,
                        "abstract":       abstract,
                        "pdf_url":        pdf_url,
                        "source":         "CORE",
                        "citation_count": None,
                    })

        except Exception as e:
            logger.warning(f"[CORE] 搜索失败: {e}")
        return results