import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app as backend


class CreditWiseApiTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        root = Path(self.directory.name)
        backend.DB_PATH = root / "test.sqlite3"
        backend.UPLOAD_DIR = root / "uploads"
        backend.initialize_db()
        self.client = backend.app.test_client()

    def tearDown(self):
        self.directory.cleanup()

    def register(self, email):
        response = self.client.post("/api/auth/register", json={
            "name": "Test User",
            "email": email,
            "password": "a-secure-test-password",
        })
        self.assertEqual(response.status_code, 201)
        return response.get_json()

    def headers(self, result):
        return {"Authorization": f"Bearer {result['token']}"}

    def test_authentication_and_assessment_history_are_account_scoped(self):
        first = self.register("first@example.test")
        second = self.register("second@example.test")
        self.assertEqual(self.client.get("/api/history").status_code, 401)

        with backend.connect_db() as connection:
            connection.execute(
                """INSERT INTO assessments
                   (created_at, applicant_name, input_json, prediction, risk_level,
                    risk_probability, model_name, user_id)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                ("2026-01-01T00:00:00Z", "First applicant", "{}", "Creditworthy",
                 "Low", 0.1, "test model", first["user"]["id"]),
            )

        first_history = self.client.get("/api/history", headers=self.headers(first)).get_json()["items"]
        second_history = self.client.get("/api/history", headers=self.headers(second)).get_json()["items"]
        self.assertEqual([item["applicant_name"] for item in first_history], ["First applicant"])
        self.assertEqual(second_history, [])

    def test_registration_password_policy_and_login(self):
        response = self.client.post("/api/auth/register", json={
            "name": "Test User", "email": "weak@example.test", "password": "short",
        })
        self.assertEqual(response.status_code, 400)

        created = self.register("login@example.test")
        login = self.client.post("/api/auth/login", json={
            "email": "login@example.test", "password": "a-secure-test-password",
        })
        self.assertEqual(login.status_code, 200)
        self.assertEqual(login.get_json()["user"]["id"], created["user"]["id"])
        self.assertEqual(self.client.post("/api/auth/login", json={
            "email": "login@example.test", "password": "incorrect-password",
        }).status_code, 401)

    def test_admin_routes_reject_analyst_accounts(self):
        user = self.register("analyst@example.test")
        response = self.client.get("/api/admin/summary", headers=self.headers(user))
        self.assertEqual(response.status_code, 403)

    def test_financial_calculation_uses_supplied_values(self):
        result = backend.financial_analysis({
            "annual_income": 60000,
            "monthly_emi": 600,
            "monthly_expenses": 1200,
            "savings": 6000,
            "loan_amount": 12000,
            "annual_interest_rate": 12,
            "duration_months": 12,
        })
        self.assertAlmostEqual(result["monthly_income"], 5000)
        self.assertAlmostEqual(result["debt_to_income_ratio"], 0.3333, places=3)
        self.assertLessEqual(
            abs(result["total_repayment"] - result["proposed_monthly_emi"] * 12), 0.06
        )
        self.assertGreater(result["remaining_monthly_income"], 0)
        self.assertTrue(result["affordable"])

    def test_prediction_shap_document_report_and_admin_workflow(self):
        with patch.dict(os.environ, {"ADMIN_EMAIL": "admin@example.test"}):
            user = self.register("admin@example.test")
        payload = {
            "applicant_name": "Alex & Morgan",
            "age": 34,
            "annual_income": 60000,
            "employment": "A75",
            "existing_debt": 10000,
            "monthly_emi": 500,
            "monthly_expenses": 2000,
            "savings": 10000,
            "loan_amount": 12000,
            "duration_months": 24,
            "annual_interest_rate": 8.5,
            "payment_history": "on_time",
            "missed_payments": 0,
            "previous_defaults": 0,
        }
        response = self.client.post(
            "/api/predict", json=payload, headers=self.headers(user)
        )
        self.assertEqual(response.status_code, 201, response.get_json())
        assessment = response.get_json()
        self.assertGreaterEqual(assessment["risk_probability"], 0)
        self.assertLessEqual(assessment["risk_probability"], 1)
        self.assertTrue(assessment["explanation"]["important_factors"])
        self.assertIn("contribution", assessment["explanation"]["important_factors"][0])
        self.assertGreater(assessment["analysis"]["total_repayment"], payload["loan_amount"])

        report = self.client.get(
            f"/api/history/{assessment['id']}/report", headers=self.headers(user)
        )
        self.assertEqual(report.status_code, 200)
        self.assertEqual(report.mimetype, "application/pdf")

        from reportlab.pdfgen import canvas
        pdf_buffer = io.BytesIO()
        pdf = canvas.Canvas(pdf_buffer)
        pdf.drawString(72, 720, "Annual salary: 60,000")
        pdf.drawString(72, 700, "Monthly EMI: 500")
        pdf.drawString(72, 680, "Monthly expenses: 2,000")
        pdf.save()
        upload = self.client.post(
            "/api/documents",
            data={
                "document": (io.BytesIO(pdf_buffer.getvalue()), "salary-slip.pdf"),
                "document_type": "salary_slip",
                "reference_values": json.dumps({"annual_income": 50000, "monthly_emi": 700}),
            },
            headers=self.headers(user),
            content_type="multipart/form-data",
        )
        self.assertEqual(upload.status_code, 201, upload.get_json())
        document = upload.get_json()
        self.assertEqual(document["extracted_values"]["annual_income"], 60000)
        self.assertEqual(len(document["inconsistencies"]), 2)

        summary = self.client.get(
            "/api/admin/summary", headers=self.headers(user)
        ).get_json()
        self.assertEqual(summary["assessment_count"], 1)
        self.assertEqual(summary["user_count"], 1)
        self.assertEqual(
            self.client.delete(
                f"/api/documents/{document['id']}", headers=self.headers(user)
            ).status_code,
            200,
        )


if __name__ == "__main__":
    unittest.main()
