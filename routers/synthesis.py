"""催化剂合成路由 v2"""
import json
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from database import get_db
from models import SynthesisTask, AILog, TaskStatus
from schemas import SynthesisRequest, SynthesisResponse
from services.ai_service import ai_service
from services.literature_service import literature_service

router = APIRouter(prefix="/api/synthesis", tags=["催化剂合成"])


@router.post("/analyze", response_model=SynthesisResponse)
async def analyze_synthesis(req: SynthesisRequest, db: Session = Depends(get_db)):
    task = SynthesisTask(
        catalyst_formula=req.catalyst_formula,
        status=TaskStatus.RUNNING
    )
    db.add(task); db.commit(); db.refresh(task)

    try:
        search_results  = await literature_service.search_all(req.catalyst_formula)
        lit_context     = literature_service.format_for_ai(search_results)
        task.literature_refs = search_results.get("literature", [])

        system_prompt, user_prompt = ai_service.build_synthesis_prompt(
            req.catalyst_formula, lit_context)
        ai_result = await ai_service.generate(user_prompt, system_prompt)

        task.ai_thinking = ai_result.get("thinking", "")
        task.ai_engine   = ai_result.get("engine", "ollama")
        response_text    = ai_result.get("response", "")
        synthesis_data   = _extract_json(response_text)

        if synthesis_data:
            task.synthesis_steps = synthesis_data.get("synthesis_steps", [])
            task.process_params  = synthesis_data.get("process_params", {})
        else:
            task.synthesis_steps = [{"raw_response": response_text}]
            task.process_params  = {}

        task.status = TaskStatus.COMPLETED
        db.add(AILog(
            task_type="synthesis", task_id=task.id,
            prompt=user_prompt, response=response_text,
            thinking_process=ai_result.get("thinking",""),
            model=ai_service.model, ai_engine=ai_result.get("engine",""),
        ))
    except Exception as e:
        task.status = TaskStatus.FAILED
        task.ai_thinking = f"错误: {e}"

    db.commit(); db.refresh(task)
    return task


@router.get("/analyze/{task_id}/stream")
async def stream_synthesis(task_id: int, db: Session = Depends(get_db)):
    task = db.query(SynthesisTask).filter(SynthesisTask.id == task_id).first()
    if not task:
        raise HTTPException(404, "任务不存在")

    search_results = await literature_service.search_all(task.catalyst_formula)
    lit_context    = literature_service.format_for_ai(search_results)
    system_prompt, user_prompt = ai_service.build_synthesis_prompt(
        task.catalyst_formula, lit_context)

    async def gen():
        full = ""
        async for token in ai_service.generate_stream(user_prompt, system_prompt):
            full += token
            yield f"data: {json.dumps({'token': token}, ensure_ascii=False)}\n\n"
        yield f"data: {json.dumps({'done': True, 'full_text': full}, ensure_ascii=False)}\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream",
                              headers={"Cache-Control": "no-cache",
                                       "X-Accel-Buffering": "no"})


@router.get("/history", response_model=list[SynthesisResponse])
async def get_history(skip: int = 0, limit: int = 50,
                       db: Session = Depends(get_db)):
    return (db.query(SynthesisTask)
            .order_by(SynthesisTask.created_at.desc())
            .offset(skip).limit(limit).all())


@router.get("/{task_id}", response_model=SynthesisResponse)
async def get_task(task_id: int, db: Session = Depends(get_db)):
    t = db.query(SynthesisTask).filter(SynthesisTask.id == task_id).first()
    if not t:
        raise HTTPException(404, "任务不存在")
    return t


@router.get("/literature/{formula}")
async def search_literature(formula: str):
    return await literature_service.search_all(formula)


def _extract_json(text: str) -> dict | None:
    if "```json" in text:
        s = text.index("```json") + 7
        e = text.index("```", s) if "```" in text[s:] else len(text)
        json_str = text[s:e].strip()
    elif "{" in text:
        s = text.index("{"); e = text.rindex("}") + 1
        json_str = text[s:e]
    else:
        return None
    try:
        return json.loads(json_str)
    except json.JSONDecodeError:
        return None