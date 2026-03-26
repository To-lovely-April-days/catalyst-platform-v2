"""
Zenodo 开放知识库爬虫
CERN 运营，聚合大量化学/材料科学数据集 + 论文
免费使用，支持 ZENODO_API_TOKEN 提升速率
"""
import os

import httpx
from loguru import logger

ZENODO_RECORDS_URL = "https://zenodo.org/api/records"


class ZenodoCrawler:

    def __init__(self, api_token: str = ""):
        self._token = api_token or os.getenv("ZENODO_API_TOKEN", "")

    async def search(self, query: str, max_results: int = 5) -> list[dict]:
        results: list[dict] = []
        params: dict = {
            "q":       query,
            "size":    max_results,
            "sort":    "bestmatch",
            "type":    "publication",
            "subtype": "article",
        }
        if self._token:
            params["access_token"] = self._token

        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                resp = await client.get(
                    ZENODO_RECORDS_URL,
                    params=params,
                    headers={"User-Agent": "CatalystPlatform/2.0"},
                )
                if resp.status_code != 200:
                    logger.debug(f"[Zenodo] HTTP {resp.status_code}")
                    return results

                for hit in resp.json().get("hits", {}).get("hits", []):
                    meta  = hit.get("metadata", {})
                    title = (meta.get("title") or "").strip()
                    if not title:
                        continue

                    creators = meta.get("creators") or []
                    authors  = [(c.get("name") or "").strip()
                                for c in creators[:5]]

                    doi = (meta.get("doi") or hit.get("doi") or "").strip()
                    abstract = (meta.get("description") or "")[:600]

                    year = None
                    pub_date = meta.get("publication_date", "")
                    if pub_date:
                        try:
                            year = int(pub_date[:4])
                        except Exception:
                            pass

                    journal = (meta.get("journal") or {}).get("title", "")

                    # 找 PDF 直链
                    pdf_url = ""
                    for f in hit.get("files", []):
                        key = (f.get("key") or f.get("filename") or "")
                        if key.endswith(".pdf"):
                            pdf_url = (f.get("links", {}).get("self", "")
                                       or f.get("url", ""))
                            break
                    if not pdf_url:
                        pdf_url = (hit.get("links", {}).get("html", "")
                                   or hit.get("links", {}).get("self", ""))

                    results.append({
                        "doi":            doi,
                        "title":          title,
                        "authors":        authors,
                        "journal":        journal or "Zenodo",
                        "year":           year,
                        "abstract":       abstract,
                        "pdf_url":        pdf_url,
                        "source":         "Zenodo",
                        "citation_count": None,
                    })

        except Exception as e:
            logger.warning(f"[Zenodo] 搜索失败: {e}")
        return results