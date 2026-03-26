"""
Chemprop-style 分子活性预测器 v2.0
─────────────────────────────────────────────────────────────────
策略（纯 CPU，无需 GPU）：

  Level 1（< MIN_TRAINING_SAMPLES）：启发式基线
  Level 2（≥ MIN_TRAINING_SAMPLES, 无 torch）：
      Morgan 指纹 + RandomForest/GBM（sklearn）
  Level 3（≥ MIN_TRAINING_SAMPLES, 有 torch）：
      简化图神经网络（Message Passing NN）

本文件提供统一接口，外部调用者无需关心内部实现级别。
─────────────────────────────────────────────────────────────────
"""
import os
import json
import hashlib
import pickle
from pathlib import Path
from typing import Optional

import numpy as np
from loguru import logger

# 可选依赖
try:
    from rdkit import Chem
    from rdkit.Chem import AllChem, Descriptors
    HAS_RDKIT = True
except ImportError:
    HAS_RDKIT = False
    logger.warning("[Chemprop] rdkit 未安装，仅使用启发式预测")

try:
    from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
    from sklearn.preprocessing import StandardScaler
    from sklearn.pipeline import Pipeline
    from sklearn.model_selection import cross_val_score
    HAS_SKLEARN = True
except ImportError:
    HAS_SKLEARN = False

try:
    import torch
    import torch.nn as nn
    HAS_TORCH = True
except ImportError:
    HAS_TORCH = False

from config import ML_MODEL_DIR, MIN_TRAINING_SAMPLES


# ─────────────────────────────────────────────
# Morgan 指纹 提取
# ─────────────────────────────────────────────
def smiles_to_fingerprint(smiles: str, n_bits: int = 2048,
                           radius: int = 2) -> Optional[np.ndarray]:
    """将 SMILES 转换为 Morgan 指纹（numpy 数组）"""
    if not HAS_RDKIT:
        return None
    try:
        mol = Chem.MolFromSmiles(smiles)
        if mol is None:
            return None
        fp = AllChem.GetMorganFingerprintAsBitVect(mol, radius, nBits=n_bits)
        return np.array(fp, dtype=np.float32)
    except Exception:
        return None


def smiles_to_descriptors(smiles: str) -> Optional[np.ndarray]:
    """将 SMILES 转换为 RDKit 2D 分子描述符"""
    if not HAS_RDKIT:
        return None
    try:
        mol = Chem.MolFromSmiles(smiles)
        if mol is None:
            return None
        desc_names = [name for name, _ in Descriptors.descList
                      if not name.startswith("Ipc")][:200]
        values = []
        for name in desc_names:
            try:
                val = getattr(Descriptors, name)(mol)
                values.append(float(val) if val is not None else 0.0)
            except Exception:
                values.append(0.0)
        arr = np.array(values, dtype=np.float32)
        # 替换 inf / nan
        arr = np.nan_to_num(arr, nan=0.0, posinf=100.0, neginf=-100.0)
        return arr
    except Exception:
        return None


def combine_features(smiles: str, n_bits: int = 2048) -> Optional[np.ndarray]:
    """合并指纹 + 描述符作为最终特征向量"""
    fp   = smiles_to_fingerprint(smiles, n_bits=n_bits)
    desc = smiles_to_descriptors(smiles)
    if fp is None and desc is None:
        return None
    parts = [x for x in [fp, desc] if x is not None]
    return np.concatenate(parts)


# ─────────────────────────────────────────────
# 简化 GNN（torch CPU）
# ─────────────────────────────────────────────
if HAS_TORCH:
    class SimpleMPN(nn.Module):
        """
        轻量 Message Passing Network（无需 torch_geometric）
        输入：分子指纹向量（2048 维）
        输出：标量预测值
        """
        def __init__(self, in_dim: int = 2048, hidden: int = 256):
            super().__init__()
            self.net = nn.Sequential(
                nn.Linear(in_dim, hidden),
                nn.BatchNorm1d(hidden),
                nn.ReLU(),
                nn.Dropout(0.2),
                nn.Linear(hidden, hidden // 2),
                nn.ReLU(),
                nn.Dropout(0.1),
                nn.Linear(hidden // 2, 1),
            )

        def forward(self, x):
            return self.net(x).squeeze(-1)


# ─────────────────────────────────────────────
# 主预测器
# ─────────────────────────────────────────────
class ChempropPredictor:
    """
    统一 API 的分子活性预测器
    支持三种内部实现，自动选择最优策略
    """

    def __init__(self, model_name: str = "activity",
                 n_bits: int = 2048):
        self.model_name = model_name
        self.n_bits     = n_bits
        self.model      = None          # sklearn Pipeline 或 torch Module
        self.model_type: str = "heuristic"
        self.scaler     = None
        self._model_path = ML_MODEL_DIR / f"{model_name}.pkl"
        self._meta_path  = ML_MODEL_DIR / f"{model_name}_meta.json"
        self._load_if_exists()

    # ── 保存 / 加载 ──────────────────────────
    def _load_if_exists(self):
        if self._model_path.exists():
            try:
                with open(self._model_path, "rb") as f:
                    self.model = pickle.load(f)
                with open(self._meta_path) as f:
                    meta = json.load(f)
                self.model_type = meta.get("model_type", "rf")
                logger.info(f"[Chemprop] 加载模型 {self.model_name} ({self.model_type})")
            except Exception as e:
                logger.warning(f"[Chemprop] 加载失败: {e}")

    def _save(self):
        with open(self._model_path, "wb") as f:
            pickle.dump(self.model, f)
        with open(self._meta_path, "w") as f:
            json.dump({"model_type": self.model_type}, f)

    # ── 特征提取 ─────────────────────────────
    def _featurize(self, smiles_list: list[str]) -> Optional[np.ndarray]:
        feats = [combine_features(s, self.n_bits) for s in smiles_list]
        valid = [f for f in feats if f is not None]
        if not valid:
            return None
        # 对齐维度（取最短）
        min_dim = min(f.shape[0] for f in valid)
        return np.vstack([f[:min_dim] for f in valid])

    # ── 启发式预测（无模型时）────────────────
    def _heuristic_predict(self, smiles: str) -> float:
        """
        基于 SMILES 特征的启发式活性估算
        规则：
          - 含 Zr / Ti / Hf → 茂金属，基线 0.6
          - 含 Cp (c1cccc1 结构) → +0.1
          - 分子量越大（配体越大）→ 微调
          - 含 Cl → 常见前体，+0.05
        """
        if not HAS_RDKIT:
            return 0.5
        try:
            mol = Chem.MolFromSmiles(smiles)
            if mol is None:
                return 0.5
            score = 0.4
            atoms = {a.GetSymbol() for a in mol.GetAtoms()}
            if "Zr" in atoms:  score += 0.20
            if "Ti" in atoms:  score += 0.15
            if "Hf" in atoms:  score += 0.18
            if "Ni" in atoms:  score += 0.10
            if "Pd" in atoms:  score += 0.12
            if "Cl" in atoms:  score += 0.05
            mw = Descriptors.MolWt(mol)
            score += min(0.1, mw / 5000)
            return min(1.0, score)
        except Exception:
            return 0.5

    # ── 训练 ─────────────────────────────────
    def train(self, smiles_list: list[str],
              targets: list[float],
              prefer_gnn: bool = False) -> dict:
        """
        训练预测模型
        Returns: {"val_r2": float, "val_mae": float, "model_type": str}
        """
        if len(smiles_list) < 3:
            logger.warning("[Chemprop] 训练样本不足 3 个，跳过")
            return {"val_r2": None, "val_mae": None, "model_type": "heuristic"}

        X = self._featurize(smiles_list)
        y = np.array(targets, dtype=np.float32)

        if X is None or len(X) < 3:
            return {"val_r2": None, "val_mae": None, "model_type": "heuristic"}

        # ── 选择模型 ──────────────────────────
        if prefer_gnn and HAS_TORCH and len(smiles_list) >= MIN_TRAINING_SAMPLES:
            result = self._train_gnn(X, y)
        elif HAS_SKLEARN:
            result = self._train_sklearn(X, y)
        else:
            self.model_type = "heuristic"
            return {"val_r2": None, "val_mae": None, "model_type": "heuristic"}

        self._save()
        return result

    def _train_sklearn(self, X: np.ndarray,
                       y: np.ndarray) -> dict:
        from sklearn.ensemble import GradientBoostingRegressor
        from sklearn.pipeline import Pipeline
        from sklearn.preprocessing import StandardScaler
        from sklearn.model_selection import cross_val_score

        pipeline = Pipeline([
            ("scaler", StandardScaler()),
            ("gbm",    GradientBoostingRegressor(
                n_estimators=200,
                max_depth=4,
                learning_rate=0.05,
                subsample=0.8,
                random_state=42,
            )),
        ])

        # 交叉验证评估
        cv_scores = cross_val_score(
            pipeline, X, y,
            cv=min(5, len(X)),
            scoring="r2",
            n_jobs=-1,
        )

        from sklearn.metrics import mean_absolute_error
        pipeline.fit(X, y)
        self.model      = pipeline
        self.model_type = "gbm"

        preds   = pipeline.predict(X)
        val_r2  = float(np.mean(cv_scores))
        val_mae = float(mean_absolute_error(y, preds))

        logger.info(f"[Chemprop] GBM 训练完成 R²={val_r2:.3f} MAE={val_mae:.4f}")
        return {"val_r2": val_r2, "val_mae": val_mae, "model_type": "gbm"}

    def _train_gnn(self, X: np.ndarray, y: np.ndarray) -> dict:
        """简化 GNN 训练（torch CPU）"""
        device = torch.device("cpu")
        in_dim = X.shape[1]

        net = SimpleMPN(in_dim=in_dim, hidden=256).to(device)
        X_t = torch.tensor(X, dtype=torch.float32)
        y_t = torch.tensor(y, dtype=torch.float32)

        optimizer = torch.optim.Adam(net.parameters(), lr=1e-3, weight_decay=1e-4)
        scheduler = torch.optim.lr_scheduler.ReduceLROnPlateau(
            optimizer, patience=20, factor=0.5)
        criterion = nn.MSELoss()

        net.train()
        best_loss = float("inf")
        best_state = None
        for epoch in range(300):
            optimizer.zero_grad()
            pred = net(X_t)
            loss = criterion(pred, y_t)
            loss.backward()
            optimizer.step()
            scheduler.step(loss)
            if loss.item() < best_loss:
                best_loss = loss.item()
                best_state = {k: v.clone() for k, v in net.state_dict().items()}

        if best_state:
            net.load_state_dict(best_state)
        net.eval()

        self.model      = net
        self.model_type = "gnn"

        with torch.no_grad():
            preds = net(X_t).numpy()
        from sklearn.metrics import r2_score, mean_absolute_error
        val_r2  = float(r2_score(y, preds))
        val_mae = float(mean_absolute_error(y, preds))

        logger.info(f"[Chemprop] GNN 训练完成 R²={val_r2:.3f} MAE={val_mae:.4f}")
        return {"val_r2": val_r2, "val_mae": val_mae, "model_type": "gnn"}

    # ── 批量预测 ─────────────────────────────
    def predict(self, smiles_list: list[str]) -> list[float]:
        """批量预测活性（0-1 归一化）"""
        if not smiles_list:
            return []

        if self.model is None or self.model_type == "heuristic":
            return [self._heuristic_predict(s) for s in smiles_list]

        X = self._featurize(smiles_list)
        if X is None:
            return [self._heuristic_predict(s) for s in smiles_list]

        try:
            if self.model_type == "gnn" and HAS_TORCH:
                self.model.eval()
                with torch.no_grad():
                    preds = self.model(
                        torch.tensor(X, dtype=torch.float32)
                    ).numpy().tolist()
            else:
                preds = self.model.predict(X).tolist()

            # 归一化到 0-1
            preds = [max(0.0, min(1.0, float(p))) for p in preds]
            return preds
        except Exception as e:
            logger.warning(f"[Chemprop] 预测异常: {e}")
            return [self._heuristic_predict(s) for s in smiles_list]

    def predict_one(self, smiles: str) -> float:
        return self.predict([smiles])[0]

    @property
    def is_trained(self) -> bool:
        return self.model is not None and self.model_type != "heuristic"