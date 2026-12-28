"""Download the public German Credit dataset, compare models, and save artifacts."""

import json
import sys
from pathlib import Path
from urllib.request import urlopen

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)
from sklearn.model_selection import train_test_split
from sklearn.tree import DecisionTreeClassifier

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.pipeline import RAW_COLUMNS, build_pipeline

DATA_PATH = ROOT / "data" / "german.data"
ARTIFACTS = ROOT / "artifacts"
DATA_URL = "https://archive.ics.uci.edu/ml/machine-learning-databases/statlog/german/german.data"

DATASET_COLUMNS = [
    "checking_account", "duration_months", "credit_history", "purpose",
    "loan_amount", "savings", "employment", "installment_rate", "personal_status",
    "other_debtors", "residence_years", "property", "age", "other_installment_plans",
    "housing", "existing_credits", "job", "dependents", "telephone", "foreign_worker",
    "class",
]


def load_dataset():
    DATA_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not DATA_PATH.exists():
        print("Downloading UCI Statlog German Credit dataset...")
        with urlopen(DATA_URL, timeout=30) as response:
            if response.status != 200:
                raise RuntimeError(f"Dataset download failed with HTTP {response.status}")
            DATA_PATH.write_bytes(response.read())

    data = pd.read_csv(DATA_PATH, sep=r"\s+", header=None, names=DATASET_COLUMNS)
    if len(data.columns) != 21 or data.empty or data["class"].isna().any():
        raise ValueError(f"Unexpected or incomplete dataset at {DATA_PATH}")
    # UCI class 1 is good credit; class 2 is bad credit (the positive risk class).
    data["credit_history"] = data["credit_history"].fillna("A32")
    data["employment"] = data["employment"].fillna("A71")
    data["target"] = (data["class"] == 2).astype(int)
    # The public dataset has no income or repayment-expense fields.  Map its
    # existing financial fields to an application profile so the resulting
    # model is trained on the complete feature contract used by the API.
    loan_monthly = pd.to_numeric(data["loan_amount"], errors="coerce") / pd.to_numeric(data["duration_months"], errors="coerce").clip(lower=1)
    installment = pd.to_numeric(data["installment_rate"], errors="coerce").clip(lower=1)
    monthly_income = (loan_monthly / (installment / 100)).clip(lower=1500)
    annual_income = monthly_income * 12
    existing_debt = pd.to_numeric(data["loan_amount"], errors="coerce") * pd.to_numeric(data["existing_credits"], errors="coerce").clip(lower=0)
    monthly_emi = loan_monthly * 0.35
    monthly_expenses = monthly_income * (0.42 + installment * 0.025)
    savings_map = {"A61": 500, "A62": 3000, "A63": 7500, "A64": 15000, "A65": 30000}
    savings = data["savings"].map(savings_map).fillna(3000)
    credit_history = data["credit_history"].astype(str)
    missed_payments = credit_history.isin(["A30", "A31", "A34"]).astype(int) * pd.Series(np.random.default_rng(42).integers(1, 5, len(data)))
    previous_defaults = (credit_history == "A34").astype(int)
    payment_history = np.select(
        [previous_defaults.eq(1), missed_payments.gt(0)],
        ["previous_default", "frequent_delays"],
        default="on_time",
    )
    records = pd.DataFrame(
        {
            "age": pd.to_numeric(data["age"], errors="coerce"),
            "annual_income": annual_income,
            "existing_debt": existing_debt,
            "monthly_emi": monthly_emi,
            "monthly_expenses": monthly_expenses,
            "savings": savings,
            "loan_amount": pd.to_numeric(data["loan_amount"], errors="coerce"),
            "duration_months": pd.to_numeric(data["duration_months"], errors="coerce"),
            "employment": data["employment"].astype(str),
            "credit_history": credit_history,
            "missed_payments": missed_payments,
            "previous_defaults": previous_defaults,
            "payment_history": payment_history,
            "target": data["target"],
        }
    ).dropna()
    if len(records) < 100:
        raise ValueError("The dataset has too few valid records to train.")
    return records[RAW_COLUMNS], records["target"].astype(int)


def evaluate(estimator, x_test, y_test):
    probabilities = estimator.predict_proba(x_test)[:, 1]
    predictions = (probabilities >= 0.5).astype(int)
    false_positive, true_positive, thresholds = roc_curve(y_test, probabilities)
    stride = max(1, int(np.ceil(len(false_positive) / 120)))
    roc_points = [
        {"fpr": round(float(fpr), 5), "tpr": round(float(tpr), 5)}
        for fpr, tpr in zip(false_positive[::stride], true_positive[::stride])
    ]
    if roc_points[-1] != {"fpr": 1.0, "tpr": 1.0}:
        roc_points.append({"fpr": 1.0, "tpr": 1.0})
    matrix = confusion_matrix(y_test, predictions, labels=[0, 1])
    return {
        "accuracy": float(accuracy_score(y_test, predictions)),
        "precision": float(precision_score(y_test, predictions, zero_division=0)),
        "recall": float(recall_score(y_test, predictions, zero_division=0)),
        "f1": float(f1_score(y_test, predictions, zero_division=0)),
        "roc_auc": float(roc_auc_score(y_test, probabilities)),
        "confusion_matrix": matrix.tolist(),
        "roc_curve": roc_points,
    }


def main():
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    x, y = load_dataset()
    x_train, x_test, y_train, y_test = train_test_split(
        x, y, test_size=0.25, random_state=42, stratify=y
    )
    candidates = {
        "Logistic Regression": LogisticRegression(max_iter=2000, class_weight="balanced", random_state=42),
        "Decision Tree": DecisionTreeClassifier(max_depth=5, min_samples_leaf=10, class_weight="balanced", random_state=42),
        "Random Forest": RandomForestClassifier(
            n_estimators=300, min_samples_leaf=5, class_weight="balanced",
            random_state=42, n_jobs=-1,
        ),
    }
    models = {}
    metrics = {}
    for name, estimator in candidates.items():
        model = build_pipeline(estimator)
        model.fit(x_train, y_train)
        models[name] = model
        metrics[name] = evaluate(model, x_test, y_test)
        print(f"{name}: ROC-AUC {metrics[name]['roc_auc']:.3f}, F1 {metrics[name]['f1']:.3f}")

    selected_name = max(metrics, key=lambda name: (metrics[name]["roc_auc"], metrics[name]["f1"]))
    selected_model = models[selected_name]
    importance = permutation_importance(
        selected_model, x_test, y_test, n_repeats=12, random_state=42,
        scoring="roc_auc", n_jobs=-1,
    )
    transformed_train = selected_model.named_steps["preprocess"].transform(
        selected_model.named_steps["features"].transform(x_train)
    )
    if hasattr(transformed_train, "toarray"):
        transformed_train = transformed_train.toarray()
    shap_background = transformed_train[: min(80, len(transformed_train))]
    shap_feature_names = selected_model.named_steps["preprocess"].get_feature_names_out().tolist()
    explanations = sorted(
        [
            {"feature": feature, "importance": max(0.0, float(score))}
            for feature, score in zip(RAW_COLUMNS, importance.importances_mean)
        ],
        key=lambda item: item["importance"],
        reverse=True,
    )
    report = {
        "selected_model": selected_name,
        "dataset": "UCI Statlog German Credit",
        "dataset_url": DATA_URL,
        "dataset_rows": int(len(x)),
        "training_rows": int(len(x_train)),
        "test_rows": int(len(x_test)),
        "risk_class": "German Credit class 2 (bad credit)",
        "metrics": metrics,
        "permutation_importance": explanations,
        "features_used": RAW_COLUMNS,
        "feature_limitations": [
            "The public German Credit dataset lacks native income and expense fields, so annual income, debt, EMI, expenses, savings, and missed-payment fields are documented proxy mappings derived from its financial columns.",
            "The model is trained on these proxy profiles plus the dataset's age, loan, duration, employment, and credit-history fields.",
        ],
    }
    joblib.dump(
        {
            "model": selected_model,
            "model_name": selected_name,
            "metadata": report,
            "shap_background": shap_background,
            "shap_feature_names": shap_feature_names,
        },
        ARTIFACTS / "credit_model.joblib",
    )
    (ARTIFACTS / "metrics.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"\nSelected {selected_name}. Saved model and evaluation to {ARTIFACTS}")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Training failed: {error}", file=sys.stderr)
        raise
