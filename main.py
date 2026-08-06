import os
import pickle
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional, List, Dict, Any, Tuple
from contextlib import asynccontextmanager
import asyncio

import numpy as np
import pandas as pd
import httpx
from bson import ObjectId
from fastapi import FastAPI, HTTPException, Query, Depends, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.requests import Request
from fastapi.responses import HTMLResponse
from fastapi.security import OAuth2PasswordBearer
from pydantic import BaseModel, EmailStr
from dotenv import load_dotenv
from passlib.context import CryptContext
from jose import JWTError, jwt
import motor.motor_asyncio


# =========================
# ENV
# =========================
load_dotenv()
TMDB_API_KEY       = os.getenv("TMDB_API_KEY")
MONGO_URI          = os.getenv("MONGO_URI", "mongodb://localhost:27017/watchwise")
JWT_SECRET         = os.getenv("JWT_SECRET", secrets.token_hex(32))
JWT_ALGORITHM      = os.getenv("JWT_ALGORITHM", "HS256")
JWT_EXPIRE_MINUTES = int(os.getenv("JWT_EXPIRE_MINUTES", "10080"))  # 7 days default

TMDB_BASE    = "https://api.themoviedb.org/3"
TMDB_IMG_500 = "https://image.tmdb.org/t/p/w500"

if not TMDB_API_KEY:
    raise RuntimeError("TMDB_API_KEY missing. Put it in .env as TMDB_API_KEY=xxxx")


# =========================
# SECURITY
# =========================
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)

def hash_password(plain: str) -> str:
    return pwd_context.hash(plain)

def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)

def create_access_token(data: dict, expires_delta: timedelta | None = None) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (expires_delta or timedelta(minutes=JWT_EXPIRE_MINUTES))
    to_encode["exp"] = expire
    return jwt.encode(to_encode, JWT_SECRET, algorithm=JWT_ALGORITHM)

def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except JWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")


# =========================
# MONGODB
# =========================
mongo_client: Optional[motor.motor_asyncio.AsyncIOMotorClient] = None
db: Optional[motor.motor_asyncio.AsyncIOMotorDatabase]         = None

def get_db():
    return db


# =========================
# FASTAPI APP
# =========================
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

@asynccontextmanager
async def lifespan(app: FastAPI):
    global mongo_client, db
    # Load ML pickles
    load_pickles()
    # Connect MongoDB
    mongo_client = motor.motor_asyncio.AsyncIOMotorClient(MONGO_URI)
    try:
        db = mongo_client.get_default_database()
    except Exception:
        db = mongo_client["watchwise"]
    # Create indexes
    await db["users"].create_index("email", unique=True)
    await db["history"].create_index([("user_id", 1), ("tmdb_id", 1)], unique=True)
    print("[OK] MongoDB connected and indexes ensured")
    yield
    mongo_client.close()

app = FastAPI(title="WatchWise API", version="2.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Static files + templates
app.mount("/static", StaticFiles(directory=os.path.join(BASE_DIR, "static")), name="static")
templates = Jinja2Templates(directory=os.path.join(BASE_DIR, "templates"))


# =========================
# PICKLE GLOBALS
# =========================
DF_PATH          = os.path.join(BASE_DIR, "df.pkl")
INDICES_PATH     = os.path.join(BASE_DIR, "indices.pkl")
TFIDF_MATRIX_PATH = os.path.join(BASE_DIR, "tfidf_matrix.pkl")
TFIDF_PATH       = os.path.join(BASE_DIR, "tfidf.pkl")

_df: Optional[pd.DataFrame] = None
indices_obj: Any = None
tfidf_matrix: Any = None
tfidf_obj: Any = None
TITLE_TO_IDX: Optional[Dict[str, int]] = None


# =========================
# PYDANTIC MODELS
# =========================
class TMDBMovieCard(BaseModel):
    tmdb_id: int
    title: str
    poster_url: Optional[str] = None
    release_date: Optional[str] = None
    vote_average: Optional[float] = None


class TMDBMovieDetails(BaseModel):
    tmdb_id: int
    title: str
    overview: Optional[str] = None
    release_date: Optional[str] = None
    poster_url: Optional[str] = None
    backdrop_url: Optional[str] = None
    genres: List[dict] = []


class TFIDFRecItem(BaseModel):
    title: str
    score: float
    tmdb: Optional[TMDBMovieCard] = None


class SearchBundleResponse(BaseModel):
    query: str
    movie_details: TMDBMovieDetails
    tfidf_recommendations: List[TFIDFRecItem]
    genre_recommendations: List[TMDBMovieCard]


# Auth models
class UserRegister(BaseModel):
    username: str
    email: str
    password: str


class UserLogin(BaseModel):
    email: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: dict


# History models
class HistoryCreateRequest(BaseModel):
    tmdb_id: int
    title: str
    poster_url: Optional[str] = None
    genres: Optional[List[str]] = []


# =========================
# AUTH DEPENDENCY
# =========================
async def get_current_user(token: str = Depends(oauth2_scheme)):
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    payload = decode_token(token)
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token payload")
    user = await db["users"].find_one({"_id": ObjectId(user_id)})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user

async def get_current_user_optional(token: str = Depends(oauth2_scheme)):
    """Returns user or None — for endpoints that work for both guests and authenticated users."""
    if not token:
        return None
    try:
        return await get_current_user(token)
    except Exception:
        return None


# =========================
# UTILS
# =========================
def _norm_title(t: str) -> str:
    return str(t).strip().lower()

def make_img_url(path: Optional[str]) -> Optional[str]:
    if not path:
        return None
    return f"{TMDB_IMG_500}{path}"

def _oid_to_str(doc: dict) -> dict:
    """Convert ObjectId fields to strings for JSON serialization."""
    doc["_id"] = str(doc["_id"])
    return doc

async def tmdb_get(path: str, params: Dict[str, Any]) -> Dict[str, Any]:
    q = dict(params)
    q["api_key"] = TMDB_API_KEY
    for attempt in range(2):
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                r = await client.get(f"{TMDB_BASE}{path}", params=q)
            break
        except httpx.RequestError as e:
            if attempt == 1:
                raise HTTPException(status_code=502, detail=f"TMDB request error: {repr(e)}")
            await asyncio.sleep(1)
    if r.status_code != 200:
        raise HTTPException(status_code=502, detail=f"TMDB error {r.status_code}: {r.text}")
    return r.json()

async def tmdb_cards_from_results(results: List[dict], limit: int = 20) -> List[TMDBMovieCard]:
    out: List[TMDBMovieCard] = []
    for m in (results or [])[:limit]:
        out.append(TMDBMovieCard(
            tmdb_id=int(m["id"]),
            title=m.get("title") or m.get("name") or "",
            poster_url=make_img_url(m.get("poster_path")),
            release_date=m.get("release_date"),
            vote_average=m.get("vote_average"),
        ))
    return out

async def tmdb_movie_details(movie_id: int) -> TMDBMovieDetails:
    data = await tmdb_get(f"/movie/{movie_id}", {"language": "en-US"})
    return TMDBMovieDetails(
        tmdb_id=int(data["id"]),
        title=data.get("title") or "",
        overview=data.get("overview"),
        release_date=data.get("release_date"),
        poster_url=make_img_url(data.get("poster_path")),
        backdrop_url=make_img_url(data.get("backdrop_path")),
        genres=data.get("genres", []) or [],
    )

async def tmdb_search_movies(query: str, page: int = 1) -> Dict[str, Any]:
    return await tmdb_get("/search/movie", {
        "query": query, "include_adult": "false", "language": "en-US", "page": page
    })

async def tmdb_search_first(query: str) -> Optional[dict]:
    data = await tmdb_search_movies(query=query, page=1)
    results = data.get("results", [])
    return results[0] if results else None


# =========================
# TF-IDF HELPERS
# =========================
def build_title_to_idx_map(indices: Any) -> Dict[str, int]:
    title_to_idx: Dict[str, int] = {}
    if isinstance(indices, dict):
        for k, v in indices.items():
            title_to_idx[_norm_title(k)] = int(v)
        return title_to_idx
    try:
        for k, v in indices.items():
            title_to_idx[_norm_title(k)] = int(v)
        return title_to_idx
    except Exception:
        raise RuntimeError("indices.pkl must be dict or pandas Series-like")

def get_local_idx_by_title(title: str) -> int:
    global TITLE_TO_IDX
    if TITLE_TO_IDX is None:
        raise HTTPException(status_code=500, detail="TF-IDF index map not initialized")
    key = _norm_title(title)
    if key in TITLE_TO_IDX:
        return int(TITLE_TO_IDX[key])
    raise HTTPException(status_code=404, detail=f"Title not found in local dataset: '{title}'")

def tfidf_recommend_titles(query_title: str, top_n: int = 10) -> List[Tuple[str, float]]:
    global _df, tfidf_matrix
    if _df is None or tfidf_matrix is None:
        raise HTTPException(status_code=500, detail="TF-IDF resources not loaded")
    idx = get_local_idx_by_title(query_title)
    qv = tfidf_matrix[idx]
    scores = (tfidf_matrix @ qv.T).toarray().ravel()
    order = np.argsort(-scores)
    out: List[Tuple[str, float]] = []
    for i in order:
        if int(i) == int(idx):
            continue
        try:
            title_i = str(_df.iloc[int(i)]["title"])
        except Exception:
            continue
        out.append((title_i, float(scores[int(i)])))
        if len(out) >= top_n:
            break
    return out

async def attach_tmdb_card_by_title(title: str) -> Optional[TMDBMovieCard]:
    try:
        m = await tmdb_search_first(title)
        if not m:
            return None
        return TMDBMovieCard(
            tmdb_id=int(m["id"]),
            title=m.get("title") or title,
            poster_url=make_img_url(m.get("poster_path")),
            release_date=m.get("release_date"),
            vote_average=m.get("vote_average"),
        )
    except Exception:
        return None


# =========================
# STARTUP: LOAD PICKLES
# =========================
def load_pickles():
    global _df, indices_obj, tfidf_matrix, tfidf_obj, TITLE_TO_IDX
    with open(DF_PATH, "rb") as f:
        _df = pickle.load(f)
    with open(INDICES_PATH, "rb") as f:
        indices_obj = pickle.load(f)
    with open(TFIDF_MATRIX_PATH, "rb") as f:
        tfidf_matrix = pickle.load(f)
    with open(TFIDF_PATH, "rb") as f:
        tfidf_obj = pickle.load(f)
    TITLE_TO_IDX = build_title_to_idx_map(indices_obj)
    if _df is None or "title" not in _df.columns:
        raise RuntimeError("df.pkl must contain a DataFrame with a 'title' column")


# =========================
# PAGE ROUTES (HTML)
# =========================
@app.get("/", response_class=HTMLResponse)
async def index_page(request: Request):
    return templates.TemplateResponse("index.html", {"request": request})

@app.get("/login", response_class=HTMLResponse)
async def login_page(request: Request):
    return templates.TemplateResponse("login.html", {"request": request})

@app.get("/register", response_class=HTMLResponse)
async def register_page(request: Request):
    return templates.TemplateResponse("register.html", {"request": request})

@app.get("/history-page", response_class=HTMLResponse)
async def history_page(request: Request):
    return templates.TemplateResponse("history.html", {"request": request})


# =========================
# AUTH ROUTES
# =========================
@app.post("/auth/register", status_code=201)
async def register(body: UserRegister):
    if len(body.username.strip()) < 2:
        raise HTTPException(status_code=400, detail="Username must be at least 2 characters")
    if len(body.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")

    existing = await db["users"].find_one({"email": body.email.lower().strip()})
    if existing:
        raise HTTPException(status_code=409, detail="Email already registered")

    hashed = hash_password(body.password)
    user_doc = {
        "username":        body.username.strip(),
        "email":           body.email.lower().strip(),
        "hashed_password": hashed,
        "created_at":      datetime.now(timezone.utc),
    }
    result = await db["users"].insert_one(user_doc)
    return {"message": "Account created successfully", "user_id": str(result.inserted_id)}


@app.post("/auth/login", response_model=TokenResponse)
async def login(body: UserLogin):
    user = await db["users"].find_one({"email": body.email.lower().strip()})
    if not user or not verify_password(body.password, user["hashed_password"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    token = create_access_token(
        {"sub": str(user["_id"])},
        expires_delta=timedelta(minutes=JWT_EXPIRE_MINUTES)
    )
    return TokenResponse(
        access_token=token,
        user={"id": str(user["_id"]), "username": user["username"], "email": user["email"]}
    )


@app.get("/auth/me")
async def me(current_user: dict = Depends(get_current_user)):
    return {
        "id":       str(current_user["_id"]),
        "username": current_user["username"],
        "email":    current_user["email"],
    }


# =========================
# HISTORY ROUTES
# =========================
@app.post("/history", status_code=201)
async def add_history(body: HistoryCreateRequest, current_user: dict = Depends(get_current_user)):
    user_id = str(current_user["_id"])
    now     = datetime.now(timezone.utc)

    await db["history"].update_one(
        {"user_id": user_id, "tmdb_id": body.tmdb_id},
        {"$set": {
            "title":      body.title,
            "poster_url": body.poster_url,
            "genres":     body.genres or [],
            "opened_at":  now,
        }},
        upsert=True
    )
    return {"message": "History recorded"}


@app.get("/history")
async def get_history(
    limit: int = Query(100, ge=1, le=500),
    current_user: dict = Depends(get_current_user)
):
    user_id = str(current_user["_id"])
    cursor  = db["history"].find(
        {"user_id": user_id},
        {"_id": 0, "user_id": 0}
    ).sort("opened_at", -1).limit(limit)

    entries = []
    async for doc in cursor:
        # Convert datetime to ISO string for JSON
        if isinstance(doc.get("opened_at"), datetime):
            doc["opened_at"] = doc["opened_at"].isoformat()
        entries.append(doc)
    return entries


@app.delete("/history/clear", status_code=200)
async def clear_history(current_user: dict = Depends(get_current_user)):
    user_id = str(current_user["_id"])
    result  = await db["history"].delete_many({"user_id": user_id})
    return {"message": f"Cleared {result.deleted_count} entries"}


@app.delete("/history/{tmdb_id}", status_code=200)
async def delete_history_entry(tmdb_id: int, current_user: dict = Depends(get_current_user)):
    user_id = str(current_user["_id"])
    result  = await db["history"].delete_one({"user_id": user_id, "tmdb_id": tmdb_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="History entry not found")
    return {"message": "Entry removed"}


# =========================
# EXISTING ROUTES (UNCHANGED)
# =========================
@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/home", response_model=List[TMDBMovieCard])
async def home(
    category: str = Query("popular"),
    limit: int = Query(24, ge=1, le=50),
):
    try:
        if category == "trending":
            data = await tmdb_get("/trending/movie/day", {"language": "en-US"})
            return await tmdb_cards_from_results(data.get("results", []), limit=limit)
        if category not in {"popular", "top_rated", "upcoming", "now_playing"}:
            raise HTTPException(status_code=400, detail="Invalid category")
        data = await tmdb_get(f"/movie/{category}", {"language": "en-US", "page": 1})
        return await tmdb_cards_from_results(data.get("results", []), limit=limit)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Home route failed: {e}")


@app.get("/tmdb/search")
async def tmdb_search(
    query: str = Query(..., min_length=1),
    page: int = Query(1, ge=1, le=10),
):
    return await tmdb_search_movies(query=query, page=page)


@app.get("/movie/id/{tmdb_id}", response_model=TMDBMovieDetails)
async def movie_details_route(tmdb_id: int):
    return await tmdb_movie_details(tmdb_id)


@app.get("/recommend/genre", response_model=List[TMDBMovieCard])
async def recommend_genre(
    tmdb_id: int = Query(...),
    limit: int = Query(18, ge=1, le=50),
):
    details = await tmdb_movie_details(tmdb_id)
    if not details.genres:
        return []
    genre_id = details.genres[0]["id"]
    discover = await tmdb_get("/discover/movie", {
        "with_genres": genre_id, "language": "en-US",
        "sort_by": "popularity.desc", "page": 1,
    })
    cards = await tmdb_cards_from_results(discover.get("results", []), limit=limit)
    return [c for c in cards if c.tmdb_id != tmdb_id]


@app.get("/recommend/tfidf")
async def recommend_tfidf(
    title: str = Query(..., min_length=1),
    top_n: int = Query(10, ge=1, le=50),
):
    recs = tfidf_recommend_titles(title, top_n=top_n)
    return [{"title": t, "score": s} for t, s in recs]


@app.get("/movie/search", response_model=SearchBundleResponse)
async def search_bundle(
    query: str = Query(..., min_length=1),
    tfidf_top_n: int = Query(12, ge=1, le=30),
    genre_limit: int = Query(12, ge=1, le=30),
):
    # Step 1: find best TMDB match
    try:
        best = await tmdb_search_first(query)
    except Exception:
        best = None
    if not best:
        raise HTTPException(status_code=404, detail=f"No TMDB movie found for query: {query}")

    tmdb_id = int(best["id"])

    # Step 2: movie details
    try:
        details = await tmdb_movie_details(tmdb_id)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Could not fetch movie details: {e}")

    # Step 3: TF-IDF recommendations (never crash)
    tfidf_items: List[TFIDFRecItem] = []
    recs: List[Tuple[str, float]] = []
    try:
        recs = tfidf_recommend_titles(details.title, top_n=tfidf_top_n)
    except Exception:
        try:
            recs = tfidf_recommend_titles(query, top_n=tfidf_top_n)
        except Exception:
            recs = []

    for title_r, score in recs:
        try:
            card = await attach_tmdb_card_by_title(title_r)
        except Exception:
            card = None
        tfidf_items.append(TFIDFRecItem(title=title_r, score=score, tmdb=card))

    # Step 4: Genre recommendations (never crash — wrap entire block)
    genre_recs: List[TMDBMovieCard] = []
    if details.genres:
        try:
            genre_id = details.genres[0]["id"]
            discover = await tmdb_get("/discover/movie", {
                "with_genres": genre_id, "language": "en-US",
                "sort_by": "popularity.desc", "page": 1,
            })
            cards = await tmdb_cards_from_results(discover.get("results", []), limit=genre_limit)
            genre_recs = [c for c in cards if c.tmdb_id != details.tmdb_id]
        except Exception:
            genre_recs = []  # Silently degrade — don't let TMDB failure kill the response

    return SearchBundleResponse(
        query=query,
        movie_details=details,
        tfidf_recommendations=tfidf_items,
        genre_recommendations=genre_recs,
    )