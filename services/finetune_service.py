"""
模型微调服务 v2.0
使用项目真实实验数据重训练 Chemprop 预测器，修正预测偏差
"""
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from loguru import logger

from ml_models.chemprop_predictor import ChempropPredictor
from config import ML_MODEL_DIR, MIN_TRAINING_SAMPLES


class FineTuneService:

    def fine_tune(
        self,
        experiments_data: list[dict],
        model_type:    str = "rf",
        target_metric: str = "composite_score",
    ) -> dict:
        """
        使用实验数据微调预测模型
        experiments_data: 每项包含 smiles/catalyst_formula + 目标指标
        """
        # 过滤有效数据
        valid = [
            e for e in experiments_data
            if e.get(target_metric) is not None
            and e.get("smiles") or e.get("catalyst_formula")
        ]

        if len(valid) < MIN_TRAINING_SAMPLES:
            return {
                "success":         False,
                "message":         f"训练样本不足（{len(valid)} < {MIN_TRAINING_SAMPLES}）",
                "training_samples": len(valid),
                "val_r2":          None,
                "val_mae":         None,
                "model_type":      model_type,
            }

        # 准备数据
        smiles_list = [e.get("smiles") or e.get("catalyst_formula","")
                       for e in valid]
        targets     = [float(e[target_metric]) for e in valid]

        # 训练
        predictor   = ChempropPredictor(model_name=f"finetune_{target_metric}")
        use_gnn     = (model_type == "gnn")
        train_result = predictor.train(smiles_list, targets, prefer_gnn=use_gnn)

        version = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        model_path = str(ML_MODEL_DIR / f"finetune_{target_metric}.pkl")

        logger.info(
            f"[FineTune] 完成 samples={len(valid)} "
            f"R²={train_result.get('val_r2')} MAE={train_result.get('val_mae')}"
        )

        return {
            "success":          True,
            "message":          "微调完成",
            "training_samples": len(valid),
            "val_r2":           train_result.get("val_r2"),
            "val_mae":          train_result.get("val_mae"),
            "model_type":       train_result.get("model_type", model_type),
            "version":          version,
            "model_path":       model_path,
        }

    def get_prediction_improvement(
        self,
        smiles: str,
        old_predictor: ChempropPredictor,
        new_predictor: ChempropPredictor,
    ) -> dict:
        """对比新旧模型预测差异"""
        old_pred = old_predictor.predict_one(smiles)
        new_pred = new_predictor.predict_one(smiles)
        return {
            "smiles":      smiles,
            "old_prediction": old_pred,
            "new_prediction": new_pred,
            "delta":          round(new_pred - old_pred, 4),
        }


# 全局单例
finetune_service = FineTuneService()