"""
分子操作服务 — 封装 RDKit 常用操作
"""
from typing import Optional
from loguru import logger

try:
    from rdkit import Chem
    from rdkit.Chem import AllChem, Descriptors, Draw
    from rdkit.Chem.MolStandardize import rdMolStandardize
    HAS_RDKIT = True
except ImportError:
    HAS_RDKIT = False
    logger.warning("[MolService] rdkit 未安装")


class MolService:

    def smiles_to_formula(self, smiles: str) -> str:
        """SMILES → 分子式"""
        if not HAS_RDKIT:
            return smiles
        mol = Chem.MolFromSmiles(smiles)
        if mol is None:
            return smiles
        from rdkit.Chem.rdMolDescriptors import CalcMolFormula
        return CalcMolFormula(mol)

    def validate_smiles(self, smiles: str) -> bool:
        if not HAS_RDKIT:
            return True  # 无法验证，假定有效
        return Chem.MolFromSmiles(smiles) is not None

    def canonicalize(self, smiles: str) -> Optional[str]:
        """标准化 SMILES"""
        if not HAS_RDKIT:
            return smiles
        mol = Chem.MolFromSmiles(smiles)
        if mol is None:
            return None
        return Chem.MolToSmiles(mol)

    def get_mol_weight(self, smiles: str) -> float:
        if not HAS_RDKIT:
            return 0.0
        mol = Chem.MolFromSmiles(smiles)
        if mol is None:
            return 0.0
        return Descriptors.MolWt(mol)

    def enumerate_substituents(self,
                               scaffold_smiles: str,
                               substituent_map: dict,
                               max_total: int = 10000) -> list[dict]:
        if not HAS_RDKIT:
            logger.warning("[MolService] 无 RDKit，无法枚举取代基")
            return []

        import itertools
        keys = list(substituent_map.keys())
        values = [substituent_map[k] for k in keys]

        results = []
        failed = []

        for combo in itertools.product(*values):
            if len(results) >= max_total:
                break

            smi = scaffold_smiles
            sub_map = dict(zip(keys, combo))

            for r_label, sub_smi in sub_map.items():
                smi = smi.replace(f"[{r_label}]", sub_smi)

            # ① 先不 sanitize，看能不能解析
            mol = Chem.MolFromSmiles(smi, sanitize=False)
            if mol is None:
                failed.append((smi, "解析失败"))
                continue

            # ② 再手动 sanitize
            try:
                Chem.SanitizeMol(mol)
                canonical = Chem.MolToSmiles(mol)
                results.append({
                    "smiles": canonical,
                    "substituents": sub_map,
                    "formula": self.smiles_to_formula(canonical),
                })
            except Exception as e:
                failed.append((smi, str(e)))

        # 打印失败样本，方便调试
        if failed:
            logger.warning(f"[MolService] {len(failed)} 个无效分子，前3例: {failed[:3]}")

        logger.info(f"[MolService] 枚举完成: {len(results)} 个有效分子")
        return results

# 全局单例
mol_service = MolService()