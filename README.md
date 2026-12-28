# CREDITWISE AI

CREDITWISE AI is a local, full-stack credit-risk research application. It combines a React dashboard, a Flask REST API, persistent SQLite storage, and a scikit-learn model trained on the public UCI Statlog German Credit dataset.

> **Research prototype only.** A model score is not a lending decision, credit-bureau report, or financial advice. The historic dataset is small and not representative of all applicants or current lending markets. Do not use this prototype to make real lending decisions.

## Features

- Account registration, login, profile and password management, signed bearer tokens, password hashing, and account-scoped assessments/documents.
- Optional administrator role, set with `ADMIN_EMAIL` before the administrator registers. The admin view uses live database counts, saved-risk distributions, assessment trends, and model metrics.
- Applicant assessment inputs for age, income, employment tenure, debt, existing EMI, expenses, savings, requested amount, term, payment history, missed payments, and previous defaults.
- Real predictions and default-risk probabilities from three scikit-learn classifiers trained on UCI data. The model is selected using held-out ROC-AUC/F1; predictions are not hardcoded.
- Live EMI, total repayment, total interest, debt-to-income, remaining-income, and affordability calculations using user-entered values and an editable interest-rate assumption.
- SHAP contributions for each prediction, plus holdout model evaluation and global permutation importance.
- Salary-slip/bank-statement upload for PDF, PNG, and JPEG; text extraction/OCR, reviewable extracted values, discrepancy flags, and private document history.
- Downloadable PDF assessment reports, searchable history, side-by-side assessment comparison, and record deletion.
- React + Vite + Tailwind CSS frontend; Flask JSON API; SQLite database. SQLite is the local default, so a separate database server is not required.

## Model, data, and interpretation

The training script downloads the **UCI Statlog German Credit** dataset from the UCI public archive into `backend/data/german.data`. UCI class 1 is good credit and class 2 is bad credit; the reported probability estimates class 2.

The model uses age, loan amount, duration, employment tenure, and the dataset's credit-history category, with derived amount-per-month and amount-per-age features. Employment tenure is mapped to the closest dataset category. Applicant repayment history is mapped to the dataset's past-delay or critical-history category.

Annual income, existing debt, EMI, expenses, savings, and the rate assumption are collected and persisted as **user-provided context**. They are used for arithmetic financial analysis, but are **not model inputs** because the selected training dataset does not contain those fields. OCR values are labeled as **OCR-extracted and not externally verified**. No bank, bureau, or other external verification provider is connected.

Per-applicant SHAP values explain contributions in the model's output space; they are not causal effects. Holdout permutation importance is a separate, global feature-importance measure. All reported metrics come from the actual stratified holdout set.

## Requirements

- Python 3.10+ and pip
- Node.js 18+ and npm
- Internet access for the initial UCI dataset download and package installation
- Tesseract OCR installed and on `PATH` for image and scanned-PDF OCR. Text-based PDFs do not require OCR.

## Run on Windows

### 1. Install, train, and start Flask

Run in PowerShell from the project root:

```powershell
cd C:\Users\ADMIN\OneDrive\Desktop\Project\Creditworthy\backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe ml\train.py
$env:ADMIN_EMAIL = "admin@example.com"
.\.venv\Scripts\python.exe app.py
```

The API listens at `http://127.0.0.1:5000`. Keep this terminal open. Register `admin@example.com` in the UI to create the administrator account; all other self-registered accounts have the analyst role. If you do not need an administrator, omit the `ADMIN_EMAIL` line.

To use scanned-image or scanned-PDF OCR, install Tesseract for Windows, add its installation directory to `PATH`, and verify it in a new PowerShell window with:

```powershell
tesseract --version
```

If PowerShell activation scripts are restricted, these commands use the virtual-environment interpreter directly and do not require activation.

### 2. Start the frontend

Open a second PowerShell terminal:

```powershell
cd C:\Users\ADMIN\OneDrive\Desktop\Project\Creditworthy\frontend
npm.cmd install
npm.cmd run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). The frontend calls `http://127.0.0.1:5000/api` by default. To use another API address, set `VITE_API_URL` before starting Vite.

## REST API

Public endpoints:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | API, database, and model status |
| GET | `/api/model-info` | Dataset, feature scope, and trained model |
| GET | `/api/model-metrics` | Actual held-out evaluation results |
| POST | `/api/auth/register` | Create an analyst account (or configured admin account) |
| POST | `/api/auth/login` | Sign in and receive a bearer token |

Authenticated endpoints require `Authorization: Bearer <token>`:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET / PATCH | `/api/auth/me`, `/api/auth/profile` | Read or update the signed-in profile |
| POST | `/api/predict` | Validate input, calculate SHAP and finance analysis, and save an assessment |
| GET | `/api/summary` | Live account-scoped assessment totals and distributions |
| GET | `/api/history` | Search and filter the signed-in user's saved assessments |
| GET | `/api/history/<id>` | Read one owned assessment |
| GET | `/api/history/<id>/report` | Download an owned assessment PDF |
| DELETE | `/api/history/<id>` | Delete an owned assessment |
| POST / GET / DELETE | `/api/documents` and `/api/documents/<id>` | Upload, list, and delete private OCR documents |

Administrator-only endpoint:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/admin/summary` | Live account-wide aggregate statistics and model metrics |

Example prediction body:

```json
{
  "applicant_name": "Alex Morgan",
  "age": 34,
  "annual_income": 68000,
  "employment": "A75",
  "existing_debt": 12000,
  "monthly_emi": 450,
  "monthly_expenses": 1800,
  "savings": 12000,
  "loan_amount": 15000,
  "duration_months": 36,
  "annual_interest_rate": 8.5,
  "payment_history": "on_time",
  "missed_payments": 0,
  "previous_defaults": 0
}
```

Employment values are `A71` (unemployed), `A72` (under 1 year), `A73` (1–4 years), `A74` (4–7 years), and `A75` (7+ years). All monetary amounts use the applicant's supplied units; no currency conversion is performed.

## Storage, configuration, and retraining

- Assessments and accounts: `backend/creditwise.sqlite3`
- Uploaded documents: `backend/uploads/`
- Local signing key: `backend/instance/secret.key` (generated on first run; do not share or commit it)
- Trained estimator and dataset evaluation: `backend/artifacts/credit_model.joblib` and `backend/artifacts/metrics.json`
- Downloaded source dataset: `backend/data/german.data`

Set `CREDITWISE_SECRET_KEY` to a private, persistent random secret in deployments. `CREDITWISE_DB` can point to a different SQLite file, `CREDITWISE_UPLOADS` changes the private upload directory, and `CORS_ORIGINS` accepts a comma-separated origin allowlist. Local development defaults allow all CORS origins. Restrict CORS and use HTTPS, private storage, backups, and appropriate operational controls before exposing this prototype beyond localhost.

To retrain the estimators and regenerate metrics and SHAP background data, run `python ml\train.py` from `backend`. Training is reproducible with `random_state=42` and a stratified 75/25 split.

## Project layout

```text
backend/
  app.py                 Flask REST API, authentication, SQLite, OCR, PDF reports
  ml/pipeline.py         Shared preprocessing and feature engineering
  ml/train.py            UCI download, model comparison, evaluation, SHAP data
  tests/test_app.py      Authentication, isolation, role, and calculation tests
  requirements.txt
frontend/
  src/App.jsx            Authenticated dashboard and user workflows
  src/styles.css
  package.json
```

## Tests

From the project root:

```powershell
cd backend
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
cd ..\frontend
npm.cmd run build
```
