# ResolveDesk — IT Service Management System

ResolveDesk is a web-based IT Service Management (ITSM) prototype designed to simplify employee support requests and help administrators manage, assign, and track support tickets.

## Overview

ResolveDesk provides separate interfaces for employees and administrators. Employees can raise support tickets and monitor their progress, while administrators can manage incoming requests, assign support teams, update ticket statuses, and monitor service-level agreements (SLAs).

## Features

### Employee Portal
- Employee registration and login
- Submit support tickets
- View personal tickets
- Track ticket status and priority
- Add comments to tickets

### Admin Dashboard
- Dedicated administrator login
- View and manage all support tickets
- Assign tickets to support teams and agents
- Update ticket statuses
- Monitor ticket priorities and SLA deadlines
- View dashboard analytics

### Additional Features
- Automatic ticket ID generation (RD-0001 format)
- SLA deadline calculation based on ticket priority
- Knowledge base
- Separate employee and administrator access

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Python, FastAPI |
| Database | SQLite |
| ORM | SQLAlchemy |
| Validation | Pydantic |
| API Documentation | Swagger UI |
| Deployment | GitHub Pages (frontend), separate backend hosting planned |

## Project Structure

```text
ResolveDesk/
├── .github/
│   └── workflows/
├── backend/
│   ├── main.py
│   └── requirements.txt
├── frontend/
│   ├── index.html
│   ├── style.css
│   └── app.js
├── .gitignore
└── README.md
```

## Run Locally

### 1. Clone the repository

```bash
git clone https://github.com/NUPRr/ResolveDesk.git
cd ResolveDesk
```

### 2. Set up the backend

```bash
cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
```

Create a `.env` file inside the backend folder:

```env
RESOLVEDESK_SECRET=your_generated_secret
ADMIN_EMAIL=admin@resolvedesk.com
ADMIN_PASSWORD=your_admin_password
```

Start the backend:

```bash
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Backend API: http://127.0.0.1:8000

API documentation: http://127.0.0.1:8000/docs

### 3. Run the frontend

Open another terminal:

```bash
cd frontend
python -m http.server 5500 --bind 127.0.0.1
```

Open http://127.0.0.1:5500

Keep both servers running while using the application.

## Current Project Status

ResolveDesk is a functional local prototype. The frontend and backend have been developed and tested locally.

Public online access requires separate backend and persistent database deployment. GitHub Pages alone cannot host the FastAPI backend.

## Future Scope

- Cloud deployment of the backend and database
- Email notifications for ticket updates
- Advanced SLA reporting
- Role-based support team management
- Improved production security

---

**ResolveDesk** — Simplifying IT Support and Ticket Management.
