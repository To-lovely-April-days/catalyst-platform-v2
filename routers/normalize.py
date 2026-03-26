# routes/normalize.py
from fastapi import APIRouter
from pydantic import BaseModel
from rdkit import Chem

router = APIRouter()

class NormalizeRequest(BaseModel):
    molfile: str

class NormalizeResponse(BaseModel):
    smiles: str
    ok: bool
    error: str = ''

@router.post("/api/normalize-molfile", response_model=NormalizeResponse)
def normalize_molfile(req: NormalizeRequest):
    try:
        mol = Chem.MolFromMolBlock(req.molfile, sanitize=True)
        if mol is None:
            return NormalizeResponse(ok=False, smiles='', error='RDKit 无法解析该结构')
        smiles = Chem.MolToSmiles(mol)
        return NormalizeResponse(ok=True, smiles=smiles)
    except Exception as e:
        return NormalizeResponse(ok=False, smiles='', error=str(e))