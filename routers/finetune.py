"""模型微调路由 v2"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from datetime import datetime, timezone

from database import get_db
from models import MLModelRecord, Experiment, ExperimentRound, ScreeningProject
from schemas import FineTuneRequest, FineTuneResponse, MLModelRecordResponse
from services.finetune_service import finetune_service

router = APIRouter(prefix="/api/finetune", tags=["模型微调"])


@router.post("/train", response_model=FineTuneResponse)
async def train_model(req: FineTuneRequest, db: Session = Depends(get_db)):
    """使用项目真实实验数据微调预测模型"""
    project = db.query(ScreeningProject).filter(
        ScreeningProject.id == req.project_id).first()
    if not project:
        raise HTTPException(404, "项目不存在")

    # 收集实验数据（已完成的）
    rounds = db.query(ExperimentRound).filter(
        ExperimentRound.project_id == req.project_id).all()
    experiments_data = []
    for r in rounds:
        for exp in r.experiments:
            if exp.composite_score is not None:
                experiments_data.append({
                    "smiles":           project.catalyst_formula,
                    "catalyst_formula": project.catalyst_formula,
                    "catalyst_ratio":   exp.catalyst_ratio,
                    "concentration":    exp.concentration,
                    "temperature":      exp.temperature,
                    "reaction_time":    exp.reaction_time,
                    "composite_score":  exp.composite_score,
                    "activity":         exp.activity,
                    "conversion":       exp.conversion,
                })

    result = finetune_service.fine_tune(
        experiments_data, req.model_type, req.target_metric)

    if not result["success"]:
        raise HTTPException(400, result["message"])

    # 保存记录
    version = result.get("version", datetime.now(timezone.utc).isoformat())
    record  = MLModelRecord(
        model_type=result["model_type"],
        version=version,
        training_samples=result["training_samples"],
        val_r2=result.get("val_r2"),
        val_mae=result.get("val_mae"),
        model_path=result.get("model_path", ""),
        is_active=True,
    )
    # 将旧的同类型记录设为非激活
    db.query(MLModelRecord).filter(
        MLModelRecord.model_type == result["model_type"],
        MLModelRecord.is_active == True
    ).update({"is_active": False})
    db.add(record); db.commit(); db.refresh(record)
    return record


@router.get("/models", response_model=list[MLModelRecordResponse])
async def list_models(db: Session = Depends(get_db)):
    return db.query(MLModelRecord).order_by(
        MLModelRecord.created_at.desc()).all()