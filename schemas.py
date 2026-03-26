"""
Pydantic 请求/响应模型 v2.0
"""
from pydantic import BaseModel, Field, ConfigDict
from typing import Optional
from datetime import datetime


# ══════════════════════════════════════════════
# 催化剂合成
# ══════════════════════════════════════════════
class SynthesisRequest(BaseModel):
    catalyst_formula: str  = Field(..., description="催化剂分子式，如 Cp2ZrCl2")
    use_deepseek:     bool = Field(False, description="强制使用 DeepSeek-R1（需配置 API Key）")


class SynthesisResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    catalyst_formula: str
    ai_thinking: str
    synthesis_steps: list
    process_params: dict
    literature_refs: list
    ai_engine: str
    status: str
    created_at: datetime


# ══════════════════════════════════════════════
# DOE 约束
# ══════════════════════════════════════════════
class ParamConstraint(BaseModel):
    min:  float
    max:  float
    step: float = 0.0


class DOEConstraints(BaseModel):
    catalyst_ratio: ParamConstraint = Field(
        default=ParamConstraint(min=0.001, max=0.1,   step=0.001))
    concentration:  ParamConstraint = Field(
        default=ParamConstraint(min=0.01,  max=1.0,   step=0.01))
    temperature:    ParamConstraint = Field(
        default=ParamConstraint(min=20.0,  max=120.0, step=5.0))
    reaction_time:  ParamConstraint = Field(
        default=ParamConstraint(min=5.0,   max=240.0, step=5.0))


class ScoreWeights(BaseModel):
    conversion:      float = Field(0.30, ge=0, le=1)
    selectivity:     float = Field(0.25, ge=0, le=1)
    mw_distribution: float = Field(0.20, ge=0, le=1)
    activity:        float = Field(0.25, ge=0, le=1)


# ══════════════════════════════════════════════
# 筛选项目
# ══════════════════════════════════════════════
class ScreeningCreateRequest(BaseModel):
    name:                str
    catalyst_formula:    str
    monomer_formulas:    list[str]      = ["C2H4"]
    cocatalyst_formula:  str            = "MAO"
    score_weights:       ScoreWeights   = Field(default_factory=ScoreWeights)
    score_target:        float          = 0.8
    doe_constraints:     DOEConstraints = Field(default_factory=DOEConstraints)
    doe_method:          str            = "latin_hypercube"
    num_experiments:     int            = 16
    ai_auto_constraints: bool           = False


class ScreeningProjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    catalyst_formula: str
    monomer_formulas: list
    cocatalyst_formula: str
    score_weights: dict
    score_target: float
    doe_constraints: dict
    ai_suggested_constraints: dict
    status: str
    created_at: datetime


# ══════════════════════════════════════════════
# 实验
# ══════════════════════════════════════════════
class ExperimentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    round_id: int
    experiment_index: int
    catalyst_ratio: float
    concentration: float
    temperature: float
    reaction_time: float
    extra_params: dict
    detection_data: dict
    conversion:      Optional[float]
    selectivity:     Optional[float]
    mw_distribution: Optional[float]
    activity:        Optional[float]
    composite_score: Optional[float]
    status: str
    created_at: datetime
    completed_at: Optional[datetime]


class RoundResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    round_number: int
    doe_method: str
    ai_thinking: str
    ai_reasoning: str
    literature_refs:     list = []
    ai_auto_constraints: dict = {}
    status: str
    experiments: list[ExperimentResponse]
    created_at: datetime


class NextRoundRequest(BaseModel):
    doe_method:          str  = "bayesian"
    num_experiments:     int  = 8
    ai_auto_constraints: bool = True


# ══════════════════════════════════════════════
# 检测数据
# ══════════════════════════════════════════════
class DetectionSubmit(BaseModel):
    experiment_id:  int
    detection_data: dict


# ══════════════════════════════════════════════
# v2 新增：VHTS
# ══════════════════════════════════════════════
class VHTSCreateRequest(BaseModel):
    name:                str
    scaffold_smiles:     str  = Field(..., description="母体骨架 SMILES，用 [R1],[R2] 标记替换位点")
    substituent_map:     dict = Field(
        ...,
        description='替换位点 → 取代基列表，如 {"R1":["C","CC","CCC"],"R2":["F","Cl","Br"]}'
    )
    polymerization_type: str = "ethylene"
    top_k:               int = Field(10, ge=1, le=100, description="返回 Top-K 候选")


class VHTSCandidateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    job_id: int
    smiles: str
    formula: str
    substituents: dict
    predicted_activity: Optional[float]
    predicted_pdi:      Optional[float]
    predicted_score:    Optional[float]
    predicted_rank:     Optional[int]
    selected:           bool
    created_at:         datetime


class VHTSJobResponse(BaseModel):
    # from_attributes=True 替代旧的 class Config
    # protected_namespaces=() 消除 model_version 字段警告
    model_config = ConfigDict(from_attributes=True, protected_namespaces=())

    id: int
    name: str
    scaffold_smiles: str
    substituent_map: dict
    polymerization_type: str
    total_candidates: int
    screened_count: int
    model_version: str
    status: str
    created_at: datetime


# ══════════════════════════════════════════════
# v2 新增：模型微调
# ══════════════════════════════════════════════
class FineTuneRequest(BaseModel):
    model_config = ConfigDict(protected_namespaces=())

    project_id:    int = Field(..., description="使用哪个项目的实验数据")
    model_type:    str = Field("rf", description="rf（随机森林）/ gnn（图神经网络）")
    target_metric: str = Field("composite_score",
                               description="优化目标: composite_score / activity / ...")


class FineTuneResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, protected_namespaces=())

    id: int
    model_type: str
    version: str
    training_samples: int
    val_r2:     Optional[float]
    val_mae:    Optional[float]
    model_path: str
    is_active:  bool
    created_at: datetime


# ══════════════════════════════════════════════
# ML 模型记录
# ══════════════════════════════════════════════
class MLModelRecordResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, protected_namespaces=())

    id: int
    model_type: str
    version: str
    training_samples: int
    val_r2:     Optional[float]
    val_mae:    Optional[float]
    model_path: str
    is_active:  bool
    created_at: datetime