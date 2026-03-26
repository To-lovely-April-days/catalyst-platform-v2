"""
ChemRxiv 化学预印本爬虫
Cambridge Open Engage 公开 API，无需 Key
"""
import httpx
from loguru import logger

CHEMRXIV_API = "https://chemrxiv.org/engage/chemrxiv/public-api/v1/items"


class ChemRxivCrawler:

    async def search(self, query: str, max_results: int = 6) -> list[dict]:
        results: list[dict] = []
        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                resp = await client.get(
                    CHEMRXIV_API,
                    params={
                        "term":  query,
                        "limit": max_results,
                        "skip":  0,
                        "sort":  "score_desc",
                    },
                    headers={"User-Agent": "CatalystPlatform/2.0"},
                )
                if resp.status_code != 200:
                    logger.debug(f"[ChemRxiv] HTTP {resp.status_code}")
                    return results

                for hit in resp.json().get("itemHits", []):
                    item = hit.get("item", {})
                    title = item.get("title", "").strip()
                    if not title:
                        continue

                    authors = [
                        f"{a.get('firstName','')} {a.get('lastName','')}".strip()
                        for a in item.get("authors", [])[:5]
                    ]
                    doi      = item.get("doi", "")
                    abstract = (item.get("abstract") or "")[:600]

                    year = None
                    pub_date = item.get("publishedDate", "")
                    if pub_date:
                        try:
                            year = int(pub_date[:4])
                        except Exception:
                            pass

                    # PDF 直链
                    pdf_url = ""
                    asset = item.get("asset") or {}
                    original = asset.get("original") or {}
                    pdf_url = original.get("url", "")
                    if not pdf_url:
                        for f in item.get("files", []):
                            if (f.get("mimeType", "") == "application/pdf"
                                    or f.get("name", "").endswith(".pdf")):
                                pdf_url = f.get("url", "")
                                break

                    results.append({
                        "doi":            doi,
                        "title":          title,
                        "authors":        authors,
                        "journal":        "ChemRxiv (Preprint)",
                        "year":           year,
                        "abstract":       abstract,
                        "pdf_url":        pdf_url,
                        "source":         "ChemRxiv",
                        "citation_count": None,
                    })

        except Exception as e:
            logger.warning(f"[ChemRxiv] 搜索失败: {e}")
        return results