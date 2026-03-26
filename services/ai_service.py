"""
AI 推理服务 v2.0
支持：
  1. DeepSeek-R1（官方 API，有 Key 时优先使用）
  2. Ollama 本地模型（无 Key 时使用，自动降级 /api/generate）
自动切换，对外接口统一
"""
import json
import re
import asyncio
from typing import AsyncGenerator, Optional

import httpx
from loguru import logger

from config import (
    OLLAMA_BASE_URL, OLLAMA_MODEL,
    DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL, DEEPSEEK_MODEL,
    USE_DEEPSEEK,
)


class AIService:

    def __init__(self):
        self.ollama_url   = OLLAMA_BASE_URL
        self.ollama_model = OLLAMA_MODEL
        self.ds_api_key   = DEEPSEEK_API_KEY
        self.ds_base_url  = DEEPSEEK_BASE_URL
        self.ds_model     = DEEPSEEK_MODEL
        self._use_deepseek = USE_DEEPSEEK

    @property
    def model(self) -> str:
        return self.ds_model if self._use_deepseek else self.ollama_model

    @property
    def engine(self) -> str:
        return "deepseek" if self._use_deepseek else "ollama"

    # ══════════════════════════════════════════
    # 统一生成接口
    # ══════════════════════════════════════════
    async def generate(self, prompt: str, system_prompt: str = "",
                       temperature: float = 0.3) -> dict:
        if self._use_deepseek:
            try:
                return await self._deepseek_generate(
                    prompt, system_prompt, temperature)
            except Exception as e:
                logger.warning(f"[AI] DeepSeek 失败，降级到 Ollama: {e}")

        return await self._ollama_generate(prompt, system_prompt, temperature)

    # ══════════════════════════════════════════
    # 统一流式接口
    # ══════════════════════════════════════════
    async def generate_stream(
        self, prompt: str, system_prompt: str = "",
        temperature: float = 0.3
    ) -> AsyncGenerator[str, None]:
        if self._use_deepseek:
            try:
                async for token in self._deepseek_stream(
                    prompt, system_prompt, temperature
                ):
                    yield token
                return
            except Exception as e:
                logger.warning(f"[AI] DeepSeek stream 失败，降级到 Ollama: {e}")

        async for token in self._ollama_stream(
            prompt, system_prompt, temperature
        ):
            yield token

    # ══════════════════════════════════════════
    # DeepSeek 实现
    # ══════════════════════════════════════════
    async def _deepseek_generate(self, prompt: str,
                                  system_prompt: str,
                                  temperature: float) -> dict:
        messages = self._build_messages(prompt, system_prompt)
        async with httpx.AsyncClient(timeout=300.0) as client:
            resp = await client.post(
                f"{self.ds_base_url}/chat/completions",
                headers={
                    "Authorization": f"Bearer {self.ds_api_key}",
                    "Content-Type":  "application/json",
                },
                json={
                    "model":       self.ds_model,
                    "messages":    messages,
                    "temperature": temperature,
                    "max_tokens":  8192,
                    "stream":      False,
                },
            )
            resp.raise_for_status()
            data    = resp.json()
            choice  = data["choices"][0]["message"]
            content = choice.get("content", "")
            thinking = choice.get("reasoning_content", "")
            if not thinking:
                thinking, content = self._parse_thinking(content)
            return {"response": content, "thinking": thinking, "engine": "deepseek"}

    async def _deepseek_stream(self, prompt: str,
                                system_prompt: str,
                                temperature: float) -> AsyncGenerator[str, None]:
        messages = self._build_messages(prompt, system_prompt)
        async with httpx.AsyncClient(timeout=300.0) as client:
            async with client.stream(
                "POST",
                f"{self.ds_base_url}/chat/completions",
                headers={
                    "Authorization": f"Bearer {self.ds_api_key}",
                    "Content-Type":  "application/json",
                },
                json={
                    "model":       self.ds_model,
                    "messages":    messages,
                    "temperature": temperature,
                    "max_tokens":  8192,
                    "stream":      True,
                },
            ) as resp:
                async for line in resp.aiter_lines():
                    if not line.startswith("data: "):
                        continue
                    raw = line[6:].strip()
                    if raw == "[DONE]":
                        break
                    try:
                        chunk = json.loads(raw)
                        delta = chunk["choices"][0]["delta"]
                        token = (delta.get("reasoning_content")
                                 or delta.get("content") or "")
                        if token:
                            yield token
                    except (json.JSONDecodeError, KeyError, IndexError):
                        continue

    # ══════════════════════════════════════════
    # Ollama 实现（自动降级 /api/generate）
    # ══════════════════════════════════════════
    async def _ollama_generate(self, prompt: str,
                                system_prompt: str,
                                temperature: float) -> dict:
        """先试 /api/chat，404 则降级到 /api/generate"""
        try:
            messages = self._build_messages(prompt, system_prompt)
            async with httpx.AsyncClient(timeout=300.0) as client:
                resp = await client.post(
                    f"{self.ollama_url}/api/chat",
                    json={
                        "model":    self.ollama_model,
                        "messages": messages,
                        "stream":   False,
                        "options":  {"temperature": temperature,
                                     "num_predict": 4096},
                    },
                )
                if resp.status_code == 404:
                    raise ValueError("chat_not_supported")
                resp.raise_for_status()
                content = resp.json().get("message", {}).get("content", "")
                thinking, answer = self._parse_thinking(content)
                return {"response": answer, "thinking": thinking,
                        "engine": "ollama"}

        except (ValueError, httpx.HTTPStatusError) as e:
            logger.info(f"[AI] /api/chat 不可用({e})，降级到 /api/generate")
            return await self._ollama_generate_legacy(
                prompt, system_prompt, temperature)

    async def _ollama_generate_legacy(self, prompt: str,
                                       system_prompt: str,
                                       temperature: float) -> dict:
        """/api/generate 兼容旧版 Ollama"""
        full = f"{system_prompt}\n\n{prompt}" if system_prompt else prompt
        async with httpx.AsyncClient(timeout=300.0) as client:
            resp = await client.post(
                f"{self.ollama_url}/api/generate",
                json={
                    "model":   self.ollama_model,
                    "prompt":  full,
                    "stream":  False,
                    "options": {"temperature": temperature,
                                "num_predict": 4096},
                },
            )
            resp.raise_for_status()
            content = resp.json().get("response", "")
        thinking, answer = self._parse_thinking(content)
        return {"response": answer, "thinking": thinking, "engine": "ollama"}

    async def _ollama_stream(self, prompt: str,
                              system_prompt: str,
                              temperature: float) -> AsyncGenerator[str, None]:
        """先试 /api/chat stream，404 则降级到 /api/generate stream"""
        # ── 尝试 /api/chat ────────────────────────────────────────
        use_legacy = False
        try:
            messages = self._build_messages(prompt, system_prompt)
            async with httpx.AsyncClient(timeout=300.0) as client:
                async with client.stream(
                    "POST",
                    f"{self.ollama_url}/api/chat",
                    json={
                        "model":    self.ollama_model,
                        "messages": messages,
                        "stream":   True,
                        "options":  {"temperature": temperature,
                                     "num_predict": 4096},
                    },
                ) as resp:
                    if resp.status_code == 404:
                        use_legacy = True
                    else:
                        resp.raise_for_status()
                        async for line in resp.aiter_lines():
                            if not line.strip():
                                continue
                            try:
                                data  = json.loads(line)
                                token = data.get("message", {}).get("content", "")
                                if token:
                                    yield token
                            except json.JSONDecodeError:
                                continue
                        return   # /api/chat 正常结束

        except httpx.HTTPStatusError:
            use_legacy = True

        # ── 降级到 /api/generate stream ───────────────────────────
        if use_legacy:
            logger.info("[AI] stream 降级到 /api/generate")
            full = f"{system_prompt}\n\n{prompt}" if system_prompt else prompt
            async with httpx.AsyncClient(timeout=300.0) as client:
                async with client.stream(
                    "POST",
                    f"{self.ollama_url}/api/generate",
                    json={
                        "model":   self.ollama_model,
                        "prompt":  full,
                        "stream":  True,
                        "options": {"temperature": temperature,
                                    "num_predict": 4096},
                    },
                ) as resp:
                    resp.raise_for_status()
                    async for line in resp.aiter_lines():
                        if not line.strip():
                            continue
                        try:
                            data  = json.loads(line)
                            token = data.get("response", "")
                            if token:
                                yield token
                        except json.JSONDecodeError:
                            continue

    # ══════════════════════════════════════════
    # 工具方法
    # ══════════════════════════════════════════
    @staticmethod
    def _build_messages(prompt: str, system_prompt: str) -> list[dict]:
        msgs = []
        if system_prompt:
            msgs.append({"role": "system", "content": system_prompt})
        msgs.append({"role": "user", "content": prompt})
        return msgs

    @staticmethod
    def _parse_thinking(content: str) -> tuple[str, str]:
        thinking = ""
        answer   = content
        if "<think>" in content and "</think>" in content:
            s = content.index("<think>") + 7
            e = content.index("</think>")
            thinking = content[s:e].strip()
            answer   = content[e + len("</think>"):].strip()
        return thinking, answer

    # ══════════════════════════════════════════
    # Prompt 构建方法（与原版完全一致）
    # ══════════════════════════════════════════
    def build_auto_constraints_prompt(
        self,
        catalyst_formula:   str,
        monomer_formulas:   list,
        literature_context: str,
    ) -> tuple[str, str]:
        system = """你是烯烃聚合催化剂领域的实验设计专家。
请从以下文献信息中提取该催化剂体系的典型实验条件，并以 JSON 格式输出建议的 DOE 参数范围。

<think>
分析文献中提到的温度、压力、溶剂、催化剂/助催化剂配比、反应时间等关键参数，
判断该催化剂体系的活性温度窗口、最适浓度范围。
</think>

严格按如下 JSON 格式输出，不要有多余文字：
```json
{
  "catalyst_ratio": {"min": 0.001, "max": 0.1, "step": 0.001, "reason": ""},
  "concentration":  {"min": 0.01,  "max": 1.0,  "step": 0.01,  "reason": ""},
  "temperature":    {"min": 20.0,  "max": 120.0, "step": 5.0,  "reason": ""},
  "reaction_time":  {"min": 5.0,   "max": 240.0, "step": 5.0,  "reason": ""},
  "confidence":     "high/medium/low",
  "key_findings":   ["文献发现1", "文献发现2"]
}
```"""
        user = f"""催化剂: {catalyst_formula}
单体: {', '.join(monomer_formulas)}

文献参考资料：
{literature_context}

请基于以上文献，推荐合适的 DOE 参数范围。"""
        return system, user

    def build_doe_analysis_prompt(
        self,
        project_info:        dict,
        constraints:         dict,
        previous_results:    list = None,
        literature_context:  str  = "",
        ai_auto_constraints: bool = False,
    ) -> tuple[str, str]:
        lit_hint = (
            "\n5. 结合文献报道的典型操作条件，判断当前约束是否合理\n"
            "6. 如文献揭示了参数敏感区间，优先在该区间安排更密集的实验点\n"
            if literature_context else
            "\n5. 根据催化剂类型经验推断参数敏感度\n"
        )
        auto_hint = (
            "\n7. 你已被授权自主调整参数约束范围——如发现当前约束不合理，"
            "请在 revised_constraints 中输出修订后的范围\n"
            if ai_auto_constraints else ""
        )
        system = f"""你是催化反应实验设计(DOE)专家AI。

<think>
1. 分析参数空间与各因子的物理化学意义
2. 考虑参数之间的交互作用
3. 确定重点探索区域
4. 如果有历史数据，分析趋势并调整策略{lit_hint}{auto_hint}
</think>

用 JSON 格式输出分析：
```json
{{
  "analysis": "整体分析",
  "literature_insights": [{{"finding":"","implication":""}}],
  "focus_regions": [{{"param":"","suggested_range":[0,1],"reason":""}}],
  "interaction_effects": [""],
  "strategy": "建议",
  "revised_constraints": {{}}
}}
```"""
        user = f"""催化剂: {project_info.get('catalyst_formula', '')}
单体: {', '.join(project_info.get('monomer_formulas', []))}
助催化剂: {project_info.get('cocatalyst_formula', '')}

DOE 参数约束:
- 催化剂配比: {constraints.get('catalyst_ratio', {})}
- 浓度: {constraints.get('concentration', {})}
- 温度: {constraints.get('temperature', {})}
- 反应时间: {constraints.get('reaction_time', {})}

评分目标: ≥ {project_info.get('score_target', 0.8)}
评分权重: {project_info.get('score_weights', {})}"""

        if previous_results:
            user += "\n\n历史实验结果（最近20条）:\n"
            for r in previous_results[-20:]:
                user += (
                    f"  配比={r['catalyst_ratio']}, 浓度={r['concentration']}, "
                    f"温度={r['temperature']}, 时间={r['reaction_time']} "
                    f"→ 得分={r.get('composite_score','N/A')}\n"
                )
        if literature_context:
            user += f"\n\n【文献参考】\n{literature_context}"
        else:
            user += "\n\n【文献参考】无，请基于经验设计。"
        return system, user

    def build_synthesis_prompt(self, formula: str,
                                literature_context: str = "") -> tuple[str, str]:
        system = """你是有机金属催化剂合成专家。
请基于催化剂分子式和文献，提供详细合成路线和工艺参数。

<think>
1. 分析催化剂结构
2. 确定合成策略（配体合成→金属化→活化）
3. 考虑关键步骤、注意事项、常见问题
</think>

以 JSON 格式输出：
```json
{
  "catalyst_name": "",
  "catalyst_type": "",
  "synthesis_steps": [
    {
      "step": 1, "name": "", "description": "",
      "reagents": [], "solvent": "",
      "temperature": "", "time": "",
      "atmosphere": "N2/Ar", "notes": ""
    }
  ],
  "process_params": {
    "overall_yield": "",
    "key_conditions": [],
    "purification": "",
    "characterization": []
  }
}
```"""
        user = f"请提供催化剂 {formula} 的合成路线。"
        if literature_context:
            user += f"\n\n参考文献:\n{literature_context}"
        return system, user

    def build_result_analysis_prompt(self, project_info: dict,
                                      results: list) -> tuple[str, str]:
        system = """你是催化反应数据分析专家。

<think>
1. 数据趋势分析
2. 最优条件识别
3. 参数敏感度
4. 下一步优化方向
</think>

以 JSON 格式输出：
```json
{
  "best_conditions": {"catalyst_ratio":0,"concentration":0,"temperature":0,"reaction_time":0,"score":0},
  "trends": [{"param":"","effect":"","sensitivity":"高/中/低"}],
  "recommendations": [],
  "next_focus": {
    "catalyst_ratio":[0,1],"concentration":[0,1],
    "temperature":[0,1],"reaction_time":[0,1]
  },
  "confidence": "高/中/低"
}
```"""
        user = (f"催化剂: {project_info.get('catalyst_formula','')}\n"
                f"目标: ≥{project_info.get('score_target',0.8)}\n\n实验结果:\n")
        for r in results:
            user += (
                f"  #{r.get('index','?')}: 配比={r['catalyst_ratio']:.4f}, "
                f"浓度={r['concentration']:.3f}, 温度={r['temperature']:.1f}°C, "
                f"时间={r['reaction_time']:.0f}min "
                f"→ 转化率={r.get('conversion','N/A')}, "
                f"PDI={r.get('mw_distribution','N/A')}, "
                f"综合={r.get('composite_score','N/A')}\n"
            )
        return system, user


# 全局单例
ai_service = AIService()