"""
SQLAlchemy ORM 模型 v2.0
新增：VHTSJob, VHTSCandidate, MLModelRecord
"""
from sqlalchemy import (
    Column, Integer, String, Float, Text, JSON,
    DateTime, ForeignKey, Boolean,
)
from sqlalchemy.orm import relationship
from datetime import datetime, timezone
import enum
from database import Base


class TaskStatus(str, enum.Enum):
    PENDING   = "pending"
    RUNNING   = "running"
    COMPLETED = "completed"
    FAILED    = "failed"


# ─────────────────────────────────────────────
# 催化剂合成任务
# ─────────────────────────────────────────────
class SynthesisTask(Base):
    __tablename__ = "synthesis_tasks"

    id                = Column(Integer, primary_key=True, index=True)
    catalyst_formula  = Column(String(500), nullable=False)
    ai_thinking       = Column(Text,    default="")
    synthesis_steps   = Column(JSON,    default=list)
    process_params    = Column(JSON,    default=dict)
    literature_refs   = Column(JSON,    default=list)
    ai_engine         = Column(String(50), default="ollama")   # ollama / deepseek
    status            = Column(String(20), default=TaskStatus.PENDING)
    created_at        = Column(DateTime,
                               default=lambda: datetime.now(timezone.utc))
    updated_at        = Column(DateTime,
                               default=lambda: datetime.now(timezone.utc),
                               onupdate=lambda: datetime.now(timezone.utc))


# ─────────────────────────────────────────────
# 筛选项目
# ─────────────────────────────────────────────
class ScreeningProject(Base):
    __tablename__ = "screening_projects"

    id                  = Column(Integer, primary_key=True, index=True)
    name                = Column(String(200), nullable=False)
    catalyst_formula    = Column(String(500), nullable=False)
    monomer_formulas    = Column(JSON,    default=list)
    cocatalyst_formula  = Column(String(500), default="")
    score_weights       = Column(JSON,    default=dict)
    score_target        = Column(Float,   default=0.8)
    doe_constraints     = Column(JSON,    default=dict)
    # v2 新增：AI 从文献中提取的建议约束（只读参考）
    ai_suggested_constraints = Column(JSON, default=dict)
    status              = Column(String(20), default=TaskStatus.PENDING)
    created_at          = Column(DateTime,
                                 default=lambda: datetime.now(timezone.utc))
    updated_at          = Column(DateTime,
                                 default=lambda: datetime.now(timezone.utc),
                                 onupdate=lambda: datetime.now(timezone.utc))

    rounds = relationship("ExperimentRound", back_populates="project",
                          order_by="ExperimentRound.round_number")


# ─────────────────────────────────────────────
# 实验轮次
# ─────────────────────────────────────────────
class ExperimentRound(Base):
    __tablename__ = "experiment_rounds"

    id             = Column(Integer, primary_key=True, index=True)
    project_id     = Column(Integer, ForeignKey("screening_projects.id"),
                            nullable=False)
    round_number   = Column(Integer, nullable=False)
    doe_method     = Column(String(50), default="latin_hypercube")
    ai_thinking    = Column(Text,   default="")
    ai_reasoning   = Column(Text,   default="")
    literature_refs = Column(JSON,  default=list)
    # v2 新增：本轮 AI 自主设定的参数边界
    ai_auto_constraints = Column(JSON, default=dict)
    status         = Column(String(20), default=TaskStatus.PENDING)
    created_at     = Column(DateTime,
                            default=lambda: datetime.now(timezone.utc))

    project     = relationship("ScreeningProject", back_populates="rounds")
    experiments = relationship("Experiment", back_populates="round",
                               order_by="Experiment.experiment_index")


# ─────────────────────────────────────────────
# 单个实验
# ─────────────────────────────────────────────
class Experiment(Base):
    __tablename__ = "experiments"

    id               = Column(Integer, primary_key=True, index=True)
    round_id         = Column(Integer, ForeignKey("experiment_rounds.id"),
                              nullable=False)
    experiment_index = Column(Integer, nullable=False)

    # DOE 参数
    catalyst_ratio   = Column(Float, nullable=False)
    concentration    = Column(Float, nullable=False)
    temperature      = Column(Float, nullable=False)
    reaction_time    = Column(Float, nullable=False)
    extra_params     = Column(JSON, default=dict)

    # 检测结果
    detection_data   = Column(JSON, default=dict)
    conversion       = Column(Float, default=None)
    selectivity      = Column(Float, default=None)
    mw_distribution  = Column(Float, default=None)
    activity         = Column(Float, default=None)
    composite_score  = Column(Float, default=None)

    status           = Column(String(20), default=TaskStatus.PENDING)
    created_at       = Column(DateTime,
                              default=lambda: datetime.now(timezone.utc))
    completed_at     = Column(DateTime, default=None)

    round = relationship("ExperimentRound", back_populates="experiments")


# ─────────────────────────────────────────────
# AI 日志
# ─────────────────────────────────────────────
class AILog(Base):
    __tablename__ = "ai_logs"

    id              = Column(Integer, primary_key=True, index=True)
    task_type       = Column(String(50),  nullable=False)
    task_id         = Column(Integer,     nullable=False)
    prompt          = Column(Text,        nullable=False)
    response        = Column(Text,        default="")
    thinking_process = Column(Text,       default="")
    model           = Column(String(100), default="")
    ai_engine       = Column(String(50),  default="ollama")
    created_at      = Column(DateTime,
                             default=lambda: datetime.now(timezone.utc))


# ─────────────────────────────────────────────
# v2 新增：虚拟高通量筛选任务
# ─────────────────────────────────────────────
class VHTSJob(Base):
    __tablename__ = "vhts_jobs"

    id               = Column(Integer, primary_key=True, index=True)
    name             = Column(String(200), nullable=False)
    scaffold_smiles  = Column(Text,        nullable=False)
    # 替换位点和取代基库（JSON）
    # {"R1": ["CH3","C2H5","iPr"], "R2": ["H","F","Cl"]}
    substituent_map  = Column(JSON, default=dict)
    # 聚合反应类型（ethylene / propylene / …）
    polymerization_type = Column(String(100), default="ethylene")
    total_candidates    = Column(Integer, default=0)
    screened_count      = Column(Integer, default=0)
    model_version       = Column(String(100), default="")
    status              = Column(String(20), default=TaskStatus.PENDING)
    created_at          = Column(DateTime,
                                 default=lambda: datetime.now(timezone.utc))

    candidates = relationship("VHTSCandidate", back_populates="job",
                              order_by="VHTSCandidate.predicted_rank")


# ─────────────────────────────────────────────
# v2 新增：VHTS 候选分子
# ─────────────────────────────────────────────
class VHTSCandidate(Base):
    __tablename__ = "vhts_candidates"

    id                  = Column(Integer, primary_key=True, index=True)
    job_id              = Column(Integer,
                                 ForeignKey("vhts_jobs.id"), nullable=False)
    smiles              = Column(Text,    nullable=False)
    formula             = Column(String(500), default="")
    substituents        = Column(JSON,    default=dict)  # {"R1": "CH3", ...}
    # ML 预测结果
    predicted_activity  = Column(Float,   default=None)
    predicted_pdi       = Column(Float,   default=None)
    predicted_score     = Column(Float,   default=None)
    predicted_rank      = Column(Integer, default=None)
    # 指纹特征（fingerprint 向量，压缩存储）
    fingerprint_bits    = Column(Integer, default=2048)
    # 是否已被选中进入实验
    selected            = Column(Boolean, default=False)
    created_at          = Column(DateTime,
                                 default=lambda: datetime.now(timezone.utc))

    job = relationship("VHTSJob", back_populates="candidates")


# ─────────────────────────────────────────────
# v2 新增：ML 模型版本记录
# ─────────────────────────────────────────────
class MLModelRecord(Base):
    __tablename__ = "ml_model_records"

    id              = Column(Integer, primary_key=True, index=True)
    model_type      = Column(String(50),  nullable=False)  # chemprop / rf
    version         = Column(String(50),  nullable=False)
    training_samples = Column(Integer,    default=0)
    val_r2          = Column(Float,       default=None)
    val_mae         = Column(Float,       default=None)
    model_path      = Column(String(500), default="")
    is_active       = Column(Boolean,     default=False)
    created_at      = Column(DateTime,
                             default=lambda: datetime.now(timezone.utc))