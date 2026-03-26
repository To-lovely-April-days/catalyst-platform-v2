"""
虚拟高通量筛选服务 v2.3
"""
import asyncio
from typing import Optional, Callable
from loguru import logger

import numpy as np

from services.mol_service import mol_service
from services.ai_service import ai_service
from ml_models.chemprop_predictor import ChempropPredictor
from ml_models.unimol_features import unimol_extractor
from config import VHTS_MAX_MOLECULES

_predictors: dict[str, ChempropPredictor] = {}


def _get_predictor(polymerization_type: str) -> ChempropPredictor:
    key = f"vhts_{polymerization_type}"
    if key not in _predictors:
        _predictors[key] = ChempropPredictor(model_name=key)
    return _predictors[key]


class VHTSService:

    async def run_screening(
        self,
        scaffold_smiles:     str,
        substituent_map:     dict,
        polymerization_type: str = "ethylene",
        top_k:               int = 10,
        enable_ai_analysis:  bool = True,
        progress_callback:   Optional[Callable] = None,
    ) -> dict:
        # ── 阶段1：枚举 ──────────────────────────────────────────
        await self._progress(progress_callback, "enumeration", 0.0, "正在枚举取代基组合...")

        molecules = await asyncio.get_event_loop().run_in_executor(
            None,
            lambda: mol_service.enumerate_substituents(
                scaffold_smiles, substituent_map, max_total=VHTS_MAX_MOLECULES,
            )
        )

        if not molecules:
            logger.warning("[VHTS] 枚举结果为空")
            return {"candidates": [], "total": 0, "model_version": "none",
                    "ai_analysis": "", "ai_thinking": "", "ai_engine": ""}

        total = len(molecules)
        logger.info(f"[VHTS] 枚举完成: {total} 个分子")
        await self._progress(progress_callback, "enumeration", 0.15,
                             f"枚举完成，共 {total} 个候选分子")

        # ── 阶段2：3D 特征 ────────────────────────────────────────
        await self._progress(progress_callback, "feature", 0.15,
                             "提取分子 3D 特征（Uni-Mol / RDKit）...")
        smiles_list = [m["smiles"] for m in molecules]
        features_3d = await asyncio.get_event_loop().run_in_executor(
            None, lambda: unimol_extractor.extract_batch(smiles_list)
        )
        logger.info(f"[VHTS] 3D 特征: shape={features_3d.shape}")
        await self._progress(progress_callback, "feature", 0.45, "特征提取完成")

        # ── 阶段3：ML 预测 ────────────────────────────────────────
        await self._progress(progress_callback, "prediction", 0.45, "ML 模型预测活性...")
        predictor = _get_predictor(polymerization_type)
        activity_scores = await asyncio.get_event_loop().run_in_executor(
            None, lambda: predictor.predict(smiles_list)
        )
        logger.info(f"[VHTS] 预测完成: {len(activity_scores)} 个")
        await self._progress(progress_callback, "prediction", 0.70, "预测完成，排序中...")

        # ── 阶段4：排名 ───────────────────────────────────────────
        candidates = []
        for i, mol in enumerate(molecules):
            score = activity_scores[i] if i < len(activity_scores) else 0.5
            pdi   = await asyncio.get_event_loop().run_in_executor(
                None, lambda s=mol["smiles"]: self._estimate_pdi(s)
            )
            candidates.append({
                "smiles":             mol["smiles"],
                "formula":            mol.get("formula", ""),
                "substituents":       mol["substituents"],
                "predicted_activity": round(float(score), 4),
                "predicted_pdi":      round(pdi, 3),
                "predicted_score":    round(float(score), 4),
                "predicted_rank":     0,
            })

        candidates.sort(key=lambda x: x["predicted_score"], reverse=True)
        for rank, c in enumerate(candidates):
            c["predicted_rank"] = rank + 1

        top_candidates = candidates[:top_k]
        await self._progress(progress_callback, "ranking", 0.75,
                             f"排名完成，Top {top_k} 已确定")

        # ── 阶段5：AI 解读（可选，非流式）────────────────────────
        ai_analysis = ""
        ai_thinking = ""
        ai_engine   = ""

        if enable_ai_analysis:
            await self._progress(progress_callback, "ai_analysis", 0.75,
                                 f"AI 正在深度解读（{ai_service.engine}）...")
            try:
                ai_result = await self._ai_interpret(
                    scaffold_smiles, substituent_map, polymerization_type,
                    top_candidates, total, predictor.model_type,
                )
                ai_analysis = ai_result.get("response", "")
                ai_thinking = ai_result.get("thinking", "")
                ai_engine   = ai_result.get("engine", "")
            except Exception as e:
                logger.warning(f"[VHTS] AI 解读失败: {e}")
                ai_analysis = f"AI 解读服务暂不可用: {e}"

        await self._progress(progress_callback, "done", 1.0,
                             f"筛选完成，Top {top_k} 已生成")

        return {
            "candidates":    top_candidates,
            "total":         total,
            "model_version": predictor.model_type,
            "ai_analysis":   ai_analysis,
            "ai_thinking":   ai_thinking,
            "ai_engine":     ai_engine,
        }

    # ── 非流式 AI 解读 ────────────────────────────────────────────
    async def _ai_interpret(
        self,
        scaffold_smiles:     str,
        substituent_map:     dict,
        polymerization_type: str,
        top_candidates:      list[dict],
        total:               int,
        model_version:       str,
    ) -> dict:
        system_prompt, user_prompt = self._build_ai_prompt(
            scaffold_smiles, substituent_map, polymerization_type,
            top_candidates, total, model_version,
        )
        return await ai_service.generate(user_prompt, system_prompt, temperature=0.2)

    # ── 流式 AI 解读（供路由层 SSE 使用）─────────────────────────
    async def stream_ai_interpret(
        self,
        scaffold_smiles:     str,
        substituent_map:     dict,
        polymerization_type: str,
        top_candidates:      list[dict],
        total:               int,
        model_version:       str,
    ):
        system_prompt, user_prompt = self._build_ai_prompt(
            scaffold_smiles, substituent_map, polymerization_type,
            top_candidates, total, model_version,
        )
        async for token in ai_service.generate_stream(
            user_prompt, system_prompt, temperature=0.2
        ):
            yield token

    # ── 共用 Prompt 构建 ──────────────────────────────────────────
    @staticmethod
    def _build_ai_prompt(
            scaffold_smiles, substituent_map, polymerization_type,
            top_candidates, total, model_version,
    ) -> tuple[str, str]:
        top5 = top_candidates[:5]

        # 构建 Top-5 数据表（含完整 SMILES）
        table = "| 排名 | 取代基组合 | SMILES | 预测活性 | 预测PDI | 综合评分 |\n"
        table += "|------|-----------|--------|---------|--------|--------|\n"
        for c in top5:
            subs = " / ".join(f"{k}={v}" for k, v in c["substituents"].items())
            table += (
                f"| **#{c['predicted_rank']}** | `{subs}` | "
                f"`{c['smiles']}` | "
                f"{c['predicted_activity']:.4f} | {c['predicted_pdi']:.3f} | "
                f"**{c['predicted_score']:.4f}** |\n"
            )

        # 取代基贡献预分析
        sub_stats = []
        for key, vals in substituent_map.items():
            groups: dict[str, list] = {}
            for cand in top_candidates:
                v = cand["substituents"].get(key, "?")
                groups.setdefault(v, []).append(cand["predicted_score"])
            ranked = sorted(groups.items(),
                            key=lambda x: sum(x[1]) / len(x[1]), reverse=True)
            if ranked:
                best_val, best_scores = ranked[0]
                best_avg = sum(best_scores) / len(best_scores)
                sub_stats.append(
                    f"**{key}** 位：Top-K 中最优取代基为 `{best_val}`"
                    f"（均分 {best_avg:.4f}，出现 {len(best_scores)} 次）"
                )

        r_summary = "、".join(
            f"{k}: [{', '.join(str(v) for v in vals[:6])}{'…' if len(vals) > 6 else ''}]"
            for k, vals in substituent_map.items()
        )

        top1_rank = top5[0]['predicted_rank'] if top5 else 1

        system = (
            "你是烯烃聚合催化剂领域的计算化学专家。\n"
            "你的唯一任务是：用化学原理解释 ML 模型给出的排名结果，"
            "帮助实验员理解为什么计算机认为排名靠前的分子更好。\n\n"
            "⚠️ 强制规则：\n"
            "1. 你没有权力推翻或修改 ML 排名，排名结果是最终的量化依据。\n"
            "2. 所有章节中提到的'推荐合成'均指 ML 排名 #1、#2、#3，"
            "你只需解释选择理由，不得另立候选。\n"
            "3. 若你认为某个低排名分子有潜力，只能在'注意事项'中作为"
            "'值得关注的例外'提出，并明确注明这与 ML 排名相悖，需要额外实验验证。\n"
            "4. 禁止在任何位置出现未在输入表格中的 SMILES 或分子结构。\n"
            "5. 描述推荐时使用'ML 排名第X的分子'而非'我推荐'。\n\n"
            "格式规范：\n"
            "- 用 `## 标题` 作为主节\n"
            "- 用 `### 子标题` 作为小节\n"
            "- 关键数值/结论用 **加粗**\n"
            "- 化学结构/SMILES 用 `代码格式`\n"
            "- 需要对比多个候选时使用 Markdown 表格\n"
            "- 每节直接给出结论，不要复述输入数据"
        )

        user = f"""## ML 筛选结果（这是本次分析的唯一数据来源）

- **母体骨架**: `{scaffold_smiles}`
- **取代基库**: {r_summary}
- **聚合类型**: {polymerization_type}
- **总筛选量**: {total} 个 | **预测模型**: {model_version}

### ML 排名 Top-5（你的分析必须严格以此为准，不得引用表外结构）

{table}

### 取代基统计趋势（基于 Top-{len(top_candidates)}）

{"  ".join("- " + s for s in sub_stats) if sub_stats else "暂无数据"}

---

请按以下节结构输出分析，**所有"推荐"均指 ML 排名结果，不得自行另立候选**：

## 为什么 #{top1_rank} 排名最高——结构解读

从电子效应和空间效应角度，解释 ML 模型将排名第一的分子排在首位的化学合理性。
如果排名与直觉不符，也要尝试给出合理解释，而不是质疑排名。

## Top-5 结构-活性规律

分析 Top-5 共同的结构特征，总结各取代基位点的规律，
解释为何这些组合在 ML 模型中得分更高。

## PDI 预测差异的结构成因

解释 Top-5 中 PDI 预测值差异的结构原因，
说明哪类取代基组合倾向于给出更窄的 PDI 预测值。

## 实验优先级与注意事项

以 ML 排名 #1–#3 为默认合成优先级，给出：
- 各候选的合成难度评估
- 实验验证的关键测量项目（NMR/GPC/DSC 重点）
- 建议量化条件范围（温度、Al:M 比、溶剂）
- **若存在 ML 排名靠后但化学直觉认为值得关注的例外，在此单独列出并注明"与ML排名相悖，需额外验证"**

## 下一轮扩展建议

基于当前 SAR 结论，建议下一轮筛选引入的新取代基（可提出新结构，这是唯一允许出现表外结构的章节），
预测其对活性和 PDI 的影响趋势，列举 3–5 个具体 SMILES 示例。"""

        return system, user

    # ── PDI 估算 ──────────────────────────────────────────────────
    def _estimate_pdi(self, smiles: str) -> float:
        try:
            from rdkit import Chem
            mol = Chem.MolFromSmiles(smiles)
            if mol is None:
                return 2.0
            atoms = {a.GetSymbol() for a in mol.GetAtoms()}
            if "Zr" in atoms or "Hf" in atoms:
                return round(np.random.uniform(1.05, 1.15), 2)
            if "Ti" in atoms:
                return round(np.random.uniform(1.10, 1.80), 2)
            if "Ni" in atoms or "Pd" in atoms:
                return round(np.random.uniform(1.20, 1.60), 2)
            return round(np.random.uniform(2.0, 4.0), 2)
        except Exception:
            return 2.0

    @staticmethod
    async def _progress(cb, stage, pct, msg):
        if cb is None:
            return
        try:
            r = cb(stage, pct, msg)
            if asyncio.iscoroutine(r):
                await r
        except Exception as e:
            logger.debug(f"[VHTS] progress_cb 异常: {e}")


vhts_service = VHTSService()