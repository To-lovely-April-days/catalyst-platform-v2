"""
PubMed / NCBI Entrez 爬虫
免费、高质量、化学/材料领域覆盖好
使用 E-utilities API，无需注册；配置 API Key 可提升速率限制
"""
import asyncio
import xml.etree.ElementTree as ET

import httpx
from loguru import logger

ESEARCH_URL  = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
ESUMMARY_URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi"
EFETCH_URL   = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi"


class PubMedCrawler:

    def __init__(self, api_key: str = ""):
        self._api_key = api_key

    def _base_params(self) -> dict:
        p = {"db": "pubmed"}
        if self._api_key:
            p["api_key"] = self._api_key
        return p

    async def search(self, query: str, max_results: int = 8) -> list[dict]:
        results: list[dict] = []
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                # ── Step 1: 搜索获取 PMID 列表 ──────────────────────
                p = {**self._base_params(),
                     "term":    query,
                     "retmax":  max_results,
                     "retmode": "json",
                     "sort":    "relevance"}
                resp = await client.get(ESEARCH_URL, params=p)
                if resp.status_code != 200:
                    return results
                ids: list[str] = (resp.json()
                                  .get("esearchresult", {})
                                  .get("idlist", []))
                if not ids:
                    return results

                # ── Step 2: 批量获取摘要信息 ─────────────────────────
                p2 = {**self._base_params(),
                      "id":      ",".join(ids),
                      "retmode": "json"}
                sresp = await client.get(ESUMMARY_URL, params=p2)
                if sresp.status_code != 200:
                    return results
                sdata = sresp.json().get("result", {})
                uids: list[str] = sdata.get("uids", [])

                pmid_to_idx: dict[str, int] = {}
                for uid in uids:
                    item = sdata.get(uid, {})
                    if not item or "error" in item:
                        continue
                    title = item.get("title", "")
                    if not title:
                        continue

                    authors = [
                        a.get("name", "")
                        for a in item.get("authors", [])[:5]
                    ]
                    doi = next(
                        (a["value"] for a in item.get("articleids", [])
                         if a.get("idtype") == "doi"),
                        ""
                    )
                    year = None
                    pub_date = item.get("pubdate", "")
                    if pub_date:
                        try:
                            year = int(pub_date[:4])
                        except Exception:
                            pass

                    idx = len(results)
                    results.append({
                        "doi":            doi,
                        "title":          title,
                        "authors":        authors,
                        "journal":        item.get("fulljournalname", "")
                                          or item.get("source", ""),
                        "year":           year,
                        "abstract":       "",
                        "pdf_url":        f"https://pubmed.ncbi.nlm.nih.gov/{uid}/",
                        "source":         "PubMed",
                        "pmid":           uid,
                        "citation_count": None,
                    })
                    pmid_to_idx[uid] = idx

                # ── Step 3: 取 Top-5 获取摘要 XML ───────────────────
                top_ids = ids[:min(5, len(ids))]
                p3 = {**self._base_params(),
                      "id":      ",".join(top_ids),
                      "retmode": "xml",
                      "rettype": "abstract"}
                aresp = await client.get(EFETCH_URL, params=p3)
                if aresp.status_code == 200:
                    abs_map = self._parse_abstracts_xml(aresp.text)
                    for pmid, abstract in abs_map.items():
                        idx = pmid_to_idx.get(pmid)
                        if idx is not None:
                            results[idx]["abstract"] = abstract[:600]

        except Exception as e:
            logger.warning(f"[PubMed] 搜索失败: {e}")
        return results

    @staticmethod
    def _parse_abstracts_xml(xml_text: str) -> dict[str, str]:
        abs_map: dict[str, str] = {}
        try:
            root = ET.fromstring(xml_text)
            for article in root.findall(".//PubmedArticle"):
                pmid_el = article.find(".//PMID")
                # 支持拼接多个 AbstractText 段落
                abs_texts = article.findall(".//AbstractText")
                if pmid_el is not None and abs_texts:
                    pmid = pmid_el.text or ""
                    text = " ".join(
                        (el.text or "") for el in abs_texts
                    ).strip()
                    if pmid and text:
                        abs_map[pmid] = text
        except Exception as e:
            logger.debug(f"[PubMed] XML 解析失败: {e}")
        return abs_map