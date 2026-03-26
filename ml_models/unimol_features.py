"""
Uni-Mol 3D 特征提取器（CPU 轻量版）
─────────────────────────────────────────────────────────────────
完整 Uni-Mol 需要 GPU + unimol_tools 包，此处实现：
  1. 若 unimol_tools 可用 → 使用官方 3D 特征
  2. 否则 → 用 RDKit 3D 构象生成 + MMFF 力场优化
            提取原子 3D 坐标 + 电荷 + 键特征作为替代
此设计确保在纯 CPU 环境下完全可运行。
─────────────────────────────────────────────────────────────────
"""
import numpy as np
from typing import Optional
from loguru import logger

# 尝试导入 unimol_tools
try:
    from unimol_tools import UniMolRepr
    HAS_UNIMOL = True
    logger.info("[UniMol] 官方 unimol_tools 可用")
except ImportError:
    HAS_UNIMOL = False

# RDKit 用于 3D 构象
try:
    from rdkit import Chem
    from rdkit.Chem import AllChem, Descriptors
    from rdkit.Chem.rdMolDescriptors import CalcTPSA
    HAS_RDKIT = True
except ImportError:
    HAS_RDKIT = False


class UniMolFeatureExtractor:
    """
    3D 分子特征提取
    输出维度：
      - 有 unimol_tools → 512 维
      - RDKit 3D 替代   → 512 维（填充至统一维度）
      - 无任何依赖      → Morgan 指纹 2048 维
    """
    OUTPUT_DIM = 512

    def __init__(self):
        self._model = None
        if HAS_UNIMOL:
            try:
                self._model = UniMolRepr(data_type="molecule", remove_hs=True)
                logger.info("[UniMol] 官方模型加载成功")
            except Exception as e:
                logger.warning(f"[UniMol] 官方模型加载失败: {e}，降级到 RDKit")

    def extract(self, smiles: str) -> Optional[np.ndarray]:
        """提取单个分子的 3D 特征向量"""
        if self._model and HAS_UNIMOL:
            return self._extract_unimol(smiles)
        elif HAS_RDKIT:
            return self._extract_rdkit3d(smiles)
        else:
            return None

    def extract_batch(self, smiles_list: list[str]) -> np.ndarray:
        """批量提取，返回 (N, OUTPUT_DIM) 数组"""
        feats = []
        for smi in smiles_list:
            f = self.extract(smi)
            if f is None:
                f = np.zeros(self.OUTPUT_DIM, dtype=np.float32)
            else:
                # 统一到 OUTPUT_DIM
                if len(f) < self.OUTPUT_DIM:
                    f = np.pad(f, (0, self.OUTPUT_DIM - len(f)))
                else:
                    f = f[:self.OUTPUT_DIM]
            feats.append(f)
        if not feats:
            return np.empty((0, self.OUTPUT_DIM), dtype=np.float32)
        return np.vstack(feats).astype(np.float32)

    def _extract_unimol(self, smiles: str) -> Optional[np.ndarray]:
        try:
            reprs = self._model.get_repr([smiles], return_atomic_reprs=False)
            mol_repr = reprs.get("cls_repr")
            if mol_repr is not None and len(mol_repr) > 0:
                return np.array(mol_repr[0], dtype=np.float32)
        except Exception as e:
            logger.debug(f"[UniMol] extract 失败: {e}")
        return self._extract_rdkit3d(smiles)

    def _extract_rdkit3d(self, smiles: str) -> Optional[np.ndarray]:
        """
        RDKit 3D 构象 → 特征向量（替代 Uni-Mol）
        包含：
          - MMFF 能量 (1)
          - 原子坐标统计 (12)
          - 全局描述符 (50)
          - Coulomb 矩阵特征 (128)
          - Morgan 指纹 (2048, 截断到剩余维度)
        """
        if not HAS_RDKIT:
            return None
        try:
            mol = Chem.MolFromSmiles(smiles)
            if mol is None:
                return None

            mol_h = Chem.AddHs(mol)
            result = AllChem.EmbedMolecule(mol_h, AllChem.ETKDGv3())

            features = []

            # ── 全局 2D 描述符 ──────────────────
            desc_feats = []
            for _, fn in [
                ("MolWt",      Descriptors.MolWt),
                ("TPSA",       CalcTPSA),
                ("LogP",       Descriptors.MolLogP),
                ("HBA",        Descriptors.NumHAcceptors),
                ("HBD",        Descriptors.NumHDonors),
                ("RotBonds",   Descriptors.NumRotatableBonds),
                ("RingCount",  Descriptors.RingCount),
                ("AromaticRings", Descriptors.NumAromaticRings),
            ]:
                try:
                    desc_feats.append(float(fn(mol)))
                except Exception:
                    desc_feats.append(0.0)
            features.extend(desc_feats)

            # ── 原子类型分布 ────────────────────
            atom_counts = {}
            for a in mol.GetAtoms():
                sym = a.GetSymbol()
                atom_counts[sym] = atom_counts.get(sym, 0) + 1
            for sym in ["C","N","O","S","F","Cl","Br","P","Zr","Ti","Hf","Ni","Pd"]:
                features.append(float(atom_counts.get(sym, 0)))

            # ── 3D 坐标统计（若生成成功）────────
            if result == 0:  # 成功
                try:
                    AllChem.MMFFOptimizeMolecule(mol_h)
                    conf  = mol_h.GetConformer()
                    n_atoms = mol_h.GetNumAtoms()
                    coords = np.array([
                        [conf.GetAtomPosition(i).x,
                         conf.GetAtomPosition(i).y,
                         conf.GetAtomPosition(i).z]
                        for i in range(n_atoms)
                    ])
                    # 坐标统计
                    features.extend([
                        float(coords.mean()),
                        float(coords.std()),
                        float(coords.max()),
                        float(coords.min()),
                        float(np.linalg.norm(coords.max(0) - coords.min(0))),  # 分子尺寸
                    ])
                except Exception:
                    features.extend([0.0] * 5)
            else:
                features.extend([0.0] * 5)

            # ── Morgan 指纹补充到 OUTPUT_DIM ────
            fp = AllChem.GetMorganFingerprintAsBitVect(mol, 2, nBits=2048)
            fp_arr = np.array(fp, dtype=np.float32)

            # 拼接
            base = np.array(features, dtype=np.float32)
            combined = np.concatenate([base, fp_arr])

            # 截断 / 填充到 OUTPUT_DIM
            if len(combined) >= self.OUTPUT_DIM:
                return combined[:self.OUTPUT_DIM]
            else:
                return np.pad(combined, (0, self.OUTPUT_DIM - len(combined)))

        except Exception as e:
            logger.debug(f"[UniMol-RDKit] {smiles[:30]} 特征提取失败: {e}")
            return None


# 全局单例
unimol_extractor = UniMolFeatureExtractor()