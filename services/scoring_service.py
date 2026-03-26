"""
评分服务 v2.0（与 v1 兼容）
"""
from config import DEFAULT_SCORE_WEIGHTS


class ScoringService:

    def extract_metrics(self, detection_data: dict) -> dict:
        metrics = {"conversion": None, "selectivity": None,
                   "mw_distribution": None, "activity": None}

        # 转化率
        if "conversion" in detection_data:
            metrics["conversion"] = self._norm(detection_data["conversion"], 0, 100)
        elif "nmr" in detection_data:
            nmr = detection_data["nmr"]
            if "monomer_conversion" in nmr:
                metrics["conversion"] = self._norm(nmr["monomer_conversion"], 0, 100)
            elif "residual_monomer_pct" in nmr:
                metrics["conversion"] = 1.0 - nmr["residual_monomer_pct"] / 100.0

        # 选择性
        if "selectivity" in detection_data:
            metrics["selectivity"] = self._norm(detection_data["selectivity"], 0, 100)
        elif "nmr" in detection_data and "selectivity" in detection_data["nmr"]:
            metrics["selectivity"] = self._norm(detection_data["nmr"]["selectivity"], 0, 100)
        elif "gc" in detection_data and "target_product_pct" in detection_data["gc"]:
            metrics["selectivity"] = self._norm(detection_data["gc"]["target_product_pct"], 0, 100)

        # PDI
        if "mw_distribution" in detection_data:
            metrics["mw_distribution"] = detection_data["mw_distribution"]
        elif "gpc" in detection_data:
            gpc = detection_data["gpc"]
            if "pdi" in gpc:
                metrics["mw_distribution"] = gpc["pdi"]
            elif "mw" in gpc and "mn" in gpc and gpc["mn"] > 0:
                metrics["mw_distribution"] = gpc["mw"] / gpc["mn"]

        # 催化活性
        if "activity" in detection_data:
            metrics["activity"] = self._norm(detection_data["activity"], 0, 10000)
        elif "yield_g" in detection_data:
            cat = detection_data.get("catalyst_amount_mmol", 1)
            t   = detection_data.get("reaction_time_h", 1)
            if cat > 0 and t > 0:
                act = detection_data["yield_g"] / (cat * t)
                metrics["activity"] = self._norm(act, 0, 5000)

        return metrics

    def calculate_composite_score(self, metrics: dict,
                                   weights: dict = None) -> float:
        if weights is None:
            weights = DEFAULT_SCORE_WEIGHTS
        total_w, score = 0, 0

        if metrics.get("conversion") is not None:
            w = weights.get("conversion", 0.3)
            score += w * metrics["conversion"]; total_w += w

        if metrics.get("selectivity") is not None:
            w = weights.get("selectivity", 0.25)
            score += w * metrics["selectivity"]; total_w += w

        if metrics.get("mw_distribution") is not None:
            w   = weights.get("mw_distribution", 0.2)
            pdi = max(metrics["mw_distribution"], 0.1)
            score += w * min(1.0, 1.0 / pdi); total_w += w

        if metrics.get("activity") is not None:
            w = weights.get("activity", 0.25)
            score += w * metrics["activity"]; total_w += w

        return round(score / total_w, 4) if total_w > 0 else 0.0

    @staticmethod
    def _norm(value: float, lo: float, hi: float) -> float:
        if hi <= lo:
            return 0.0
        return max(0.0, min(1.0, (value - lo) / (hi - lo)))


scoring_service = ScoringService()