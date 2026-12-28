from fastapi import FastAPI, HTTPException, Body
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import insightface
from insightface.app import FaceAnalysis
import numpy as np
import base64
import cv2
from typing import List

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize InsightFace model
app_face = FaceAnalysis(name="buffalo_l", root='./models')
app_face.prepare(ctx_id=0, det_size=(640, 640))

class EmbedRequest(BaseModel):
    image_base64: str

class CompareRequest(BaseModel):
    stored_embedding: List[float]
    live_embeddings: List[List[float]]

def decode_image(base64_string: str) -> np.ndarray:
    try:
        if "," in base64_string:
            base64_string = base64_string.split(",")[1]
        img_data = base64.b64decode(base64_string)
        nparr = np.frombuffer(img_data, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("Failed to decode image")
        return img
    except Exception as e:
        raise ValueError(f"Invalid base64 image: {str(e)}")

@app.post("/embed")
async def extract_embedding(req: EmbedRequest):
    try:
        img = decode_image(req.image_base64)
        faces = app_face.get(img)
        
        if not faces:
            return {"error": "No face detected in the image", "status": "NO_FACE"}
            
        # Get the largest face if multiple
        if len(faces) > 1:
            faces = sorted(faces, key=lambda f: (f.bbox[2]-f.bbox[0]) * (f.bbox[3]-f.bbox[1]), reverse=True)
            
        face = faces[0]
        embedding = face.embedding.tolist()
        
        return {"embedding": embedding, "status": "SUCCESS"}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")

def cosine_similarity(v1: np.ndarray, v2: np.ndarray) -> float:
    dot_product = np.dot(v1, v2)
    norm_v1 = np.linalg.norm(v1)
    norm_v2 = np.linalg.norm(v2)
    if norm_v1 == 0 or norm_v2 == 0:
        return 0.0
    return float(dot_product / (norm_v1 * norm_v2))

@app.post("/compare")
async def compare_embeddings(req: CompareRequest):
    try:
        stored_emb = np.array(req.stored_embedding, dtype=np.float32)
        live_embs = [np.array(emb, dtype=np.float32) for emb in req.live_embeddings]
        
        if len(stored_emb) != 512:
            raise ValueError("Stored embedding must be 512-dimensional")
            
        scores = []
        for emb in live_embs:
            if len(emb) != 512:
                continue
            sim = cosine_similarity(stored_emb, emb)
            # InsightFace cosine similarity roughly ranges from -1 to 1. 
            # We map it to a percentage 0-100% roughly (typically > 0.4 implies same person for ArcFace)
            # A common heuristic for Face ID threshold is ~0.45 cosine sim
            # For the prompt's 80% logic, we'll map `sim = 0.45` to ~80% internally here or in Next.js.
            # Let's just return the raw cosine similarity and let Next.js handle the mapping.
            scores.append(sim)
            
        return {"similarities": scores, "status": "SUCCESS"}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")

@app.get("/health")
def health_check():
    return {"status": "ok"}
