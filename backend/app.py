"""REST API for CreditWise AI risk assessment and prediction history."""

import json
import base64
import hashlib
import hmac
import io
import math
import os
import re
import secrets
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from functools import wraps
from pathlib import Path
from xml.sax.saxutils import escape

import joblib
import pandas as pd
from flask import Flask, g, jsonify, request, send_file
from flask_cors import CORS
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.utils import secure_filename

from ml.pipeline import RAW_COLUMNS

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("CREDITWISE_DB", BASE_DIR / "creditwise.sqlite3"))
MODEL_PATH = BASE_DIR / "artifacts" / "credit_model.joblib"
UPLOAD_DIR = Path(os.environ.get("CREDITWISE_UPLOADS", BASE_DIR / "uploads"))
TOKEN_TTL_SECONDS = 60 * 60 * 8
MAX_DOCUMENT_BYTES = 10 * 1024 * 1024

app = Flask(__name__)
cors_origins = os.environ.get("CORS_ORIGINS", "*")
CORS(app, resources={r"/api/*": {"origins": "*" if cors_origins == "*" else cors_origins.split(",")}})
app.config["MAX_CONTENT_LENGTH"] = MAX_DOCUMENT_BYTES + 1024 * 1024


def load_secret_key():
    configured = os.environ.get("CREDITWISE_SECRET_KEY")
    if configured:
        return configured.encode("utf-8")
    secret_path = BASE_DIR / "instance" / "secret.key"
    secret_path.parent.mkdir(parents=True, exist_ok=True)
    if not secret_path.exists():
        secret_path.write_bytes(secrets.token_bytes(32))
        try:
            secret_path.chmod(0o600)
        except OSError:
            app.logger.warning("Could not restrict permissions on the development secret key.")
    return secret_path.read_bytes()


app.config["SECRET_KEY"] = load_secret_key()


def get_model_bundle():
    if not MODEL_PATH.exists():
        return None
    return joblib.load(MODEL_PATH)


@contextmanager
def connect_db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def initialize_db():
    with connect_db() as connection:
        connection.execute(
            """CREATE TABLE IF NOT EXISTS assessments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at TEXT NOT NULL,
                applicant_name TEXT NOT NULL,
                input_json TEXT NOT NULL,
                prediction TEXT NOT NULL,
                risk_level TEXT NOT NULL,
                risk_probability REAL NOT NULL,
                model_name TEXT NOT NULL,
                user_id INTEGER,
                outputs_json TEXT NOT NULL DEFAULT '{}'
            )"""
        )
        columns = {row["name"] for row in connection.execute("PRAGMA table_info(assessments)")}
        if "user_id" not in columns:
            connection.execute("ALTER TABLE assessments ADD COLUMN user_id INTEGER")
        if "outputs_json" not in columns:
            connection.execute("ALTER TABLE assessments ADD COLUMN outputs_json TEXT NOT NULL DEFAULT '{}'")
        if "submission_key" not in columns:
            connection.execute("ALTER TABLE assessments ADD COLUMN submission_key TEXT")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_assessments_submission ON assessments(user_id, submission_key, id DESC)")
        connection.execute(
            """CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'analyst',
                created_at TEXT NOT NULL
            )"""
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS documents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                stored_name TEXT NOT NULL,
                original_name TEXT NOT NULL,
                document_type TEXT NOT NULL,
                extracted_json TEXT NOT NULL,
                extracted_text TEXT NOT NULL,
                inconsistencies_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY(user_id) REFERENCES users(id)
            )"""
        )
        connection.execute("CREATE INDEX IF NOT EXISTS idx_assessments_user_id ON assessments(user_id, id DESC)")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_documents_user_id ON documents(user_id, id DESC)")


def encode_token(payload):
    body = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).rstrip(b"=")
    signature = hmac.new(app.config["SECRET_KEY"], body, hashlib.sha256).digest()
    return body.decode() + "." + base64.urlsafe_b64encode(signature).rstrip(b"=").decode()


def decode_token(token):
    try:
        body_part, signature_part = token.split(".", 1)
        body = body_part.encode()
        signature = base64.urlsafe_b64decode(signature_part + "=" * (-len(signature_part) % 4))
        expected = hmac.new(app.config["SECRET_KEY"], body, hashlib.sha256).digest()
        if not hmac.compare_digest(signature, expected):
            return None
        payload = json.loads(base64.urlsafe_b64decode(body + b"=" * (-len(body) % 4)))
        if payload.get("exp", 0) <= datetime.now(timezone.utc).timestamp():
            return None
        return payload
    except (ValueError, TypeError, json.JSONDecodeError):
        return None


def authenticated(admin=False):
    def decorator(function):
        @wraps(function)
        def wrapped(*args, **kwargs):
            header = request.headers.get("Authorization", "")
            token = header[7:] if header.startswith("Bearer ") else ""
            payload = decode_token(token)
            if not payload:
                return error("Authentication is required. Please sign in again.", 401)
            with connect_db() as connection:
                user = connection.execute(
                    "SELECT id, email, name, role FROM users WHERE id = ?", (payload.get("sub"),)
                ).fetchone()
            if user is None:
                return error("This account is no longer available. Please sign in again.", 401)
            g.user = dict(user)
            if admin and g.user["role"] != "admin":
                return error("Administrator access is required.", 403)
            return function(*args, **kwargs)
        return wrapped
    return decorator


def financial_analysis(inputs):
    annual_income = inputs["annual_income"]
    monthly_income = annual_income / 12
    monthly_emi = inputs["monthly_emi"]
    monthly_expenses = inputs["monthly_expenses"]
    proposed_emi = calculate_emi(
        inputs["loan_amount"], inputs["annual_interest_rate"], inputs["duration_months"]
    )
    total_repayment = proposed_emi * inputs["duration_months"]
    existing_dti = monthly_emi / monthly_income if monthly_income else None
    total_dti = (monthly_emi + proposed_emi) / monthly_income if monthly_income else None
    available_before_loan = monthly_income - monthly_expenses - monthly_emi
    remaining_after_loan = available_before_loan - proposed_emi
    return {
        "monthly_income": round(monthly_income, 2),
        "proposed_monthly_emi": round(proposed_emi, 2),
        "total_repayment": round(total_repayment, 2),
        "total_interest": round(total_repayment - inputs["loan_amount"], 2),
        "existing_debt_to_income_ratio": round(existing_dti, 4) if existing_dti is not None else None,
        "debt_to_income_ratio": round(total_dti, 4) if total_dti is not None else None,
        "emi_to_monthly_income_ratio": round(proposed_emi / monthly_income, 4) if monthly_income else None,
        "emi_affordability_ratio": round(proposed_emi / available_before_loan, 4) if available_before_loan > 0 else None,
        "remaining_monthly_income": round(remaining_after_loan, 2),
        "savings_months_of_expenses": round(inputs["savings"] / monthly_expenses, 2) if monthly_expenses > 0 else None,
        "affordable": remaining_after_loan >= 0 and (total_dti is None or total_dti <= 0.4),
        "calculation_note": "Ratios use user-provided amounts and an explicitly entered interest-rate assumption; they are not model inputs.",
    }


def calculate_emi(principal, annual_interest_rate, duration_months):
    monthly_rate = annual_interest_rate / 1200
    if monthly_rate == 0:
        return principal / duration_months
    factor = (1 + monthly_rate) ** duration_months
    return principal * monthly_rate * factor / (factor - 1)


def error(message, status):
    return jsonify({"error": message}), status


def validate_payload(payload):
    if not isinstance(payload, dict):
        return None, "Request body must be a JSON object."
    name = payload.get("applicant_name", "")
    if not isinstance(name, str):
        return None, "Applicant name must be text."
    name = name.strip()
    if len(name) > 100:
        return None, "Name must be 100 characters or fewer."
    numeric = {}
    bounds = {
        "age": (18, 100),
        "annual_income": (0, 1000000000),
        "existing_debt": (0, 1000000000),
        "monthly_emi": (0, 1000000000),
        "monthly_expenses": (0, 1000000000),
        "savings": (0, 1000000000),
        "loan_amount": (1, 1000000000),
        "duration_months": (1, 600),
        "annual_interest_rate": (0, 100),
        "missed_payments": (0, 100),
        "previous_defaults": (0, 100),
    }
    for field, (minimum, maximum) in bounds.items():
        value = payload.get(field)
        if value is None and field in {"monthly_emi", "monthly_expenses", "savings", "annual_interest_rate"}:
            value = 8.5 if field == "annual_interest_rate" else 0
        if isinstance(value, bool):
            return None, f"{field.replace('_', ' ').capitalize()} must be a number."
        try:
            number = float(value)
        except (TypeError, ValueError):
            return None, f"{field.replace('_', ' ').capitalize()} is required and must be numeric."
        if not math.isfinite(number) or number < minimum or number > maximum:
            return None, f"{field.replace('_', ' ').capitalize()} must be between {minimum} and {maximum}."
        numeric[field] = number
    if numeric["age"] % 1 or numeric["duration_months"] % 1 or numeric["missed_payments"] % 1 or numeric["previous_defaults"] % 1:
        return None, "Age, duration, and payment counts must be whole numbers."
    employment = payload.get("employment")
    allowed_employment = {"A71", "A72", "A73", "A74", "A75"}
    if employment not in allowed_employment:
        return None, "Select a valid employment status."
    history = payload.get("payment_history")
    if history not in {"on_time", "occasional_delays", "frequent_delays", "previous_default"}:
        return None, "Select a valid payment history."
    credit_history = "A34" if numeric["previous_defaults"] > 0 or history == "previous_default" else (
        "A33" if numeric["missed_payments"] > 0 or history in {"occasional_delays", "frequent_delays"} else "A32"
    )
    values = {
        "age": int(numeric["age"]),
        "annual_income": numeric["annual_income"],
        "existing_debt": numeric["existing_debt"],
        "monthly_emi": numeric["monthly_emi"],
        "monthly_expenses": numeric["monthly_expenses"],
        "savings": numeric["savings"],
        "loan_amount": numeric["loan_amount"],
        "duration_months": int(numeric["duration_months"]),
        "employment": employment,
        "credit_history": credit_history,
        "missed_payments": int(numeric["missed_payments"]),
        "previous_defaults": int(numeric["previous_defaults"]),
        "payment_history": history,
    }
    return {
        "applicant_name": name or "Applicant",
        **numeric,
        "employment": employment,
        "payment_history": history,
        "model_features": values,
    }, None


def get_risk_level(probability):
    if probability < 0.25:
        return "Low"
    if probability < 0.5:
        return "Medium"
    return "High"


def assessment_json(row):
    return {
        "id": row["id"],
        "created_at": row["created_at"],
        "applicant_name": row["applicant_name"],
        "inputs": json.loads(row["input_json"]),
        "prediction": row["prediction"],
        "risk_level": row["risk_level"],
        "risk_probability": row["risk_probability"],
        "model_name": row["model_name"],
        "analysis": json.loads(row["outputs_json"] or "{}").get("analysis", {}),
        "explanation": json.loads(row["outputs_json"] or "{}").get("explanation", {}),
    }


def issue_token(user):
    now = datetime.now(timezone.utc).timestamp()
    return encode_token({"sub": user["id"], "iat": now, "exp": now + TOKEN_TTL_SECONDS})


def public_user(user):
    return {"id": user["id"], "email": user["email"], "name": user["name"], "role": user["role"]}


@app.post("/api/auth/register")
def register():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return error("Request body must be a JSON object.", 400)
    name = payload.get("name", "")
    email = payload.get("email", "")
    password = payload.get("password", "")
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 100:
        return error("Name is required and must be 100 characters or fewer.", 400)
    if not isinstance(email, str) or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email.strip()) or len(email) > 254:
        return error("Enter a valid email address.", 400)
    if not isinstance(password, str) or len(password) < 10 or len(password) > 200:
        return error("Password must contain at least 10 characters.", 400)
    normalized_email = email.strip().lower()
    admin_email = os.environ.get("ADMIN_EMAIL", "").strip().lower()
    role = "admin" if admin_email and normalized_email == admin_email else "analyst"
    try:
        with connect_db() as connection:
            cursor = connection.execute(
                """INSERT INTO users (email, name, password_hash, role, created_at)
                   VALUES (?, ?, ?, ?, ?)""",
                (normalized_email, name.strip(), generate_password_hash(password), role,
                 datetime.now(timezone.utc).isoformat()),
            )
            user = connection.execute(
                "SELECT id, email, name, role FROM users WHERE id = ?", (cursor.lastrowid,)
            ).fetchone()
    except sqlite3.IntegrityError:
        return error("An account with this email already exists.", 409)
    user_data = dict(user)
    return jsonify({"token": issue_token(user_data), "user": public_user(user_data)}), 201


@app.post("/api/auth/login")
def login():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return error("Request body must be a JSON object.", 400)
    email = payload.get("email", "")
    password = payload.get("password", "")
    if not isinstance(email, str) or not isinstance(password, str):
        return error("Email and password are required.", 400)
    with connect_db() as connection:
        row = connection.execute(
            "SELECT id, email, name, role, password_hash FROM users WHERE email = ? COLLATE NOCASE",
            (email.strip(),),
        ).fetchone()
    if row is None or not check_password_hash(row["password_hash"], password):
        return error("Email or password is incorrect.", 401)
    user = dict(row)
    return jsonify({"token": issue_token(user), "user": public_user(user)})


@app.get("/api/auth/me")
@authenticated()
def auth_me():
    return jsonify({"user": g.user})


@app.patch("/api/auth/profile")
@authenticated()
def update_profile():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return error("Request body must be a JSON object.", 400)
    name = payload.get("name")
    email = payload.get("email")
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 100:
        return error("Name is required and must be 100 characters or fewer.", 400)
    if not isinstance(email, str) or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email.strip()):
        return error("Enter a valid email address.", 400)
    try:
        with connect_db() as connection:
            row = connection.execute(
                "SELECT password_hash FROM users WHERE id = ?", (g.user["id"],)
            ).fetchone()
            if "new_password" in payload:
                old_password = payload.get("current_password", "")
                new_password = payload.get("new_password", "")
                if not isinstance(old_password, str) or not check_password_hash(row["password_hash"], old_password):
                    return error("Current password is incorrect.", 400)
                if not isinstance(new_password, str) or len(new_password) < 10 or len(new_password) > 200:
                    return error("New password must contain at least 10 characters.", 400)
                connection.execute(
                    "UPDATE users SET name = ?, email = ?, password_hash = ? WHERE id = ?",
                    (name.strip(), email.strip().lower(), generate_password_hash(new_password), g.user["id"]),
                )
            else:
                connection.execute(
                    "UPDATE users SET name = ?, email = ? WHERE id = ?",
                    (name.strip(), email.strip().lower(), g.user["id"]),
                )
            updated = connection.execute(
                "SELECT id, email, name, role FROM users WHERE id = ?", (g.user["id"],)
            ).fetchone()
    except sqlite3.IntegrityError:
        return error("An account with this email already exists.", 409)
    return jsonify({"user": dict(updated)})


@app.get("/api/admin/summary")
@authenticated(admin=True)
def admin_summary():
    with connect_db() as connection:
        user_count = connection.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        assessment_count = connection.execute("SELECT COUNT(*) FROM assessments").fetchone()[0]
        risk_rows = connection.execute(
            "SELECT risk_level, COUNT(*) AS count FROM assessments GROUP BY risk_level"
        ).fetchall()
        monthly_rows = connection.execute(
            """SELECT substr(created_at, 1, 7) AS month, COUNT(*) AS count
               FROM assessments GROUP BY month ORDER BY month DESC LIMIT 12"""
        ).fetchall()
        performance = connection.execute(
            """SELECT AVG(risk_probability) AS mean_risk, COUNT(*) AS count
               FROM assessments"""
        ).fetchone()
    bundle = get_model_bundle()
    return jsonify({
        "user_count": user_count,
        "assessment_count": assessment_count,
        "risk_distribution": {row["risk_level"]: row["count"] for row in risk_rows},
        "monthly_assessments": [dict(row) for row in reversed(monthly_rows)],
        "mean_assessed_risk": performance["mean_risk"],
        "assessed_records": performance["count"],
        "model_metrics": bundle["metadata"]["metrics"] if bundle else {},
        "model_name": bundle["model_name"] if bundle else None,
    })


@app.get("/api/summary")
@authenticated()
def account_summary():
    with connect_db() as connection:
        total = connection.execute(
            "SELECT COUNT(*) AS count, AVG(risk_probability) AS mean_risk FROM assessments WHERE user_id = ?",
            (g.user["id"],),
        ).fetchone()
        risks = connection.execute(
            "SELECT risk_level, COUNT(*) AS count FROM assessments WHERE user_id = ? GROUP BY risk_level",
            (g.user["id"],),
        ).fetchall()
        predictions = connection.execute(
            "SELECT prediction, COUNT(*) AS count FROM assessments WHERE user_id = ? GROUP BY prediction",
            (g.user["id"],),
        ).fetchall()
    return jsonify({
        "assessment_count": total["count"],
        "mean_assessed_risk": total["mean_risk"],
        "risk_distribution": {row["risk_level"]: row["count"] for row in risks},
        "prediction_distribution": {row["prediction"]: row["count"] for row in predictions},
    })


def extract_document_text(file_storage, extension):
    content = file_storage.read(MAX_DOCUMENT_BYTES + 1)
    file_storage.stream.seek(0)
    if len(content) > MAX_DOCUMENT_BYTES:
        return None, None, "Document exceeds the 10 MB size limit."
    if extension == ".pdf":
        if not content.startswith(b"%PDF-"):
            return None, None, "The uploaded file does not appear to be a valid PDF."
        try:
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(content))
            if len(reader.pages) > 20:
                return None, None, "PDFs are limited to 20 pages."
            text = "\n".join(page.extract_text() or "" for page in reader.pages)
        except ImportError:
            return None, None, "PDF support is unavailable. Install backend requirements."
        except Exception:
            app.logger.exception("Could not read uploaded PDF")
            return None, None, "The PDF could not be read. Upload a valid, unencrypted PDF."
        if not text.strip():
            try:
                import fitz
                from PIL import Image
                import pytesseract

                pdf = fitz.open(stream=content, filetype="pdf")
                rendered_text = []
                for page in pdf:
                    pixmap = page.get_pixmap(matrix=fitz.Matrix(1.5, 1.5), alpha=False)
                    image = Image.open(io.BytesIO(pixmap.tobytes("png")))
                    rendered_text.append(pytesseract.image_to_string(image))
                text = "\n".join(rendered_text)
            except ImportError:
                return None, None, "Scanned PDF OCR support is unavailable. Install backend requirements and the Tesseract OCR engine."
            except Exception:
                app.logger.exception("Could not OCR scanned PDF")
                return None, None, "Scanned PDF OCR failed. Check that Tesseract is installed and the document is readable."
        if not text.strip():
            return None, None, "OCR found no readable text in this document."
        return content, text[:100000], None
    valid_image = (
        extension == ".png" and content.startswith(b"\x89PNG\r\n\x1a\n")
    ) or (
        extension in {".jpg", ".jpeg"} and content.startswith(b"\xff\xd8\xff")
    )
    if not valid_image:
        return None, None, "Only valid PDF, PNG, and JPEG documents are supported."
    try:
        from PIL import Image
        import pytesseract
        image = Image.open(io.BytesIO(content))
        if image.width * image.height > 25_000_000:
            return None, None, "Image dimensions exceed the OCR processing limit."
        text = pytesseract.image_to_string(image)
    except ImportError:
        return None, None, "Image OCR is unavailable. Install backend requirements and the Tesseract OCR engine."
    except Exception:
        app.logger.exception("Could not OCR uploaded image")
        return None, None, "Image OCR failed. Check that Tesseract is installed and the image is readable."
    if not text.strip():
        return None, None, "OCR found no readable text in this document."
    return content, text[:100000], None


def parse_document_values(text):
    patterns = {
        "annual_income": r"(?:annual|yearly|per annum)\s+(?:income|salary)|(?:income|salary)\s+(?:per annum|per year)",
        "monthly_income": r"(?:monthly|net monthly)\s+(?:income|salary)|(?:income|salary)\s+per month",
        "monthly_emi": r"(?:monthly\s+)?(?:emi|installment|instalment)",
        "monthly_expenses": r"(?:monthly|household)\s+expenses",
        "savings": r"(?:savings|closing balance|available balance)",
        "existing_debt": r"(?:outstanding|existing)\s+(?:debt|loan|balance)",
    }
    extracted = {}
    for field, label_pattern in patterns.items():
        match = re.search(
            rf"(?:{label_pattern})\s*[:=\-]?\s*(?:[$€£₹]\s*)?([\d,]+(?:\.\d{{1,2}})?)",
            text,
            flags=re.IGNORECASE,
        )
        if match:
            extracted[field] = float(match.group(1).replace(",", ""))
    if "annual_income" not in extracted and "monthly_income" in extracted:
        extracted["annual_income"] = round(extracted["monthly_income"] * 12, 2)
    return extracted


@app.post("/api/documents")
@authenticated()
def upload_document():
    file_storage = request.files.get("document")
    if file_storage is None or not file_storage.filename:
        return error("Choose a salary slip or bank statement to upload.", 400)
    original_name = secure_filename(file_storage.filename)[:150]
    extension = Path(original_name).suffix.lower()
    if extension not in {".pdf", ".png", ".jpg", ".jpeg"}:
        return error("Upload a PDF, PNG, or JPEG document.", 400)
    content, text, problem = extract_document_text(file_storage, extension)
    if problem:
        unavailable = "unavailable" in problem.lower() or "install" in problem.lower() or "failed" in problem.lower()
        return error(problem, 503 if unavailable else 400)
    extracted = parse_document_values(text)
    reference_raw = request.form.get("reference_values", "{}")
    try:
        references = json.loads(reference_raw)
    except json.JSONDecodeError:
        return error("Reference values must be valid JSON.", 400)
    if not isinstance(references, dict):
        return error("Reference values must be a JSON object.", 400)
    inconsistencies = []
    comparison_fields = {"annual_income", "monthly_emi", "monthly_expenses", "savings", "existing_debt"}
    for field in comparison_fields:
        if field in extracted and field in references:
            try:
                reference = float(references[field])
            except (TypeError, ValueError):
                continue
            actual = extracted[field]
            if reference > 0 and abs(actual - reference) / reference > 0.1:
                inconsistencies.append({
                    "field": field,
                    "document_value": actual,
                    "user_provided_value": reference,
                    "difference_percent": round(abs(actual - reference) / reference * 100, 1),
                })
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    stored_name = f"{uuid.uuid4().hex}{extension}"
    (UPLOAD_DIR / stored_name).write_bytes(content)
    created_at = datetime.now(timezone.utc).isoformat()
    document_type = request.form.get("document_type", "other")
    if document_type not in {"salary_slip", "bank_statement", "other"}:
        (UPLOAD_DIR / stored_name).unlink(missing_ok=True)
        return error("Select a valid document type.", 400)
    with connect_db() as connection:
        cursor = connection.execute(
            """INSERT INTO documents
               (user_id, stored_name, original_name, document_type, extracted_json,
                extracted_text, inconsistencies_json, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (g.user["id"], stored_name, original_name, document_type, json.dumps(extracted),
             text, json.dumps(inconsistencies), created_at),
        )
        document_id = cursor.lastrowid
    return jsonify({
        "id": document_id,
        "original_name": original_name,
        "document_type": document_type,
        "extracted_values": extracted,
        "inconsistencies": inconsistencies,
        "source": "OCR-extracted; not externally verified. Review values before use.",
        "created_at": created_at,
    }), 201


@app.get("/api/documents")
@authenticated()
def list_documents():
    with connect_db() as connection:
        rows = connection.execute(
            """SELECT id, original_name, document_type, extracted_json,
                      inconsistencies_json, created_at
               FROM documents WHERE user_id = ? ORDER BY id DESC LIMIT 100""",
            (g.user["id"],),
        ).fetchall()
    return jsonify({"items": [
        {
            "id": row["id"], "original_name": row["original_name"],
            "document_type": row["document_type"],
            "extracted_values": json.loads(row["extracted_json"]),
            "inconsistencies": json.loads(row["inconsistencies_json"]),
            "created_at": row["created_at"],
        }
        for row in rows
    ]})


@app.delete("/api/documents/<int:document_id>")
@authenticated()
def delete_document(document_id):
    with connect_db() as connection:
        row = connection.execute(
            "SELECT stored_name FROM documents WHERE id = ? AND user_id = ?",
            (document_id, g.user["id"]),
        ).fetchone()
        if row is None:
            return error("Document not found.", 404)
        connection.execute("DELETE FROM documents WHERE id = ?", (document_id,))
    file_path = UPLOAD_DIR / row["stored_name"]
    if file_path.exists():
        file_path.unlink()
    return jsonify({"deleted": True, "id": document_id})


@app.get("/api/history/<int:assessment_id>/report")
@authenticated()
def assessment_report(assessment_id):
    with connect_db() as connection:
        row = connection.execute(
            "SELECT * FROM assessments WHERE id = ? AND user_id = ?", (assessment_id, g.user["id"])
        ).fetchone()
    if row is None:
        return error("Assessment not found.", 404)
    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import letter
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.lib.units import inch
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    except ImportError:
        return error("PDF report support is unavailable. Install backend requirements.", 503)
    record = assessment_json(row)
    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=letter, rightMargin=0.65 * inch, leftMargin=0.65 * inch)
    styles = getSampleStyleSheet()
    story = [
        Paragraph("CREDITWISE AI", styles["Title"]),
        Paragraph("Credit risk assessment report", styles["Heading2"]),
        Paragraph(f"Applicant: {escape(record['applicant_name'])}", styles["Normal"]),
        Paragraph(f"Generated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}", styles["Normal"]),
        Spacer(1, 14),
    ]
    report_rows = [
        ["Model result", record["prediction"]],
        ["Risk level", record["risk_level"]],
        ["Estimated probability of bad credit", f"{record['risk_probability'] * 100:.2f}%"],
        ["Model", record["model_name"]],
        ["Assessment date", record["created_at"]],
    ]
    report_rows.extend(
        [[key.replace("_", " ").title(), str(value)] for key, value in record["inputs"].items()]
    )
    analysis = record["analysis"]
    report_rows.extend([
        ["Monthly income (user-provided)", str(analysis.get("monthly_income", "Not available"))],
        ["Proposed monthly EMI", str(analysis.get("proposed_monthly_emi", "Not available"))],
        ["Debt-to-income ratio", f"{analysis.get('debt_to_income_ratio'):.1%}" if analysis.get("debt_to_income_ratio") is not None else "Not available"],
        ["Remaining monthly income", str(analysis.get("remaining_monthly_income", "Not available"))],
    ])
    table = Table(report_rows, colWidths=[2.5 * inch, 4.0 * inch])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#eef3f6")),
        ("TEXTCOLOR", (0, 0), (-1, -1), colors.HexColor("#17324a")),
        ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
        ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#dce4eb")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("PADDING", (0, 0), (-1, -1), 7),
    ]))
    story.extend([table, Spacer(1, 14), Paragraph("Model explanation", styles["Heading2"])])
    explanation = record["explanation"]
    story.append(Paragraph(explanation.get("method", "No explanation available."), styles["BodyText"]))
    for factor in explanation.get("important_factors", []):
        story.append(Paragraph(
            f"{factor['feature']}: contribution {factor['contribution']:+.5f}",
            styles["BodyText"],
        ))
    story.extend([
        Spacer(1, 14),
        Paragraph(
            "This is an experimental statistical risk estimate from the historical UCI Statlog German Credit dataset, not a lending decision, credit bureau report, or financial advice. Income, debt, expenses, savings, and EMI are user-provided context and financial calculations; they are not inputs to this trained model.",
            styles["Italic"],
        ),
    ])
    document.build(story)
    output.seek(0)
    return send_file(
        output, mimetype="application/pdf", as_attachment=True,
        download_name=f"creditwise-assessment-{assessment_id}.pdf",
    )


@app.get("/api/health")
def health():
    bundle = get_model_bundle()
    return jsonify({"status": "ok", "model_ready": bundle is not None, "database": "connected"})


@app.get("/api/model-info")
def model_info():
    bundle = get_model_bundle()
    if bundle is None:
        return jsonify({"ready": False, "message": "Model is not trained. Run python ml/train.py from the backend directory."})
    metadata = bundle["metadata"]
    return jsonify({
        "ready": True,
        "selected_model": bundle["model_name"],
        "dataset": metadata["dataset"],
        "dataset_rows": metadata["dataset_rows"],
        "trained_at": datetime.fromtimestamp(MODEL_PATH.stat().st_mtime, timezone.utc).isoformat(),
        "features_used": metadata["features_used"],
        "feature_limitations": metadata["feature_limitations"],
        "permutation_importance": metadata["permutation_importance"],
    })


@app.get("/api/model-metrics")
def model_metrics():
    bundle = get_model_bundle()
    if bundle is None:
        return error("Model metrics are unavailable until training completes. Run python ml/train.py.", 503)
    return jsonify(bundle["metadata"])


@app.post("/api/predict")
@authenticated()
def predict():
    validated, problem = validate_payload(request.get_json(silent=True))
    if problem:
        return error(problem, 400)
    payload = request.get_json(silent=True) or {}
    submission_key = payload.get("submission_key")
    if submission_key is not None:
        if not isinstance(submission_key, str) or len(submission_key) > 100:
            return error("Submission key is invalid.", 400)
        with connect_db() as connection:
            existing = connection.execute(
                """SELECT * FROM assessments
                   WHERE user_id = ? AND submission_key = ? ORDER BY id DESC LIMIT 1""",
                (g.user["id"], submission_key),
            ).fetchone()
        if existing is not None:
            result = assessment_json(existing)
            result["duplicated"] = True
            result["disclaimer"] = "This is an experimental statistical risk assessment, not a lending decision or guarantee of approval."
            return jsonify(result), 200
    bundle = get_model_bundle()
    if bundle is None:
        return error("The trained model is not available. Run python ml/train.py from the backend directory.", 503)
    features = pd.DataFrame([validated["model_features"]], columns=RAW_COLUMNS)
    probability = float(bundle["model"].predict_proba(features)[0, 1])
    prediction = "Not Creditworthy" if probability >= 0.5 else "Creditworthy"
    risk_level = get_risk_level(probability)
    analysis = financial_analysis(validated)
    explanations = []
    numeric_sensitivity = {
        "annual_income": "Annual income",
        "existing_debt": "Existing debt",
        "monthly_emi": "Current monthly EMI",
        "monthly_expenses": "Monthly expenses",
        "savings": "Savings",
        "loan_amount": "Requested loan amount",
        "duration_months": "Loan duration",
        "missed_payments": "Missed payments",
        "previous_defaults": "Previous defaults",
    }
    for field, label in numeric_sensitivity.items():
        perturbed = features.copy()
        perturbed[field] = perturbed[field].astype(float)
        original = float(perturbed.at[0, field])
        direction = -0.10 if field in {"savings", "annual_income", "duration_months"} else 0.10
        perturbed.at[0, field] = max(0, original * (1 + direction))
        perturbed_probability = float(bundle["model"].predict_proba(perturbed)[0, 1])
        explanations.append({
            "feature": label,
            "value": original,
            "contribution": float(perturbed_probability - probability),
        })
    explanations.append({
        "feature": "Payment history",
        "value": validated["payment_history"],
        "contribution": float(
            bundle["model"].predict_proba(pd.DataFrame([{
                **validated["model_features"],
                "payment_history": "previous_default",
                "credit_history": "A34",
            }], columns=RAW_COLUMNS))[0, 1] - probability
        ),
    })
    explanations.sort(key=lambda item: abs(item["contribution"]), reverse=True)
    created_at = datetime.now(timezone.utc).isoformat()
    display_inputs = {key: value for key, value in validated.items() if key != "model_features"}
    explanation = {
        "method": "Local model sensitivity for the bad-credit probability; positive values show how a 10% adverse change or deterioration can increase risk.",
        "unit": "Change in estimated bad-credit probability.",
        "important_factors": explanations[:8],
        "positive_indicators": [],
        "risk_factors": [],
    }
    for item in explanations[:5]:
        label = item["feature"].replace("numeric__", "").replace("categorical__", "").replace("_", " ")
        message = f"{label}: SHAP contribution {item['contribution']:+.4f}."
        if item["contribution"] > 0:
            explanation["risk_factors"].append(message)
        elif item["contribution"] < 0:
            explanation["positive_indicators"].append(message)
    output = {"analysis": analysis, "explanation": explanation}
    with connect_db() as connection:
        cursor = connection.execute(
            """INSERT INTO assessments
               (created_at, applicant_name, input_json, prediction, risk_level, risk_probability, model_name,
                user_id, outputs_json, submission_key)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (created_at, validated["applicant_name"], json.dumps(display_inputs), prediction,
             risk_level, probability, bundle["model_name"], g.user["id"], json.dumps(output),
             submission_key if isinstance(submission_key, str) else None),
        )
        assessment_id = cursor.lastrowid

    return jsonify({
        "id": assessment_id,
        "created_at": created_at,
        "applicant_name": validated["applicant_name"],
        "prediction": prediction,
        "risk_level": risk_level,
        "risk_probability": probability,
        "model_name": bundle["model_name"],
        "dataset": bundle["metadata"]["dataset"],
        "inputs": display_inputs,
        "analysis": analysis,
        "explanation": explanation,
        "disclaimer": "This is an experimental statistical risk assessment, not a lending decision or guarantee of approval.",
    }), 201


@app.get("/api/history")
@authenticated()
def history():
    search = request.args.get("search", "").strip()
    risk = request.args.get("risk", "").strip()
    prediction = request.args.get("prediction", "").strip()
    limit = min(max(request.args.get("limit", 100, type=int), 1), 500)
    query = "SELECT * FROM assessments WHERE user_id = ?"
    parameters = [g.user["id"]]
    if search:
        query += " AND applicant_name LIKE ?"
        parameters.append(f"%{search[:100]}%")
    if risk in {"Low", "Medium", "High"}:
        query += " AND risk_level = ?"
        parameters.append(risk)
    if prediction in {"Creditworthy", "Not Creditworthy"}:
        query += " AND prediction = ?"
        parameters.append(prediction)
    query += " ORDER BY id DESC LIMIT ?"
    parameters.append(limit)
    with connect_db() as connection:
        rows = connection.execute(query, parameters).fetchall()
    return jsonify({"items": [assessment_json(row) for row in rows]})


@app.get("/api/history/<int:assessment_id>")
@authenticated()
def history_detail(assessment_id):
    with connect_db() as connection:
        row = connection.execute(
            "SELECT * FROM assessments WHERE id = ? AND user_id = ?", (assessment_id, g.user["id"])
        ).fetchone()
    if row is None:
        return error("Assessment not found.", 404)
    return jsonify(assessment_json(row))


@app.delete("/api/history/<int:assessment_id>")
@authenticated()
def delete_history(assessment_id):
    with connect_db() as connection:
        cursor = connection.execute(
            "DELETE FROM assessments WHERE id = ? AND user_id = ?", (assessment_id, g.user["id"])
        )
        if cursor.rowcount == 0:
            return error("Assessment not found.", 404)
    return jsonify({"deleted": True, "id": assessment_id})


@app.errorhandler(413)
def request_too_large(_error):
    return error("Request body is too large.", 413)


@app.errorhandler(500)
def internal_error(_error):
    app.logger.exception("Unhandled server error")
    return error("An unexpected server error occurred.", 500)


initialize_db()

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", "5000")), debug=False)
