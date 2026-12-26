import asyncio
import unittest
from datetime import datetime
from io import BytesIO
from urllib.error import URLError
from unittest.mock import patch

from fastapi import HTTPException, UploadFile
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import main
from database import Base
from models import Account, Category, Transaction


class BankStatementImportTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session_factory = sessionmaker(bind=self.engine, autoflush=False, autocommit=False)
        self.db = self.session_factory()
        self.accounts = [
            Account(name=name, bank="Т-Банк", account_type="Счёт", balance=1000, currency="RUB")
            for name in ("Счёт 1", "Счёт 2")
        ]
        self.db.add_all(self.accounts)
        self.db.commit()
        for account in self.accounts:
            self.db.refresh(account)
        self.parser = patch.object(
            main,
            "parse_tbank_pdf",
            return_value=(
                [{
                    "title": "Покупка",
                    "category": "Продукты",
                    "amount": -100.0,
                    "date": datetime(2026, 1, 2),
                }],
                "123",
                None,
                900.0,
            ),
        )
        self.parser.start()

    def tearDown(self):
        self.parser.stop()
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)
        self.engine.dispose()

    def test_imports_are_account_scoped_and_deletable(self):
        results = []
        for account in self.accounts:
            result = asyncio.run(main.import_tbank_pdf(
                UploadFile(filename="statement.pdf", file=BytesIO(b"pdf")),
                account.id,
                self.db,
            ))
            results.append(result)
            transaction = result["transactions"][0]
            self.assertEqual(transaction.account_id, account.id)
            self.assertEqual(transaction.bank_import_id, result["import"].id)
            self.assertEqual(result["import"].period_start, datetime(2026, 1, 2))
            self.assertEqual(result["import"].period_end, datetime(2026, 1, 2))

        self.assertEqual(
            [item.id for item in main.account_statement_imports(self.accounts[0].id, self.db)],
            [results[0]["import"].id],
        )
        removed = main.delete_bank_statement_import(results[0]["import"].id, self.db)

        self.assertEqual(removed["deleted_transactions"], 1)
        self.assertEqual(removed["account"].balance, 1000)
        self.assertEqual(main.account_statement_imports(self.accounts[0].id, self.db), [])
        remaining = self.db.query(Transaction).all()
        self.assertEqual(len(remaining), 1)
        self.assertEqual(remaining[0].account_id, self.accounts[1].id)
        self.assertEqual(remaining[0].bank_import_id, results[1]["import"].id)

    def test_startup_migrates_existing_transactions_for_import_tracking(self):
        legacy_engine = create_engine("sqlite://")
        with legacy_engine.begin() as connection:
            connection.execute(text(
                "CREATE TABLE accounts (id INTEGER PRIMARY KEY, name VARCHAR NOT NULL, "
                "bank VARCHAR NOT NULL, account_type VARCHAR NOT NULL, balance FLOAT NOT NULL, "
                "currency VARCHAR NOT NULL, color VARCHAR NOT NULL)"
            ))
            connection.execute(text(
                "CREATE TABLE transactions (id INTEGER PRIMARY KEY, title VARCHAR NOT NULL, "
                "category VARCHAR NOT NULL, amount FLOAT NOT NULL, kind VARCHAR NOT NULL, date DATETIME)"
            ))
            connection.execute(text(
                "INSERT INTO transactions (title, category, amount, kind, date) VALUES "
                "('Перевод на «Счёт 2»', 'Переводы', -200, 'expense', '2026-01-02'), "
                "('Оплата перевода', 'Переводы', -50, 'expense', '2026-01-03')"
            ))

        try:
            with patch.object(main, "engine", legacy_engine):
                main.startup()
            with legacy_engine.connect() as connection:
                transaction_columns = {
                    row[1] for row in connection.execute(text("PRAGMA table_info(transactions)"))
                }
                account_columns = {
                    row[1] for row in connection.execute(text("PRAGMA table_info(accounts)"))
                }
                statement_columns = {
                    row[1] for row in connection.execute(text("PRAGMA table_info(bank_statement_imports)"))
                }
                import_table = connection.execute(text(
                    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'bank_statement_imports'"
                )).first()
                migrated_transfers = connection.execute(text(
                    "SELECT title, kind FROM transactions ORDER BY id"
                )).all()

            self.assertIn("account_id", transaction_columns)
            self.assertIn("bank_import_id", transaction_columns)
            self.assertIn("transfer_group_id", transaction_columns)
            self.assertIn("is_primary", account_columns)
            self.assertIn("is_liquid", account_columns)
            self.assertIn("archived", account_columns)
            self.assertIn("sort_order", account_columns)
            self.assertIn("interest_rate", account_columns)
            self.assertIn("interest_basis", account_columns)
            self.assertIn("credit_amount", account_columns)
            self.assertIn("period_start", statement_columns)
            self.assertIn("period_end", statement_columns)
            self.assertIsNotNone(import_table)
            self.assertEqual(migrated_transfers[0].kind, "transfer")
            self.assertEqual(migrated_transfers[1].kind, "expense")
        finally:
            legacy_engine.dispose()

    def test_primary_account_is_unique_when_created_or_changed(self):
        primary = main.create_account(
            main.AccountCreate(name="Основной", bank="", account_type="Наличные", is_primary=True),
            self.db,
        )
        secondary = main.create_account(
            main.AccountCreate(name="Второй", bank="", account_type="Карта"),
            self.db,
        )
        self.assertTrue(primary.is_primary)
        self.assertFalse(secondary.is_primary)

        updated = main.update_account(
            secondary.id,
            main.AccountUpdate(is_primary=True),
            self.db,
        )
        self.db.refresh(primary)
        self.assertFalse(primary.is_primary)
        self.assertTrue(updated.is_primary)

    def test_account_balance_adjustment_creates_editable_transaction_without_double_counting(self):
        result = main.update_account(
            self.accounts[0].id,
            main.AccountUpdate(balance=1250, create_adjustment=True),
            self.db,
        )

        self.assertEqual(result["account"].balance, 1250)
        self.assertEqual(result["transaction"].amount, 250)
        self.assertEqual(result["transaction"].account_id, self.accounts[0].id)
        self.assertEqual(result["transaction"].kind, "income")
        self.assertEqual(result["transaction"].category, "")

    def test_savings_interest_settings_are_saved_on_account(self):
        account = main.create_account(
            main.AccountCreate(
                name="Накопительный",
                bank="",
                account_type="Накопительный счёт",
                interest_rate=18.5,
                interest_basis="minimum",
            ),
            self.db,
        )

        self.assertEqual(account.interest_rate, 18.5)
        self.assertEqual(account.interest_basis, "minimum")

    def test_credit_amount_is_saved_on_account(self):
        account = main.create_account(
            main.AccountCreate(
                name="Кредит",
                bank="",
                account_type="Кредитный счёт",
                credit_amount=500000,
            ),
            self.db,
        )

        self.assertEqual(account.credit_amount, 500000)

    def test_deleting_account_removes_its_transactions_and_statement_imports(self):
        statement = main.BankStatementImport(
            account_id=self.accounts[0].id,
            file_name="statement.pdf",
            parsed=1,
            created=1,
            skipped=0,
        )
        self.db.add(statement)
        self.db.flush()
        self.db.add_all([
            Transaction(
                title="Импортированная операция",
                category="",
                amount=-100,
                kind="expense",
                account_id=self.accounts[0].id,
                bank_import_id=statement.id,
            ),
            Transaction(
                title="Ручная операция",
                category="",
                amount=-50,
                kind="expense",
                account_id=self.accounts[0].id,
            ),
            Transaction(
                title="Операция другого счёта",
                category="",
                amount=-25,
                kind="expense",
                account_id=self.accounts[1].id,
            ),
        ])
        self.db.commit()

        main.delete_account(self.accounts[0].id, self.db)

        self.assertIsNone(self.db.query(Account).filter(Account.id == self.accounts[0].id).first())
        self.assertEqual(
            [transaction.title for transaction in self.db.query(Transaction).all()],
            ["Операция другого счёта"],
        )
        self.assertIsNone(
            self.db.query(main.BankStatementImport).filter(main.BankStatementImport.id == statement.id).first(),
        )

    def test_account_reordering_is_saved_and_returned_in_order(self):
        result = main.reorder_accounts(
            main.AccountOrderUpdate(account_ids=[self.accounts[1].id, self.accounts[0].id]),
            self.db,
        )

        self.assertEqual([account.id for account in result], [self.accounts[1].id, self.accounts[0].id])
        self.assertEqual(
            [account.id for account in main.accounts(self.db)],
            [self.accounts[1].id, self.accounts[0].id],
        )

    def test_usd_exchange_rate_uses_cbr_nominal_value(self):
        response = BytesIO(
            b'<ValCurs Date="25.12.2026"><Valute><CharCode>USD</CharCode>'
            b'<Nominal>100</Nominal><Value>9125,00</Value></Valute></ValCurs>'
        )
        with patch.object(main, "urlopen", return_value=response):
            result = main.usd_exchange_rate()

        self.assertEqual(result["currency"], "USD")
        self.assertEqual(result["rate_rub"], 91.25)
        self.assertEqual(result["date"], "25.12.2026")

    def test_usd_exchange_rate_reports_cbr_unavailable_without_fallback(self):
        with patch.object(main, "urlopen", side_effect=URLError("offline")):
            with self.assertRaises(HTTPException) as error:
                main.usd_exchange_rate()

        self.assertEqual(error.exception.status_code, 502)

    def test_transfer_is_not_counted_as_income_or_expense(self):
        result = main.transfer_between_accounts(
            main.TransferCreate(
                from_account_id=self.accounts[0].id,
                to_account_id=self.accounts[1].id,
                amount=200,
            ),
            self.db,
        )

        self.assertEqual(result["from"].balance, 800)
        self.assertEqual(result["to"].balance, 1200)
        self.assertEqual({transaction.kind for transaction in result["transactions"]}, {"transfer"})
        self.assertEqual(
            sorted(transaction.amount for transaction in result["transactions"]),
            [-200, 200],
        )
        self.assertEqual(main.summary(self.db)["income"], 0)
        self.assertEqual(main.summary(self.db)["expense"], 0)

    def test_transaction_create_edit_and_delete_update_account_balances(self):
        transaction = main.create_transaction(
            main.TransactionCreate(
                title="Покупка",
                category="Продукты",
                amount=-100,
                kind="expense",
                account_id=self.accounts[0].id,
            ),
            self.db,
        )
        self.db.refresh(self.accounts[0])
        self.assertEqual(self.accounts[0].balance, 900)

        updated = main.update_transaction(
            transaction.id,
            main.TransactionUpdate(amount=150, kind="income", account_id=self.accounts[1].id),
            self.db,
        )
        self.db.refresh(self.accounts[0])
        self.db.refresh(self.accounts[1])
        self.assertEqual(self.accounts[0].balance, 1000)
        self.assertEqual(self.accounts[1].balance, 1150)
        self.assertEqual(updated.account_id, self.accounts[1].id)

        main.delete_transaction(transaction.id, self.db)
        self.db.refresh(self.accounts[1])
        self.assertEqual(self.accounts[1].balance, 1000)

    def test_bulk_delete_transfer_reverses_balances_for_entire_group(self):
        result = main.transfer_between_accounts(
            main.TransferCreate(
                from_account_id=self.accounts[0].id,
                to_account_id=self.accounts[1].id,
                amount=200,
            ),
            self.db,
        )

        deleted = main.bulk_delete_transactions(
            main.TransactionBulkUpdate(ids=[result["transactions"][0].id]),
            self.db,
        )
        self.db.refresh(self.accounts[0])
        self.db.refresh(self.accounts[1])
        self.assertEqual(deleted["deleted"], 2)
        self.assertEqual(self.accounts[0].balance, 1000)
        self.assertEqual(self.accounts[1].balance, 1000)
        self.assertEqual(self.db.query(Transaction).count(), 0)

    def test_debt_and_repayment_are_recorded_and_group_deletion_reverses_balances(self):
        debt_account = Account(
            name="Собственный долг",
            bank="",
            account_type="Займы",
            balance=0,
            currency="RUB",
        )
        self.db.add(debt_account)
        self.db.commit()
        self.db.refresh(debt_account)
        common_payload = {
            "from_account_id": self.accounts[0].id,
            "to_account_id": self.accounts[1].id,
            "amount": 200,
            "debt_account_id": debt_account.id,
        }

        debt_result = main.transfer_between_accounts(
            main.TransferCreate(**common_payload, debt_type="debt"),
            self.db,
        )
        self.assertEqual(debt_result["debt"].balance, -200)
        self.assertEqual(debt_result["transactions"][-1].amount, -200)

        repayment_result = main.transfer_between_accounts(
            main.TransferCreate(**common_payload, debt_type="repayment"),
            self.db,
        )
        self.assertEqual(repayment_result["debt"].balance, 0)
        self.assertEqual(repayment_result["transactions"][-1].amount, 200)

        main.delete_transaction(repayment_result["transactions"][0].id, self.db)
        self.db.refresh(debt_account)
        self.assertEqual(debt_account.balance, -200)
        self.assertEqual(
            self.db.query(Transaction).filter(
                Transaction.transfer_group_id == repayment_result["transactions"][0].transfer_group_id
            ).count(),
            0,
        )

        main.delete_transaction(debt_result["transactions"][0].id, self.db)
        self.db.refresh(debt_account)
        self.db.refresh(self.accounts[0])
        self.db.refresh(self.accounts[1])
        self.assertEqual(debt_account.balance, 0)
        self.assertEqual(self.accounts[0].balance, 1000)
        self.assertEqual(self.accounts[1].balance, 1000)

    def test_imported_matching_operations_are_categorized_only_after_opt_in(self):
        edited = Transaction(
            title="Покупка в магазине",
            category="",
            amount=-100,
            kind="expense",
            date=datetime(2026, 1, 2),
            bank_import_id=1,
        )
        imported_match = Transaction(
            title="Покупка в магазине",
            category="",
            amount=-250,
            kind="expense",
            date=datetime(2026, 1, 3),
            bank_import_id=2,
        )
        manual_match = Transaction(
            title="Покупка в магазине",
            category="",
            amount=-100,
            kind="expense",
            date=datetime(2026, 1, 4),
        )
        self.db.add_all([edited, imported_match, manual_match])
        self.db.commit()

        main.update_transaction(
            edited.id,
            main.TransactionUpdate(category="Продукты"),
            self.db,
        )
        self.db.refresh(imported_match)
        self.assertEqual(imported_match.category, "")

        main.update_transaction(
            edited.id,
            main.TransactionUpdate(category="Продукты", apply_category_to_imports=True),
            self.db,
        )
        self.db.refresh(imported_match)
        self.db.refresh(manual_match)
        self.assertEqual(imported_match.category, "Продукты")
        self.assertEqual(manual_match.category, "")

    def test_subcategory_inherits_parent_color(self):
        parent = main.create_category(
            main.CategoryCreate(name="Транспорт", color="#2563eb"),
            self.db,
        )
        child = main.create_category(
            main.CategoryCreate(name="Такси", parent_id=parent.id, color="#ef4444"),
            self.db,
        )
        self.assertEqual(child.color, parent.color)


if __name__ == "__main__":
    unittest.main()
