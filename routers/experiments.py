# routers/experiments.py
"""实验管理路由 v2"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import Experiment, ExperimentRound, ScreeningProject, TaskStatus
from schemas import ExperimentResponse

router = APIRouter(prefix="/api/experiments", tags=["实验管理"])


@router.get("/", response_model=list[ExperimentResponse])
async def list_experiments(round_id: int = None, project_id: int = None,
                            status: str = None, skip: int = 0, limit: int = 100,
                            db: Session = Depends(get_db)):
    query = db.query(Experiment)
    if round_id:
        query = query.filter(Experiment.round_id == round_id)
    if project_id:
        rids = [r.id for r in db.query(ExperimentRound)
                .filter(ExperimentRound.project_id == project_id).all()]
        query = query.filter(Experiment.round_id.in_(rids))
    if status:
        query = query.filter(Experiment.status == status)
    return query.order_by(Experiment.id).offset(skip).limit(limit).all()


@router.get("/{experiment_id}", response_model=ExperimentResponse)
async def get_experiment(experiment_id: int, db: Session = Depends(get_db)):
    exp = db.query(Experiment).filter(Experiment.id == experiment_id).first()
    if not exp:
        raise HTTPException(404, "实验不存在")
    return exp


@router.post("/{experiment_id}/mark-running")
async def mark_running(experiment_id: int, db: Session = Depends(get_db)):
    exp = db.query(Experiment).filter(Experiment.id == experiment_id).first()
    if not exp:
        raise HTTPException(404, "实验不存在")
    exp.status = TaskStatus.RUNNING
    db.commit()
    return {"status": "ok", "experiment_id": experiment_id}


@router.get("/project/{project_id}/summary")
async def get_project_summary(project_id: int, db: Session = Depends(get_db)):
    project = db.query(ScreeningProject).filter(
        ScreeningProject.id == project_id).first()
    if not project:
        raise HTTPException(404, "项目不存在")

    rounds = db.query(ExperimentRound).filter(
        ExperimentRound.project_id == project_id
    ).order_by(ExperimentRound.round_number).all()

    summary = {
        "project_id": project_id,
        "project_name": project.name,
        "total_rounds": len(rounds),
        "total_experiments": 0,
        "completed_experiments": 0,
        "best_score": 0,
        "best_experiment": None,
        "target": project.score_target,
        "target_met": False,
        "rounds_summary": [],
        "all_scores": [],
    }
    best_exp = None
    for r in rounds:
        ri = {"round_number": r.round_number, "method": r.doe_method,
              "num_experiments": len(r.experiments),
              "completed": 0, "best_score": 0, "avg_score": 0}
        scores = []
        for exp in r.experiments:
            summary["total_experiments"] += 1
            if exp.status == TaskStatus.COMPLETED:
                summary["completed_experiments"] += 1
                ri["completed"] += 1
                if exp.composite_score is not None:
                    scores.append(exp.composite_score)
                    summary["all_scores"].append({
                        "round": r.round_number,
                        "index": exp.experiment_index,
                        "score": exp.composite_score,
                        "experiment_id": exp.id,
                    })
                    if exp.composite_score > summary["best_score"]:
                        summary["best_score"] = exp.composite_score
                        best_exp = exp
        if scores:
            ri["best_score"] = round(max(scores), 4)
            ri["avg_score"]  = round(sum(scores) / len(scores), 4)
        summary["rounds_summary"].append(ri)

    if best_exp:
        summary["best_experiment"] = {
            "id": best_exp.id,
            "catalyst_ratio": best_exp.catalyst_ratio,
            "concentration":  best_exp.concentration,
            "temperature":    best_exp.temperature,
            "reaction_time":  best_exp.reaction_time,
            "score":          best_exp.composite_score,
            "conversion":     best_exp.conversion,
            "selectivity":    best_exp.selectivity,
            "mw_distribution": best_exp.mw_distribution,
            "activity":       best_exp.activity,
        }
        summary["target_met"] = best_exp.composite_score >= project.score_target

    return summary