"""
爬虫基类：统一重试、限速、User-Agent 轮换
"""
import asyncio
import random
import time
from typing import Optional

import httpx
from loguru import logger

try:
    from fake_useragent import UserAgent
    _ua = UserAgent()
    def random_ua() -> str:
        try:
            return _ua.random
        except Exception:
            return "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
except ImportError:
    def random_ua() -> str:
        return "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"

from config import CRAWLER_DELAY


class BaseCrawler:
    """所有爬虫的基类"""

    DEFAULT_HEADERS = {
        "Accept":          "application/json, text/html, */*",
        "Accept-Language": "en-US,en;q=0.9,zh-CN;q=0.8",
        "Accept-Encoding": "gzip, deflate, br",
        "Connection":      "keep-alive",
    }

    def __init__(self, delay: float = CRAWLER_DELAY, timeout: float = 30.0):
        self.delay   = delay
        self.timeout = timeout
        self._last_request_time: float = 0.0

    async def _throttle(self):
        """限速：距上次请求不足 delay 秒则等待"""
        elapsed = time.time() - self._last_request_time
        if elapsed < self.delay:
            await asyncio.sleep(self.delay - elapsed + random.uniform(0.1, 0.5))
        self._last_request_time = time.time()

    def _headers(self, extra: Optional[dict] = None) -> dict:
        h = {**self.DEFAULT_HEADERS, "User-Agent": random_ua()}
        if extra:
            h.update(extra)
        return h

    async def _get(self, url: str, params: dict = None,
                   headers: dict = None, retries: int = 3) -> Optional[httpx.Response]:
        """带重试的 GET 请求"""
        await self._throttle()
        hdrs = self._headers(headers)
        for attempt in range(retries):
            try:
                async with httpx.AsyncClient(
                    timeout=self.timeout,
                    follow_redirects=True,
                ) as client:
                    resp = await client.get(url, params=params, headers=hdrs)
                    if resp.status_code == 429:
                        wait = 10 * (attempt + 1)
                        logger.warning(f"[{self.__class__.__name__}] 429 限速，等待 {wait}s")
                        await asyncio.sleep(wait)
                        continue
                    return resp
            except (httpx.TimeoutException, httpx.ConnectError) as e:
                if attempt == retries - 1:
                    logger.warning(f"[{self.__class__.__name__}] 请求失败 {url}: {e}")
                    return None
                await asyncio.sleep(2 ** attempt)
        return None