"""Plain HTTP server for running the worker anywhere (local, Docker, a Hugging Face Space).

POST /analyze  {"ids": [3135556, ...]}  with  Authorization: Bearer $SOUND_WORKER_TOKEN
→ {"results": [{deezer_id, bpm, key, ..., clap, aspects, labels}], "errors": {"id": "reason"}}
"""
from __future__ import annotations

import hmac
import os
from concurrent.futures import ThreadPoolExecutor

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from .analyze import Analyzer

MAX_IDS = 80
app = FastAPI(title="SoundSimilar worker")
_analyzer: Analyzer | None = None


class Req(BaseModel):
    ids: list[int] = Field(default_factory=list, max_length=MAX_IDS)


def check_token(authorization: str | None) -> None:
    token = os.environ.get("SOUND_WORKER_TOKEN", "")
    given = (authorization or "").removeprefix("Bearer ").strip()
    if not token or not hmac.compare_digest(given, token):
        raise HTTPException(401, "bad token")


def run_batch(analyzer: Analyzer, ids: list[int], workers: int = 4) -> dict:
    results, errors = [], {}

    def one(i):
        try:
            return i, analyzer.analyze_deezer(i), None
        except Exception as e:  # one bad track never fails the batch
            return i, None, f"{type(e).__name__}: {e}"[:200]

    with ThreadPoolExecutor(workers) as pool:
        for i, res, err in pool.map(one, dict.fromkeys(ids)):
            if res:
                results.append(res)
            else:
                errors[str(i)] = err
    return {"results": results, "errors": errors}


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/analyze")
def analyze(req: Req, authorization: str | None = Header(default=None)):
    check_token(authorization)
    global _analyzer
    _analyzer = _analyzer or Analyzer()
    return run_batch(_analyzer, req.ids)
