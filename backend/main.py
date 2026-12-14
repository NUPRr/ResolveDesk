import os
import hmac
import json
import time
import base64
import secrets
import hashlib
from datetime import datetime, timedelta
from typing import Optional

from fastapi import FastAPI, Depends, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import create_engine, String, DateTime, Text, ForeignKey, select
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker, Session
from dotenv import load_dotenv

load_dotenv()
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./resolvedesk.db")
connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}

engine = create_engine(DATABASE_URL, connect_args=connect_args)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

SECRET_VALUE = os.getenv("RESOLVEDESK_SECRET")
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@resolvedesk.com").lower()
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD")

if not SECRET_VALUE or not ADMIN_PASSWORD:
    raise RuntimeError("Missing environment configuration.")

SECRET = SECRET_VALUE.encode()
class Base(DeclarativeBase):
    pass

class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(String(180), unique=True)
    password_hash: Mapped[str] = mapped_column(String(300))
    role: Mapped[str] = mapped_column(String(20), default="employee")

class Ticket(Base):
    __tablename__ = "tickets"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(180))
    description: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(80))
    priority: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(30), default="Open")
    employee_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    assigned_team: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    assigned_agent: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    due_at: Mapped[datetime] = mapped_column(DateTime)

class Comment(Base):
    __tablename__ = "comments"

    id: Mapped[int] = mapped_column(primary_key=True)
    ticket_id: Mapped[int] = mapped_column(ForeignKey("tickets.id"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    message: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

Base.metadata.create_all(engine)

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def hash_password(password):
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 180000)
    return base64.b64encode(salt + digest).decode()

def verify_password(password, stored):
    try:
        raw = base64.b64decode(stored)
        digest = hashlib.pbkdf2_hmac("sha256", password.encode(), raw[:16], 180000)
        return hmac.compare_digest(raw[16:], digest)
    except Exception:
        return False

def create_token(user):
    payload = {
        "id": user.id,
        "role": user.role,
        "exp": int(time.time()) + 86400
    }
    body = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
    signature = hmac.new(SECRET, body.encode(), hashlib.sha256).hexdigest()
    return body + "." + signature

def get_current_user(
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Please sign in")

    try:
        body, signature = authorization[7:].split(".")
        expected = hmac.new(SECRET, body.encode(), hashlib.sha256).hexdigest()

        if not hmac.compare_digest(signature, expected):
            raise ValueError()

        payload = json.loads(
            base64.urlsafe_b64decode(body + "=" * (-len(body) % 4))
        )

        if payload["exp"] < time.time():
            raise ValueError()

        user = db.get(User, payload["id"])

        if not user:
            raise ValueError()

        return user

    except Exception:
        raise HTTPException(401, "Session expired. Sign in again.")

def get_admin(user: User = Depends(get_current_user)):
    if user.role != "admin":
        raise HTTPException(403, "Administrator access required")
    return user

def ticket_output(ticket, db):
    employee = db.get(User, ticket.employee_id)

    comments = db.scalars(
        select(Comment)
        .where(Comment.ticket_id == ticket.id)
        .order_by(Comment.created_at)
    ).all()

    return {
        "id": ticket.id,
        "ticket_no": f"RD-{ticket.id:04d}",
        "title": ticket.title,
        "description": ticket.description,
        "category": ticket.category,
        "priority": ticket.priority,
        "status": ticket.status,
        "employee": employee.name,
        "employee_id": ticket.employee_id,
        "assigned_team": ticket.assigned_team,
        "assigned_agent": ticket.assigned_agent,
        "created_at": ticket.created_at.isoformat(),
        "due_at": ticket.due_at.isoformat(),
        "overdue": (
            datetime.utcnow() > ticket.due_at
            and ticket.status not in ("Resolved", "Closed")
        ),
        "comments": [
            {
                "message": c.message,
                "author": db.get(User, c.user_id).name,
                "created_at": c.created_at.isoformat()
            }
            for c in comments
        ]
    }

app = FastAPI(title="ResolveDesk API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5500",
        "http://localhost:5500"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)
@app.on_event("startup")
def create_admin():
    with SessionLocal() as db:
        admin = db.scalar(
            select(User).where(User.email == ADMIN_EMAIL)
        )

        if not admin:
            db.add(User(
                name="Administrator",
                email=ADMIN_EMAIL,
                password_hash=hash_password(ADMIN_PASSWORD),
                role="admin"
            ))
            db.commit()

class RegisterData(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(min_length=8)

class LoginData(BaseModel):
    email: EmailStr
    password: str

class TicketData(BaseModel):
    title: str = Field(min_length=4, max_length=180)
    description: str = Field(min_length=10)
    category: str
    priority: str = "Medium"

class CommentData(BaseModel):
    message: str = Field(min_length=1, max_length=2000)

class UpdateData(BaseModel):
    status: Optional[str] = None
    assigned_team: Optional[str] = None
    assigned_agent: Optional[str] = None

@app.get("/")
def home():
    return {"message": "ResolveDesk API is running", "docs": "/docs"}

@app.post("/api/auth/register")
def register(data: RegisterData, db: Session = Depends(get_db)):
    email = data.email.lower()

    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "Email already registered")

    user = User(
        name=data.name,
        email=email,
        password_hash=hash_password(data.password),
        role="employee"
    )

    db.add(user)
    db.commit()
    db.refresh(user)

    return {
        "token": create_token(user),
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role
        }
    }

@app.post("/api/auth/login")
def login(data: LoginData, db: Session = Depends(get_db)):
    user = db.scalar(
        select(User).where(User.email == data.email.lower())
    )

    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(401, "Incorrect email or password")

    return {
        "token": create_token(user),
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role
        }
    }

@app.get("/api/me")
def get_me(user: User = Depends(get_current_user)):
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "role": user.role
    }

@app.post("/api/tickets")
def create_ticket(
    data: TicketData,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if user.role != "employee":
        raise HTTPException(403, "Employee account required")

    hours = {"Low": 72, "Medium": 24, "High": 8, "Critical": 4}

    if data.priority not in hours:
        raise HTTPException(400, "Invalid priority")

    ticket = Ticket(
        title=data.title,
        description=data.description,
        category=data.category,
        priority=data.priority,
        employee_id=user.id,
        due_at=datetime.utcnow() + timedelta(hours=hours[data.priority])
    )

    db.add(ticket)
    db.commit()
    db.refresh(ticket)

    return ticket_output(ticket, db)

@app.get("/api/tickets")
def get_tickets(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if user.role == "admin":
        tickets = db.scalars(
            select(Ticket).order_by(Ticket.created_at.desc())
        ).all()
    else:
        tickets = db.scalars(
            select(Ticket)
            .where(Ticket.employee_id == user.id)
            .order_by(Ticket.created_at.desc())
        ).all()

    return [ticket_output(t, db) for t in tickets]

@app.get("/api/tickets/{ticket_id}")
def get_ticket(
    ticket_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    ticket = db.get(Ticket, ticket_id)

    if not ticket:
        raise HTTPException(404, "Ticket not found")

    if user.role != "admin" and ticket.employee_id != user.id:
        raise HTTPException(403, "Not your ticket")

    return ticket_output(ticket, db)

@app.post("/api/tickets/{ticket_id}/comments")
def add_comment(
    ticket_id: int,
    data: CommentData,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    ticket = db.get(Ticket, ticket_id)

    if not ticket:
        raise HTTPException(404, "Ticket not found")

    if user.role != "admin" and ticket.employee_id != user.id:
        raise HTTPException(403, "Not your ticket")

    db.add(Comment(
        ticket_id=ticket.id,
        user_id=user.id,
        message=data.message.strip()
    ))

    db.commit()
    return {"message": "Reply added"}

@app.patch("/api/admin/tickets/{ticket_id}")
def update_ticket(
    ticket_id: int,
    data: UpdateData,
    user: User = Depends(get_admin),
    db: Session = Depends(get_db)
):
    ticket = db.get(Ticket, ticket_id)

    if not ticket:
        raise HTTPException(404, "Ticket not found")

    allowed = ["Open", "Assigned", "In Progress", "Escalated", "Resolved", "Closed"]

    if data.status and data.status not in allowed:
        raise HTTPException(400, "Invalid status")

    if data.status:
        ticket.status = data.status

    if data.assigned_team is not None:
        ticket.assigned_team = data.assigned_team.strip() or None

    if data.assigned_agent is not None:
        ticket.assigned_agent = data.assigned_agent.strip() or None

    if (ticket.assigned_team or ticket.assigned_agent) and ticket.status == "Open":
        ticket.status = "Assigned"

    db.commit()
    db.refresh(ticket)

    return ticket_output(ticket, db)

@app.get("/api/admin/dashboard")
def dashboard(
    user: User = Depends(get_admin),
    db: Session = Depends(get_db)
):
    tickets = db.scalars(select(Ticket)).all()

    statuses = ["Open", "Assigned", "In Progress", "Escalated", "Resolved", "Closed"]
    priorities = ["Low", "Medium", "High", "Critical"]

    return {
        "total": len(tickets),
        "active": sum(t.status in statuses[:4] for t in tickets),
        "overdue": sum(
            datetime.utcnow() > t.due_at
            and t.status not in ("Resolved", "Closed")
            for t in tickets
        ),
        "resolved": sum(t.status in ("Resolved", "Closed") for t in tickets),
        "by_status": {
            x: sum(t.status == x for t in tickets)
            for x in statuses
        },
        "by_priority": {
            x: sum(t.priority == x for t in tickets)
            for x in priorities
        }
    }

@app.get("/api/knowledge")
def knowledge(user: User = Depends(get_current_user)):
    return [
        {
            "title": "Connect to office Wi-Fi",
            "category": "Network",
            "body": "Check that Wi-Fi is enabled and connect to the official company network. If the issue continues, raise a Network ticket."
        },
        {
            "title": "Request software access",
            "category": "Software",
            "body": "Submit a ticket with the software name and business reason. IT will review the access request."
        },
        {
            "title": "Report a device issue",
            "category": "Hardware",
            "body": "Include your device asset tag, issue description and when the problem started. Never share passwords."
        }
    ]
