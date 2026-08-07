# 🎬 WatchWise – Movie Recommendation System

## Project Overview

WatchWise is an end-to-end AI-powered movie recommendation web application that integrates machine learning with full-stack web development. It recommends movies based on content similarity by analyzing movie metadata such as genres, cast, crew, keywords, and overview. The recommendation engine uses Natural Language Processing (NLP) techniques, including TF-IDF Vectorization and Cosine Similarity, to identify similar movies and generate relevant recommendations.

The application is built using FastAPI for the backend, MongoDB Atlas for database management, and HTML, CSS, and JavaScript for the frontend. It provides features such as secure JWT-based user authentication, movie search, personalized watch history, and a responsive user interface, demonstrating the complete workflow of developing an AI-powered recommendation system from data preprocessing to deployment-ready web application development.

---

## Features

- User Registration and Login
- JWT-based Authentication
- Search Movies
- Content-Based Movie Recommendations
- Movie Details
- Watch History
- Responsive User Interface
- REST APIs using FastAPI
- MongoDB Atlas Integration

---

## 📸 Application Screenshots

### 🏠 Home Page

Browse trending, popular, top-rated, now-playing, and upcoming movies. Search for movies and discover new content through a clean and responsive interface.

![Home Page](screenshots/home-page.png)

---

### 🔐 User Login

Secure user authentication using JWT-based login.

![Login Page](screenshots/login-page.png)

---

### 📝 User Registration

Create a new account to access personalized features such as watch history.

![Registration Page](screenshots/register-page.png)

---

### 🔍 Movie Search & Details

Search for movies and view detailed information, including genres, overview, release year, and ratings.

![Searched Movie](screenshots/searched-movie.png)

---

### 🤖 AI Movie Recommendations

Get content-based movie recommendations for the selected movie using **TF-IDF Vectorization** and **Cosine Similarity**.

![Recommendations](screenshots/recommendations.png)

---

### 📜 Watch History

Track previously explored movies and revisit them anytime through the personalized watch history.

![User History](screenshots/user-history.png)


## Tech Stack

### Backend

* Python
* FastAPI

### Machine Learning & NLP

- Scikit-learn
- Content-Based Filtering
- TF-IDF Vectorization
- Cosine Similarity

### Database

* MongoDB Atlas

### Frontend

* HTML
* CSS
* JavaScript

### Authentication

* JWT (JSON Web Tokens)

---

## Project Architecture

```text
User
   │
   ▼
Frontend (HTML, CSS, JavaScript)
   │
   ▼
FastAPI Backend
   │
   ├── Recommendation Engine
   │      ├── TF-IDF
   │      └── Cosine Similarity
   │
   ├── MongoDB Atlas
   │
   └── TMDB Dataset
```

---

## Dataset

* TMDB Movie Dataset
* Approximately 45,000 movies

Important features used:

* Genres
* Cast
* Crew
* Keywords
* Movie Overview

---

## Recommendation Method

The recommendation engine follows a content-based filtering approach.

Steps:

1. Data preprocessing
2. Metadata feature extraction and combination
3. TF-IDF Vectorization
4. Cosine Similarity calculation
5. Generate Top-N similar movie recommendations

---

## Installation

### Clone the repository

```bash
git clone https://github.com/NithinChalla126/watchwise-ai-movie-recommender.git
```

### Move into the project

```bash
cd watchwise-ai-movie-recommender
```

### Create Virtual Environment

```bash
python -m venv venv
```

### Activate Virtual Environment

Windows

```bash
venv\Scripts\activate
```

### Install Dependencies

```bash
pip install -r requirements.txt
```

### Configure Environment Variables

Create a `.env` file using `.env.example` and add your:

* MongoDB URI
* JWT Secret
* TMDB API Key

### Run the Application

```bash
uvicorn main:app --reload
```

Open your browser:

```
http://127.0.0.1:8000
```

---

## Future Improvements

* Hybrid Recommendation System
* Personalized recommendations based on user watch history
* Movie Ratings and Reviews
* Collaborative Filtering
* Recommendation using Deep Learning
* Docker Deployment

---

## Author

**Nithin Challa**
