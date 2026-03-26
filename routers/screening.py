"""催化剂筛选路由 v2 — AI 自主 DOE + 流式"""
import json
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from datetime import datetime, timezone

from database import get_db
from models import (ScreeningProject, ExperimentRound, Experiment,
                    AILog, TaskStatus)
from schemas import (ScreeningCreateRequest, ScreeningProjectResponse,
                     RoundResponse, NextRoundRequest)
from services.ai_service import ai_service
from services.doe_service import doe_service
from services.optimization_service import optimization_service
from services.literature_service import literature_service

router = APIRouter(prefix="/api/screening", tags=["催化剂筛选"])


@router.post("/create", response_model=ScreeningProjectResponse)
async def create_screening_project(req: ScreeningCreateRequest,
                                    db: Session = Depends(get_db)):
    project = ScreeningProject(
        name=req.name,
        catalyst_formula=req.catalyst_formula,
        monomer_formulas=req.monomer_formulas,
        cocatalyst_formula=req.cocatalyst_formula,
        score_weights=req.score_weights.model_dump(),
        score_target=req.score_target,
        doe_constraints=req.doe_constraints.model_dump(),
        status=TaskStatus.RUNNING,
    )
    db.add(project); db.commit(); db.refresh(project)

    if req.ai_auto_constraints:
        try:
            monomer_str = " ".join(req.monomer_formulas or [])
            search_results = await literature_service.search_all(
                req.catalyst_formula,
                f"{req.catalyst_formula} {monomer_str} polymerization conditions"
            )
            lit_context = literature_service.format_for_ai(search_results)
            sys_p, usr_p = ai_service.build_auto_constraints_prompt(
                req.catalyst_formula, req.monomer_formulas, lit_context)
            ai_result = await ai_service.generate(usr_p, sys_p)
            suggested = _extract_json(ai_result.get("response", ""))
            if suggested:
                project.ai_suggested_constraints = suggested
                db.commit()
        except Exception:
            pass

    db.refresh(project)
    return project


@router.post("/{project_id}/generate-round-stream")
async def generate_doe_round_stream(
    project_id: int,
    req: NextRoundRequest = NextRoundRequest(),
    db: Session = Depends(get_db)
):
    """流式 DOE 生成（SSE），支持 AI 自主约束"""
    project = db.query(ScreeningProject).filter(
        ScreeningProject.id == project_id).first()
    if not project:
        raise HTTPException(404, "项目不存在")

    existing_rounds  = db.query(ExperimentRound).filter(
        ExperimentRound.project_id == project_id).count()
    round_number     = existing_rounds + 1
    previous_results = _get_all_results(db, project_id)

    project_info = {
        "catalyst_formula":   project.catalyst_formula,
        "monomer_formulas":   project.monomer_formulas,
        "cocatalyst_formula": project.cocatalyst_formula,
        "score_weights":      project.score_weights,
        "score_target":       project.score_target,
    }

    # 使用 AI 建议约束（若存在）或原始约束
    constraints = (
        project.ai_suggested_constraints
        if (req.ai_auto_constraints and project.ai_suggested_constraints)
        else project.doe_constraints
    )
    method          = req.doe_method
    num_experiments = req.num_experiments

    def _sse(payload: dict) -> str:
        return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"

    async def event_generator():
        # ↓↓↓ 关键修复：声明 nonlocal，避免内部赋值导致 UnboundLocalError ↓↓↓
        nonlocal constraints

        # ── 阶段1：文献检索 ───────────────────────────────────────────
        yield _sse({"stage": "literature_searching",
                    "message": f"检索 {project.catalyst_formula} 文献..."})
        lit_context = ""
        lit_refs    = []
        try:
            monomer_str = " ".join(project.monomer_formulas or [])
            search_results = await literature_service.search_all(
                project.catalyst_formula,
                f"{project.catalyst_formula} {monomer_str} polymerization"
            )
            lit_context = literature_service.format_for_ai(search_results)
            lit_refs    = search_results.get("literature", [])
            valid_count = sum(1 for r in lit_refs
                              if isinstance(r, dict) and r.get("title"))
            yield _sse({"stage": "literature_done",
                        "message": f"找到 {valid_count} 篇文献",
                        "count": valid_count,
                        "refs": lit_refs})
        except Exception as e:
            yield _sse({"stage": "literature_failed",
                        "message": f"文献检索失败 ({str(e)[:60]})"})

        # ── 阶段1.5：AI 自主生成约束（可选）─────────────────────────
        ai_auto_constraints = {}
        if req.ai_auto_constraints and lit_context:
            yield _sse({"stage": "auto_constraints",
                        "message": "AI 正在从文献中提取参数建议..."})
            try:
                sys_p, usr_p = ai_service.build_auto_constraints_prompt(
                    project.catalyst_formula,
                    project.monomer_formulas or [],
                    lit_context,
                )
                ac_result = await ai_service.generate(usr_p, sys_p,
                                                      temperature=0.1)
                ac_data = _extract_json(ac_result.get("response", ""))
                if ac_data:
                    for key in ("catalyst_ratio", "concentration",
                                "temperature", "reaction_time"):
                        if key in ac_data and isinstance(ac_data[key], dict):
                            ai_auto_constraints[key] = ac_data[key]
                    yield _sse({"stage": "auto_constraints_done",
                                "message": "参数边界已由 AI 自动确定",
                                "constraints": ai_auto_constraints})
                    # 用 AI 约束覆盖（此处赋值不再触发 UnboundLocalError）
                    if ai_auto_constraints:
                        constraints = {**project.doe_constraints,
                                       **ai_auto_constraints}
            except Exception as e:
                yield _sse({"stage": "auto_constraints_failed",
                            "message": f"AI 约束提取失败: {str(e)[:60]}"})

        # ── 阶段2：AI 流式思考 ────────────────────────────────────────
        sys_p, usr_p = ai_service.build_doe_analysis_prompt(
            project_info, constraints, previous_results,
            literature_context=lit_context,
            ai_auto_constraints=req.ai_auto_constraints,
        )
        yield _sse({"stage": "thinking_start",
                    "message": f"AI 分析第 {round_number} 轮参数空间...",
                    "round_number": round_number,
                    "engine": ai_service.engine})

        full_content = ""
        try:
            async for token in ai_service.generate_stream(usr_p, sys_p):
                full_content += token
                yield _sse({"stage": "token", "token": token})
        except Exception as e:
            yield _sse({"stage": "error", "message": f"AI 生成失败: {e}"})
            return

        thinking, answer = ai_service._parse_thinking(full_content)

        # 尝试从 AI 输出中提取 revised_constraints
        try:
            revised = _extract_json(answer)
            if revised and isinstance(revised.get("revised_constraints"), dict):
                rc = revised["revised_constraints"]
                if rc:
                    constraints = {**constraints, **rc}
                    yield _sse({"stage": "constraints_revised",
                                "message": "AI 已修订参数约束",
                                "constraints": rc})
        except Exception:
            pass

        # ── 阶段3：生成实验矩阵 ───────────────────────────────────────
        yield _sse({"stage": "creating", "message": "生成实验矩阵..."})
        try:
            if round_number > 1 and previous_results:
                if method == "bayesian":
                    design = optimization_service.bayesian_optimize(
                        constraints, previous_results, num_experiments)
                else:
                    design = doe_service.generate_design(
                        constraints, method, num_experiments, previous_results)
            else:
                design = doe_service.generate_design(
                    constraints, method, num_experiments)

            exp_round = ExperimentRound(
                project_id=project_id,
                round_number=round_number,
                doe_method=method,
                ai_thinking=thinking,
                ai_reasoning=answer,
                literature_refs=lit_refs,
                ai_auto_constraints=ai_auto_constraints,
                status=TaskStatus.RUNNING,
            )
            db.add(exp_round); db.commit(); db.refresh(exp_round)

            for ep in design:
                db.add(Experiment(
                    round_id=exp_round.id,
                    experiment_index=ep["experiment_index"],
                    catalyst_ratio=ep["catalyst_ratio"],
                    concentration=ep["concentration"],
                    temperature=ep["temperature"],
                    reaction_time=ep["reaction_time"],
                    status=TaskStatus.PENDING,
                ))
            db.add(AILog(
                task_type="doe_design", task_id=exp_round.id,
                prompt=usr_p, response=answer,
                thinking_process=thinking, model=ai_service.model,
                ai_engine=ai_service.engine,
            ))
            db.commit()
        except Exception as e:
            yield _sse({"stage": "error", "message": f"写库失败: {e}"})
            return

        yield _sse({"stage": "done",
                    "message": (f"第 {round_number} 轮生成完成，"
                                f"共 {len(design)} 个实验"),
                    "round_id":        exp_round.id,
                    "round_number":    round_number,
                    "num_experiments": len(design),
                    "ai_engine":       ai_service.engine})

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control":              "no-cache",
            "X-Accel-Buffering":          "no",
            "Access-Control-Allow-Origin": "*",
        },
    )


@router.post("/{project_id}/analyze-results")
async def analyze_round_results(project_id: int, db: Session = Depends(get_db)):
    project = db.query(ScreeningProject).filter(
        ScreeningProject.id == project_id).first()
    if not project:
        raise HTTPException(404, "项目不存在")
    results = _get_all_results(db, project_id)
    if not results:
        raise HTTPException(400, "暂无实验结果")

    sys_p, usr_p = ai_service.build_result_analysis_prompt(
        {"catalyst_formula": project.catalyst_formula,
         "score_target":     project.score_target},
        results,
    )
    ai_result  = await ai_service.generate(usr_p, sys_p)
    best_score = max((r.get("composite_score", 0) or 0) for r in results)
    return {
        "ai_thinking":       ai_result.get("thinking", ""),
        "ai_analysis":       ai_result.get("response", ""),
        "best_score":        best_score,
        "target_met":        best_score >= project.score_target,
        "target":            project.score_target,
        "total_experiments": len(results),
        "ai_engine":         ai_result.get("engine", ""),
    }


@router.get("/{project_id}/analyze-results/stream")
async def stream_analysis(project_id: int, db: Session = Depends(get_db)):
    project = db.query(ScreeningProject).filter(
        ScreeningProject.id == project_id).first()
    if not project:
        raise HTTPException(404, "项目不存在")
    results = _get_all_results(db, project_id)
    sys_p, usr_p = ai_service.build_result_analysis_prompt(
        {"catalyst_formula": project.catalyst_formula,
         "score_target":     project.score_target},
        results,
    )

    async def gen():
        async for token in ai_service.generate_stream(usr_p, sys_p):
            yield f"data: {json.dumps({'token': token}, ensure_ascii=False)}\n\n"
        yield f"data: {json.dumps({'done': True}, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/projects", response_model=list[ScreeningProjectResponse])
async def list_projects(skip: int = 0, limit: int = 50,
                         db: Session = Depends(get_db)):
    return (db.query(ScreeningProject)
            .order_by(ScreeningProject.created_at.desc())
            .offset(skip).limit(limit).all())


@router.get("/{project_id}", response_model=ScreeningProjectResponse)
async def get_project(project_id: int, db: Session = Depends(get_db)):
    p = db.query(ScreeningProject).filter(
        ScreeningProject.id == project_id).first()
    if not p:
        raise HTTPException(404, "项目不存在")
    return p


@router.get("/{project_id}/rounds", response_model=list[RoundResponse])
async def get_project_rounds(project_id: int, db: Session = Depends(get_db)):
    return (db.query(ExperimentRound)
            .filter(ExperimentRound.project_id == project_id)
            .order_by(ExperimentRound.round_number).all())


def _get_all_results(db: Session, project_id: int) -> list[dict]:
    rounds = db.query(ExperimentRound).filter(
        ExperimentRound.project_id == project_id).all()
    results = []
    for r in rounds:
        for exp in r.experiments:
            if exp.composite_score is not None:
                results.append({
                    "index":           exp.experiment_index,
                    "round":           r.round_number,
                    "catalyst_ratio":  exp.catalyst_ratio,
                    "concentration":   exp.concentration,
                    "temperature":     exp.temperature,
                    "reaction_time":   exp.reaction_time,
                    "conversion":      exp.conversion,
                    "selectivity":     exp.selectivity,
                    "mw_distribution": exp.mw_distribution,
                    "activity":        exp.activity,
                    "composite_score": exp.composite_score,
                })
    return results


def _extract_json(text: str) -> dict | None:
    if not text:
        return None
    for marker in ("```json", "```"):
        if marker in text:
            try:
                s = text.index(marker) + len(marker)
                e = text.index("```", s)
                return json.loads(text[s:e].strip())
            except Exception:
                pass
    if "{" in text:
        try:
            s = text.index("{"); e = text.rindex("}") + 1
            return json.loads(text[s:e])
        except Exception:
            pass
    return None