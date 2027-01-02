import asyncio
import json
import unittest
from unittest.mock import patch
from datetime import datetime
from io import BytesIO

from fastapi import HTTPException, UploadFile
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import main
from database import Base
from models import Account, AppSetting, BankStatementImport, BrokerCredential, Category, PortfolioAsset, Transaction


class FinanceBackupTests(unittest.TestCase):
    def setUp(self):
        self.backup_patch = patch("main.create_database_backup")
        self.create_database_backup = self.backup_patch.start()
        self.engine = create_engine("sqlite://")
        Base.metadata.create_all(bind=self.engine)
        self.db = sessionmaker(bind=self.engine)()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)
        self.engine.dispose()
        self.backup_patch.stop()

    def test_backup_exports_and_restores_financial_data_without_replacing_local_token(self):
        account = Account(
            name="Основной",
            bank="Т-Банк",
            account_type="Карта",
            balance=1500,
            currency="RUB",
            color="#8b5cf6",
            icon="wallet",
            include_in_total=True,
            is_liquid=True,
            is_primary=True,
            archived=False,
            notes="Основной счёт",
            sort_order=0,
        )
        category = Category(name="Расходы", parent_id=None, color="#7c3aed")
        investment_category = Category(
            name="Брокерский портфель",
            parent_id=None,
            color="#2563eb",
            kind="investment",
        )
        self.db.add_all([account, category, investment_category])
        self.db.flush()
        statement = BankStatementImport(
            account_id=account.id,
            file_name="statement.pdf",
            imported_at=datetime(2026, 1, 2),
            parsed=2,
            created=1,
            skipped=1,
            previous_balance=2000,
            resulting_balance=1500,
        )
        asset = PortfolioAsset(
            symbol="TEST",
            name="Тестовый актив",
            quantity=2,
            avg_price=100,
            current_price=125,
            color="#10a37f",
        )
        self.db.add_all([statement, asset, BrokerCredential(encrypted_token="local-encrypted-token")])
        self.db.add(AppSetting(key="goals", value=[{"id": "goal-1", "name": "Путешествие"}]))
        self.db.add(AppSetting(key="budget_plans", value={
            "2026": {
                "1": {
                    "monthly": 1000,
                    "reserveYear": 0,
                    "mandatory": False,
                    "includeInIncomeTotal": True,
                },
            },
        }))
        self.db.flush()
        transaction = Transaction(
            title="Покупка",
            category="Расходы",
            amount=-500,
            kind="expense",
            date=datetime(2026, 1, 2),
            account_id=account.id,
            bank_import_id=statement.id,
            transfer_group_id=None,
            comment="",
            tags="",
            checked=True,
        )
        self.db.add(transaction)
        self.db.commit()

        export_response = main.export_backup(self.db)
        payload = json.loads(export_response.body)
        self.assertEqual(payload["format"], "sablins-finance-backup")
        self.assertIn("attachment", export_response.headers["content-disposition"])
        self.assertIn("Sablin_Finance_Backup (", export_response.headers["content-disposition"])
        self.assertRegex(
            export_response.headers["content-disposition"],
            r"Sablin_Finance_Backup \(\d{2}\.\d{2}\.\d{4}\)\.json",
        )
        self.assertEqual(len(payload["data"]["transactions"]), 1)
        self.assertTrue(payload["data"]["accounts"][0]["is_liquid"])
        self.assertNotIn("broker_credentials", payload["data"])
        self.assertEqual(payload["data"]["app_settings"]["goals"][0]["id"], "goal-1")
        self.assertEqual(payload["data"]["app_settings"]["budget_plans"]["2026"]["1"]["monthly"], 1000)

        self.db.add(Account(name="Will be replaced", bank="", account_type="Карта"))
        self.db.query(AppSetting).filter_by(key="goals").update({"value": []})
        self.db.commit()
        result = asyncio.run(main.import_backup(
            UploadFile(filename="backup.json", file=BytesIO(export_response.body)),
            True,
            self.db,
        ))

        self.assertEqual(result["imported"]["accounts"], 1)
        self.assertEqual(self.db.query(Account).count(), 1)
        restored_account = self.db.query(Account).one()
        self.assertEqual(restored_account.name, "Основной")
        self.assertTrue(restored_account.is_liquid)
        self.assertEqual(self.db.query(Transaction).one().title, "Покупка")
        restored_categories = {category.name: category for category in self.db.query(Category).all()}
        self.assertEqual(restored_categories["Брокерский портфель"].kind, "investment")
        self.assertEqual(self.db.query(BankStatementImport).one().file_name, "statement.pdf")
        self.assertEqual(self.db.query(PortfolioAsset).one().symbol, "TEST")
        self.assertEqual(self.db.query(BrokerCredential).one().encrypted_token, "local-encrypted-token")
        self.assertEqual(self.db.get(AppSetting, "goals").value[0]["id"], "goal-1")

    def test_import_requires_snapshot_before_replacing_current_data(self):
        existing_account = Account(
            name="Сохранённый",
            bank="Т-Банк",
            account_type="Карта",
            balance=100,
            currency="RUB",
            color="#8b5cf6",
            icon="wallet",
            include_in_total=True,
            is_liquid=True,
            is_primary=True,
            archived=False,
            notes="",
            sort_order=0,
        )
        self.db.add(existing_account)
        self.db.commit()
        payload = json.dumps({
            "format": "sablins-finance-backup",
            "version": 1,
            "exported_at": datetime(2027, 1, 2).isoformat(),
            "data": {
                "accounts": [],
                "categories": [],
                "bank_statement_imports": [],
                "portfolio_assets": [],
                "transactions": [],
                "app_settings": {},
            },
        }).encode()
        self.create_database_backup.side_effect = OSError("disk unavailable")

        with self.assertRaises(HTTPException) as error:
            asyncio.run(main.import_backup(
                UploadFile(filename="backup.json", file=BytesIO(payload)),
                confirm_replace=True,
                db=self.db,
            ))

        self.assertEqual(error.exception.status_code, 503)
        self.assertEqual(self.db.query(Account).count(), 1)
        self.create_database_backup.assert_called_once_with("before-import", main.DATABASE_PATH)

    def test_importing_legacy_backup_preserves_app_settings(self):
        self.db.add(AppSetting(key="goals", value=[{"id": "keep", "name": "Сохранить"}]))
        self.db.commit()
        payload = json.loads(main.export_backup(self.db).body)
        payload["data"].pop("app_settings")

        asyncio.run(main.import_backup(
            UploadFile(filename="legacy-backup.json", file=BytesIO(json.dumps(payload).encode())),
            True,
            self.db,
        ))

        self.assertEqual(self.db.get(AppSetting, "goals").value[0]["id"], "keep")

    def test_import_rejects_missing_confirmation_without_changing_data(self):
        self.db.add(Account(name="Keep", bank="", account_type="Карта"))
        self.db.commit()
        with self.assertRaises(HTTPException) as error:
            asyncio.run(main.import_backup(
                UploadFile(filename="backup.json", file=BytesIO(b"{}")),
                False,
                self.db,
            ))
        self.assertEqual(error.exception.status_code, 400)
        self.assertEqual(self.db.query(Account).one().name, "Keep")

    def test_import_rejects_invalid_backup_without_changing_data(self):
        self.db.add(Account(name="Keep", bank="", account_type="Карта"))
        self.db.commit()
        with self.assertRaises(HTTPException) as error:
            asyncio.run(main.import_backup(
                UploadFile(filename="bad.json", file=BytesIO(b'{"format":"wrong"}')),
                True,
                self.db,
            ))
        self.assertEqual(error.exception.status_code, 400)
        self.assertEqual(self.db.query(Account).one().name, "Keep")

    def test_import_rejects_missing_account_references_before_replacing_data(self):
        account = Account(name="Keep", bank="", account_type="Карта")
        self.db.add(account)
        self.db.flush()
        self.db.add(Transaction(
            title="Операция",
            category="",
            amount=-10,
            kind="expense",
            date=datetime(2026, 1, 1),
            account_id=account.id,
            comment="",
            tags="",
            checked=False,
        ))
        self.db.commit()
        payload = json.loads(main.export_backup(self.db).body)
        payload["data"]["transactions"][0]["account_id"] = 9999

        with self.assertRaises(HTTPException) as error:
            asyncio.run(main.import_backup(
                UploadFile(filename="backup.json", file=BytesIO(json.dumps(payload).encode())),
                True,
                self.db,
            ))

        self.assertEqual(error.exception.status_code, 400)
        self.assertEqual(self.db.query(Account).one().name, "Keep")
        self.assertEqual(self.db.query(Transaction).one().account_id, account.id)

    def test_import_infers_category_types_for_older_backups(self):
        parent = Category(name="Доходы", parent_id=None, color="#10a37f")
        self.db.add(parent)
        self.db.flush()
        child = Category(name="Зарплата", parent_id=parent.id, color=parent.color)
        self.db.add(child)
        self.db.add(Transaction(
            title="Зарплата",
            category=child.name,
            amount=1000,
            kind="income",
            date=datetime(2026, 1, 2),
            comment="",
            tags="",
            checked=False,
        ))
        self.db.commit()
        payload = json.loads(main.export_backup(self.db).body)
        for category in payload["data"]["categories"]:
            category.pop("kind")

        asyncio.run(main.import_backup(
            UploadFile(filename="old-backup.json", file=BytesIO(json.dumps(payload).encode())),
            True,
            self.db,
        ))

        restored_categories = {category.name: category for category in self.db.query(Category).all()}
        self.assertEqual(restored_categories["Зарплата"].kind, "income")
        self.assertEqual(restored_categories["Доходы"].kind, "income")


if __name__ == "__main__":
    unittest.main()
