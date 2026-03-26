"""
FastAPI 主入口 v2.0
"""
import json
import traceback
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from database import init_db
from routers import synthesis, screening, detection, experiments, vhts, finetune
from services.literature_service import literature_service
from services.ai_service import ai_service
from config import OLLAMA_BASE_URL, OLLAMA_MODEL


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="催化剂 AI 智能筛选平台 v2.0",
    description=(
        "烯烃聚合催化剂：虚拟筛选 → AI 合成设计 → "
        "自主 DOE → 在线检测 → 模型自进化"
    ),
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"],
)

app.include_router(synthesis.router)
app.include_router(screening.router)
app.include_router(detection.router)
app.include_router(experiments.router)
app.include_router(vhts.router)
app.include_router(finetune.router)


# ── Ketcher molfile 规范化端点 ─────────────────────────────────
class NormalizeRequest(BaseModel):
    molfile: str

class NormalizeResponse(BaseModel):
    smiles: str
    ok:     bool
    error:  str = ''

@app.post("/api/normalize-molfile", response_model=NormalizeResponse)
def normalize_molfile(req: NormalizeRequest):
    try:
        from rdkit import Chem
        mol = Chem.MolFromMolBlock(req.molfile, sanitize=True)
        if mol is None:
            return NormalizeResponse(
                ok=False, smiles='', error='RDKit 无法解析该结构，请检查绘制是否正确'
            )
        smiles = Chem.MolToSmiles(mol)

        # ── RDKit 把 R# 导出为 [1*][2*]，统一转成 [R1][R2] ──
        smiles = re.sub(r'\[(\d+)\*\]', lambda m: f'[R{m.group(1)}]', smiles)

        return NormalizeResponse(ok=True, smiles=smiles)
    except ImportError:
        return NormalizeResponse(
            ok=False, smiles='', error='服务端未安装 RDKit，请执行 pip install rdkit'
        )
    except Exception as e:
        traceback.print_exc()
        return NormalizeResponse(ok=False, smiles='', error=str(e))

# ── 流式合成分析（与 v1 兼容的 main.py 级路由）────────────────
class StreamSynthesisRequest(BaseModel):
    formula: str


@app.post("/api/synthesis/stream")
async def synthesis_stream(req: StreamSynthesisRequest):
    """流式催化剂合成分析 — SSE，含多源文献检索"""

    def _sse(payload: dict) -> str:
        return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"

    # 文献检索在请求上下文中执行
    lit_context = ""
    lit_refs: list = []
    pubchem_info: dict = {}
    valid_count = 0
    lit_ok = False

    try:
        search_results = await literature_service.search_all(req.formula)
        lit_context    = literature_service.format_for_ai(search_results)
        lit_refs       = search_results.get("literature", [])
        pc             = search_results.get("pubchem", {})
        pubchem_info   = {
            "cid":        (pc.get("compound_info") or {}).get("cid"),
            "properties": pc.get("properties", {}),
            "synonyms":   pc.get("synonyms", [])[:5],
        }
        valid_count = sum(1 for r in lit_refs
                          if isinstance(r, dict) and r.get("title"))
        lit_ok = True
    except Exception as e:
        traceback.print_exc()

    # 构建 Prompt
    has_lit   = lit_context and lit_context != "未找到相关文献信息"
    lit_block = f"\n\n【参考文献】\n{lit_context}\n" if has_lit else ""

    prompt = f"""你是资深有机金属化学家。
请为催化剂 {req.formula} 提供完整专业的合成分析。{lit_block}

用以下 Markdown 结构回答：

## 分析思路
## 催化剂基本信息
- **化学名称**：
- **分类**：
- **中心金属**：
- **配体结构**：
- **典型应用**：

## 详细合成路线
### 步骤1：[名称]
- **反应方程式**：
- **原料与试剂**：
- **溶剂**：
- **温度**：
- **时间**：
- **气氛**：
- **操作细节**：
- **预期收率**：

## 关键工艺参数
| 参数 | 推荐值 | 允许范围 | 来源 |
|------|--------|----------|------|

## 安全注意事项
## 推荐表征方法
"""

    async def event_generator():
        yield _sse({"stage": "literature_searching",
                    "message": f"检索 {req.formula} 相关文献..."})
        if lit_ok:
            yield _sse({"stage": "literature_done",
                        "message": f"找到 {valid_count} 篇文献",
                        "count": valid_count, "refs": lit_refs,
                        "pubchem": pubchem_info})
        else:
            yield _sse({"stage": "literature_failed",
                        "message": "文献检索失败，基于化学知识分析"})

        yield _sse({"stage": "analyzing", "message": "AI 深度分析中...",
                    "engine": ai_service.engine})

        try:
            async for token in ai_service.generate_stream(prompt):
                yield _sse({"stage": "token", "token": token})
            yield _sse({"stage": "done"})
        except Exception as e:
            yield _sse({"stage": "error", "message": str(e)})

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/health")
async def health_check():
    ollama_status = "unknown"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{OLLAMA_BASE_URL}/api/tags")
            if resp.status_code == 200:
                names = [m.get("name", "") for m in resp.json().get("models", [])]
                ollama_status = f"ok ({', '.join(names[:3])})"
            else:
                ollama_status = f"error {resp.status_code}"
    except Exception as e:
        ollama_status = f"unreachable ({e})"

    # RDKit 可用性检查
    try:
        from rdkit import Chem
        rdkit_status = f"ok ({Chem.rdBase.rdkitVersion})"
    except ImportError:
        rdkit_status = "未安装（pip install rdkit）"

    return {
        "status":        "ok",
        "version":       "2.0.0",
        "ollama":        ollama_status,
        "ai_engine":     ai_service.engine,
        "ai_model":      ai_service.model,
        "rdkit":         rdkit_status,
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)