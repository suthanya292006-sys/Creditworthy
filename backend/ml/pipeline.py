"""Shared German Credit feature preparation and model pipeline."""

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer, OneHotEncoder, StandardScaler

RAW_COLUMNS = [
    "age",
    "annual_income",
    "existing_debt",
    "monthly_emi",
    "monthly_expenses",
    "savings",
    "loan_amount",
    "duration_months",
    "employment",
    "credit_history",
    "missed_payments",
    "previous_defaults",
    "payment_history",
]
NUMERIC_COLUMNS = [
    "age",
    "annual_income",
    "existing_debt",
    "monthly_emi",
    "monthly_expenses",
    "savings",
    "loan_amount",
    "duration_months",
    "missed_payments",
    "previous_defaults",
    "amount_per_month",
    "amount_per_age",
    "debt_to_income_ratio",
    "expense_to_income_ratio",
    "savings_months",
]
CATEGORICAL_COLUMNS = ["employment", "credit_history", "payment_history"]


def engineer_features(frame):
    features = frame.copy()
    age = features["age"].clip(lower=1)
    duration = features["duration_months"].clip(lower=1)
    monthly_income = (features["annual_income"] / 12).clip(lower=1)
    total_monthly_obligations = features["existing_debt"].clip(lower=0) / 60 + features["monthly_emi"].clip(lower=0)
    features["amount_per_month"] = features["loan_amount"] / duration
    features["amount_per_age"] = features["loan_amount"] / age
    features["debt_to_income_ratio"] = (total_monthly_obligations + features["loan_amount"] / duration) / monthly_income
    features["expense_to_income_ratio"] = (features["monthly_expenses"] + features["monthly_emi"] + features["loan_amount"] / duration) / monthly_income
    features["savings_months"] = features["savings"] / features["monthly_expenses"].clip(lower=1)
    return features


def build_pipeline(estimator):
    preprocess = ColumnTransformer(
        transformers=[
            ("numeric", StandardScaler(), NUMERIC_COLUMNS),
            ("categorical", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL_COLUMNS),
        ]
    )
    return Pipeline(
        steps=[
            ("features", FunctionTransformer(engineer_features, validate=False)),
            ("preprocess", preprocess),
            ("model", estimator),
        ]
    )
