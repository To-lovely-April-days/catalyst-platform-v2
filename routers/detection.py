# routers/detection.py
"""在线检测数据接入路由 v2"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from datetime import datetime, timezone

from database import get_db
from models import Experiment, TaskStatus, ExperimentRound, ScreeningProject
from schemas import DetectionSubmit, ExperimentResponse
from services.scoring_service import scoring_service

router = APIRouter(prefix="/api/detection", tags=["在线检测"])


@router.post("/submit", response_model=ExperimentResponse)
async def submit_detection(req: DetectionSubmit, db: Session = Depends(get_db)):
    exp = db.query(Experiment).filter(Experiment.id == req.experiment_id).first()
    if not exp:
        raise HTTPException(404, "实验不存在")

    exp.detection_data = req.detection_data
    metrics = scoring_service.extract_metrics(req.detection_data)
    exp.conversion      = metrics.get("conversion")
    exp.selectivity     = metrics.get("selectivity")
    exp.mw_distribution = metrics.get("mw_distribution")
    exp.activity        = metrics.get("activity")

    weights = None
    exp_round = db.query(ExperimentRound).filter(
        ExperimentRound.id == exp.round_id).first()
    if exp_round:
        project = db.query(ScreeningProject).filter(
            ScreeningProject.id == exp_round.project_id).first()
        if project:
            weights = project.score_weights

    exp.composite_score = scoring_service.calculate_composite_score(
        metrics, weights)
    exp.status       = TaskStatus.COMPLETED
    exp.completed_at = datetime.now(timezone.utc)
    db.commit(); db.refresh(exp)
    return exp


@router.post("/submit-batch")
async def submit_detection_batch(data: list[DetectionSubmit],
                                  db: Session = Depends(get_db)):
    results = []
    for item in data:
        exp = db.query(Experiment).filter(
            Experiment.id == item.experiment_id).first()
        if not exp:
            results.append({"experiment_id": item.experiment_id, "error": "实验不存在"})
            continue

        exp.detection_data = item.detection_data
        metrics = scoring_service.extract_metrics(item.detection_data)
        exp.conversion      = metrics.get("conversion")
        exp.selectivity     = metrics.get("selectivity")
        exp.mw_distribution = metrics.get("mw_distribution")
        exp.activity        = metrics.get("activity")

        weights = None
        rnd = db.query(ExperimentRound).filter(
            ExperimentRound.id == exp.round_id).first()
        if rnd:
            proj = db.query(ScreeningProject).filter(
                ScreeningProject.id == rnd.project_id).first()
            if proj:
                weights = proj.score_weights

        exp.composite_score = scoring_service.calculate_composite_score(
            metrics, weights)
        exp.status       = TaskStatus.COMPLETED
        exp.completed_at = datetime.now(timezone.utc)
        results.append({"experiment_id": exp.id,
                        "composite_score": exp.composite_score,
                        "metrics": metrics})

    db.commit()
    return {"results": results}


@router.get("/experiment/{experiment_id}", response_model=ExperimentResponse)
async def get_experiment_detection(experiment_id: int,
                                    db: Session = Depends(get_db)):
    exp = db.query(Experiment).filter(Experiment.id == experiment_id).first()
    if not exp:
        raise HTTPException(404, "实验不存在")
    return exp